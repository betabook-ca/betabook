use crate::content_access::send_comment_visible_sql;
use crate::executor::{DbError, DbExecutor, DbParam};
use betabook_domain::grades::{ClimbType, GradePreferences, format_grade};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};

pub const CLIMB_VIDEO_LIMIT: i64 = 8;

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ClimbVideo {
    pub video_url: String,
    pub user_id: Option<String>,
    pub user_name: String,
    pub user_image: Option<String>,
    #[cfg_attr(
        feature = "api-spec",
        schemars(with = "betabook_domain::wire::AscentStyle")
    )]
    pub ascent_style: String,
    pub date_sent: Option<String>,
}

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ClimbVideos {
    pub videos: Vec<ClimbVideo>,
    pub total: i64,
}

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ClimbSendStats {
    pub avg_rating: Option<f64>,
    pub send_count: i64,
    pub avg_suggested_grade: Option<f64>,
}

pub async fn get_climb_videos<D: DbExecutor>(
    db: &D,
    climb_id: i64,
    viewer_id: Option<&str>,
    limit: i64,
) -> Result<ClimbVideos, DbError> {
    let mut params = vec![DbParam::from(viewer_id), climb_id.into()];
    let visible = send_comment_visible_sql(viewer_id, "sends.user_id", &mut params);
    params.push(limit.into());
    let rows = db
        .query_all(
            &format!(
                "SELECT
      link.value AS videoUrl,
      CASE WHEN ? IS NOT NULL THEN sends.user_id END AS userId,
      user.name AS userName,
      user.image AS userImage,
      sends.ascent_style AS ascentStyle,
      sends.date_sent AS dateSent,
      count(*) OVER () AS total
    FROM sends
    JOIN user ON user.id = sends.user_id
    JOIN json_each(sends.videos) AS link
    WHERE sends.climb_id = ?
      AND {visible}
    ORDER BY sends.date_sent DESC, sends.id ASC, link.key ASC
    LIMIT ?"
            ),
            &params,
        )
        .await?;

    let total = rows
        .first()
        .and_then(|r| r.get_opt_i64("total").ok().flatten())
        .unwrap_or(0);
    let videos = rows
        .into_iter()
        .map(|row| {
            Ok(ClimbVideo {
                video_url: row.get_string("videoUrl")?,
                user_id: row.get_opt_string("userId")?,
                user_name: row.get_string("userName")?,
                user_image: row.get_opt_string("userImage")?,
                ascent_style: row.get_string("ascentStyle")?,
                date_sent: row.get_opt_string("dateSent")?,
            })
        })
        .collect::<Result<Vec<_>, DbError>>()?;

    Ok(ClimbVideos { videos, total })
}

pub async fn get_climb_send_stats<D: DbExecutor>(
    db: &D,
    climb_ids: &[i64],
) -> Result<BTreeMap<i64, ClimbSendStats>, DbError> {
    let distinct: Vec<i64> = climb_ids
        .iter()
        .copied()
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();
    let mut stats: BTreeMap<i64, ClimbSendStats> = distinct
        .iter()
        .map(|&id| {
            (
                id,
                ClimbSendStats {
                    avg_rating: None,
                    send_count: 0,
                    avg_suggested_grade: None,
                },
            )
        })
        .collect();
    if distinct.is_empty() {
        return Ok(stats);
    }

    let ids_json = serde_json::to_string(&distinct)?;
    let rows = db
        .query_all(
            "SELECT climb_id AS climbId, AVG(rating) AS avgRating, COUNT(*) AS sendCount,
           AVG(suggested_grade + CASE grade_feel
                 WHEN 'low' THEN -0.3
                 WHEN 'high' THEN 0.3
                 ELSE 0 END) AS avgSuggestedGrade
    FROM sends
    WHERE climb_id IN (
      SELECT CAST(value AS INTEGER) FROM json_each(?)
    )
    GROUP BY climb_id",
            &[DbParam::Text(ids_json)],
        )
        .await?;

    for row in rows {
        let climb_id = row.get_i64("climbId")?;
        stats.insert(
            climb_id,
            ClimbSendStats {
                avg_rating: row.get_opt_f64("avgRating")?,
                send_count: row.get_i64("sendCount")?,
                avg_suggested_grade: row.get_opt_f64("avgSuggestedGrade")?,
            },
        );
    }
    Ok(stats)
}

pub async fn get_user_sent_climb_ids<D: DbExecutor>(
    db: &D,
    user_id: &str,
    climb_ids: &[i64],
) -> Result<Vec<i64>, DbError> {
    let distinct: Vec<i64> = climb_ids
        .iter()
        .copied()
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();
    if distinct.is_empty() {
        return Ok(Vec::new());
    }
    let ids_json = serde_json::to_string(&distinct)?;
    let rows = db
        .query_all(
            "SELECT DISTINCT sends.climb_id AS climbId
    FROM sends
    WHERE sends.user_id = ?
      AND sends.climb_id IN (
        SELECT CAST(value AS INTEGER) FROM json_each(?)
      )",
            &[DbParam::Text(user_id.to_string()), DbParam::Text(ids_json)],
        )
        .await?;

    rows.into_iter().map(|row| row.get_i64("climbId")).collect()
}

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HardestSend {
    #[serde(rename = "type")]
    pub climb_type: ClimbType,
    pub grade: String,
}

pub async fn get_climber_hardest<D: DbExecutor>(
    db: &D,
    user_id: &str,
    prefs: GradePreferences,
) -> Result<Vec<HardestSend>, DbError> {
    let rows = db
        .query_all(
            "SELECT climbs.type AS type, MAX(climbs.grade) AS maxGrade
             FROM sends JOIN climbs ON climbs.id = sends.climb_id
             WHERE sends.user_id = ?
             GROUP BY climbs.type
             ORDER BY COUNT(*) DESC, climbs.type",
            &[DbParam::Text(user_id.to_string())],
        )
        .await?;
    let mut out = Vec::new();
    for row in rows {
        if let Some(max_grade) = row.get_opt_i64("maxGrade")? {
            let ct = ClimbType::parse(&row.get_string("type")?).ok_or(DbError::Column("type"))?;
            out.push(HardestSend {
                climb_type: ct,
                grade: format_grade(ct, Some(max_grade), prefs).to_string(),
            });
        }
    }
    Ok(out)
}
