use crate::content_access::accepted_friend_ids_sql;
use crate::executor::{DbError, DbExecutor, DbParam};
use crate::fts::{clamp_offset, clamp_page_size, literal_prefix_condition};
use betabook_domain::profile_share::friendship_pair;
use serde::Serialize;

pub const FRIENDS_PAGE_SIZE: usize = 10;
pub const CLIMBERS_PAGE_SIZE: usize = 20;
pub const AREA_SEARCH_PAGE_SIZE: usize = 25;
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ClimberRow {
    pub id: String,
    pub name: String,
    pub image: Option<String>,
    #[cfg_attr(
        feature = "api-spec",
        schemars(with = "betabook_domain::wire::FriendshipStatus")
    )]
    pub friendship_status: String,
}

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ClimbersPage {
    pub climbers: Vec<ClimberRow>,
    pub has_more: bool,
}

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FriendRow {
    pub id: String,
    pub name: String,
    pub image: Option<String>,
    pub is_private: bool,
    #[cfg_attr(
        feature = "api-spec",
        schemars(with = "betabook_domain::wire::FriendshipStatus")
    )]
    pub friendship_status: String,
}

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FriendsPage {
    pub friends: Vec<FriendRow>,
    pub has_more: bool,
}

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SuggestedClimberRow {
    pub id: String,
    pub name: String,
    pub image: Option<String>,
    #[cfg_attr(
        feature = "api-spec",
        schemars(with = "betabook_domain::wire::FriendshipStatus")
    )]
    pub friendship_status: String,
    pub mutual_friend_count: i64,
}

pub async fn get_pending_friend_request_count<D: DbExecutor>(
    db: &D,
    viewer_id: &str,
) -> Result<i64, DbError> {
    let row = db
        .query_one(
            "SELECT count(*) AS count FROM (
      SELECT friend_id AS id, requested_by FROM friendships WHERE user_id = ? AND status = 'pending'
      UNION ALL
      SELECT user_id AS id, requested_by FROM friendships WHERE friend_id = ? AND status = 'pending'
    ) WHERE requested_by <> ?",
            &[
                DbParam::Text(viewer_id.to_string()),
                DbParam::Text(viewer_id.to_string()),
                DbParam::Text(viewer_id.to_string()),
            ],
        )
        .await?;
    Ok(row
        .and_then(|r| r.get_opt_i64("count").ok().flatten())
        .unwrap_or(0))
}

pub async fn get_friends_page<D: DbExecutor>(
    db: &D,
    viewer_id: &str,
    requests_only: bool,
    offset: usize,
) -> Result<FriendsPage, DbError> {
    let start = clamp_offset(offset);
    let status = if requests_only { "pending" } else { "accepted" };
    let (status_col, order_by, mut params) = if requests_only {
        (
            "CASE WHEN c.requested_by = ? THEN 'outgoing' ELSE 'incoming' END AS friendshipStatus",
            "c.created_at DESC, u.id DESC",
            vec![
                DbParam::Text(viewer_id.to_string()),
                DbParam::Text(status.to_string()),
                DbParam::Text(viewer_id.to_string()),
                DbParam::Text(status.to_string()),
                DbParam::Text(viewer_id.to_string()),
            ],
        )
    } else {
        (
            "'friends' AS friendshipStatus",
            "u.name COLLATE NOCASE, u.id",
            vec![
                DbParam::Text(viewer_id.to_string()),
                DbParam::Text(status.to_string()),
                DbParam::Text(viewer_id.to_string()),
                DbParam::Text(status.to_string()),
            ],
        )
    };
    params.push(DbParam::Int((FRIENDS_PAGE_SIZE + 1) as i64));
    params.push(DbParam::Int(start as i64));

    let sql = format!(
        "WITH counterparts AS (
      SELECT friend_id AS id, requested_by, created_at FROM friendships WHERE user_id = ? AND status = ?
      UNION ALL
      SELECT user_id AS id, requested_by, created_at FROM friendships WHERE friend_id = ? AND status = ?
    )
    SELECT u.id, u.name, u.image, u.is_private AS isPrivate, {status_col}
    FROM counterparts c CROSS JOIN user u ON u.id = c.id
    ORDER BY {order_by}
    LIMIT ? OFFSET ?"
    );

    let rows = db.query_all(&sql, &params).await?;
    let has_more = rows.len() > FRIENDS_PAGE_SIZE;
    let friends = rows
        .into_iter()
        .take(FRIENDS_PAGE_SIZE)
        .map(|row| {
            Ok(FriendRow {
                id: row.get_string("id")?,
                name: row.get_string("name")?,
                image: row.get_opt_string("image")?,
                is_private: row.get_i64("isPrivate")? == 1,
                friendship_status: row.get_string("friendshipStatus")?,
            })
        })
        .collect::<Result<Vec<_>, DbError>>()?;

    Ok(FriendsPage { friends, has_more })
}

pub async fn get_climbers_page<D: DbExecutor>(
    db: &D,
    viewer_id: Option<&str>,
    name: &str,
    offset: usize,
    page_size: usize,
) -> Result<ClimbersPage, DbError> {
    let query: String = name.trim().chars().take(100).collect();
    if query.is_empty() {
        return Ok(ClimbersPage {
            climbers: Vec::new(),
            has_more: false,
        });
    }
    let limit = clamp_page_size(page_size, CLIMBERS_PAGE_SIZE, CLIMBERS_PAGE_SIZE);
    let start = clamp_offset(offset);
    let viewer = DbParam::from(viewer_id);

    let mut params = vec![
        viewer.clone(),
        viewer.clone(),
        viewer.clone(),
        viewer.clone(),
        viewer,
    ];
    let prefix_cond = literal_prefix_condition("u.name", &query, &mut params);
    params.push(DbParam::Text(query));
    params.push(DbParam::Int((limit + 1) as i64));
    params.push(DbParam::Int(start as i64));

    let sql = format!(
        "SELECT u.id, u.name, u.image,
      CASE WHEN f.status = 'accepted' THEN 'friends' WHEN f.requested_by = ? THEN 'outgoing'
        WHEN f.status = 'pending' THEN 'incoming' ELSE 'none' END AS friendshipStatus
    FROM user u LEFT JOIN friendships f ON f.user_id = min(u.id, ?) AND f.friend_id = max(u.id, ?)
    WHERE u.is_private = 0 AND (? IS NULL OR u.id <> ?)
      AND {prefix_cond}
    ORDER BY (u.name = ? COLLATE NOCASE) DESC, u.name COLLATE NOCASE, u.id
    LIMIT ? OFFSET ?"
    );

    let rows = db.query_all(&sql, &params).await?;
    let has_more = rows.len() > limit;
    let climbers = rows
        .into_iter()
        .take(limit)
        .map(|row| {
            Ok(ClimberRow {
                id: row.get_string("id")?,
                name: row.get_string("name")?,
                image: row.get_opt_string("image")?,
                friendship_status: row.get_string("friendshipStatus")?,
            })
        })
        .collect::<Result<Vec<_>, DbError>>()?;

    Ok(ClimbersPage { climbers, has_more })
}

pub async fn get_climber_suggestions<D: DbExecutor>(
    db: &D,
    viewer_id: &str,
    limit: usize,
) -> Result<Vec<SuggestedClimberRow>, DbError> {
    let count = clamp_page_size(limit, 6, 20);
    let v = DbParam::Text(viewer_id.to_string());
    let rows = db
        .query_all(
            "WITH friends AS (
      SELECT friend_id AS id FROM friendships WHERE user_id = ? AND status = 'accepted'
      UNION ALL
      SELECT user_id AS id FROM friendships WHERE friend_id = ? AND status = 'accepted'
    ),
    via AS (SELECT friends.id FROM friends JOIN user u ON u.id = friends.id WHERE u.is_private = 0),
    reachable AS (
      SELECT f.friend_id AS id FROM via JOIN friendships f ON f.user_id = via.id AND f.status = 'accepted'
      UNION ALL
      SELECT f.user_id FROM via JOIN friendships f ON f.friend_id = via.id AND f.status = 'accepted'
    ),
    candidates AS (
      SELECT id, count(*) AS mutualFriendCount FROM reachable WHERE id <> ? GROUP BY id
    )
    SELECT u.id, u.name, u.image, 'none' AS friendshipStatus, c.mutualFriendCount
    FROM candidates c JOIN user u ON u.id = c.id
    WHERE u.is_private = 0
      AND NOT EXISTS (
        SELECT 1 FROM friendships f
        WHERE f.user_id = min(u.id, ?) AND f.friend_id = max(u.id, ?)
      )
    ORDER BY c.mutualFriendCount DESC, u.name COLLATE NOCASE, u.id
    LIMIT ?",
            &[
                v.clone(),
                v.clone(),
                v.clone(),
                v.clone(),
                v,
                DbParam::Int(count as i64),
            ],
        )
        .await?;

    rows.into_iter()
        .map(|row| {
            Ok(SuggestedClimberRow {
                id: row.get_string("id")?,
                name: row.get_string("name")?,
                image: row.get_opt_string("image")?,
                friendship_status: row.get_string("friendshipStatus")?,
                mutual_friend_count: row.get_i64("mutualFriendCount")?,
            })
        })
        .collect()
}

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CompanionOption {
    pub id: String,
    pub name: String,
    pub image: Option<String>,
}

pub async fn search_companion_friends<D: DbExecutor>(
    db: &D,
    owner_id: &str,
    name: &str,
) -> Result<Vec<CompanionOption>, DbError> {
    let query: String = name.trim().chars().take(100).collect();
    if query.is_empty() {
        return Ok(Vec::new());
    }
    let mut params = Vec::new();
    let friends_cte = accepted_friend_ids_sql(owner_id, &mut params);
    params.push(DbParam::Text(query.clone()));
    params.push(DbParam::Text(query));
    let sql = format!(
        "WITH friends AS ({friends_cte})
         SELECT u.id, u.name, u.image FROM friends f CROSS JOIN user u ON u.id = f.id
         WHERE substr(u.name, 1, length(?)) = ? COLLATE NOCASE
         ORDER BY u.name COLLATE NOCASE, u.id LIMIT 20"
    );
    let rows = db.query_all(&sql, &params).await?;
    rows.into_iter()
        .map(|row| {
            Ok(CompanionOption {
                id: row.get_string("id")?,
                name: row.get_string("name")?,
                image: row.get_opt_string("image")?,
            })
        })
        .collect()
}

pub async fn get_journal_filter_friends<D: DbExecutor>(
    db: &D,
    owner_id: &str,
) -> Result<Vec<CompanionOption>, DbError> {
    let mut params = Vec::new();
    let friends_cte = accepted_friend_ids_sql(owner_id, &mut params);
    let sql = format!(
        "WITH friends AS ({friends_cte})
         SELECT u.id, u.name, u.image FROM friends f CROSS JOIN user u ON u.id = f.id
         ORDER BY u.name COLLATE NOCASE, u.id"
    );
    let rows = db.query_all(&sql, &params).await?;
    rows.into_iter()
        .map(|row| {
            Ok(CompanionOption {
                id: row.get_string("id")?,
                name: row.get_string("name")?,
                image: row.get_opt_string("image")?,
            })
        })
        .collect()
}

pub async fn get_friendship_status<D: DbExecutor>(
    db: &D,
    viewer_id: &str,
    target_id: &str,
) -> Result<String, DbError> {
    let (u1, u2) = friendship_pair(viewer_id, target_id);
    let Some(row) = db
        .query_one(
            "SELECT status, requested_by AS requestedBy
             FROM friendships WHERE user_id = ? AND friend_id = ? LIMIT 1",
            &[DbParam::Text(u1.to_string()), DbParam::Text(u2.to_string())],
        )
        .await?
    else {
        return Ok("none".to_string());
    };
    let status = row.get_string("status")?;
    if status == "accepted" {
        return Ok("friends".to_string());
    }
    let requested_by = row.get_string("requestedBy")?;
    Ok(if requested_by == viewer_id {
        "outgoing".to_string()
    } else {
        "incoming".to_string()
    })
}

pub async fn accept_friend_request<D: DbExecutor>(
    db: &D,
    viewer_id: &str,
    target_id: &str,
) -> Result<bool, DbError> {
    let (u1, u2) = friendship_pair(viewer_id, target_id);
    let row = db
        .query_one(
            "UPDATE friendships SET status = 'accepted'
             WHERE user_id = ? AND friend_id = ? AND requested_by = ?
             RETURNING user_id",
            &[
                DbParam::Text(u1.to_string()),
                DbParam::Text(u2.to_string()),
                DbParam::Text(target_id.to_string()),
            ],
        )
        .await?;
    Ok(row.is_some())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FriendshipEndOp {
    Cancel,
    Decline,
    Remove,
}

pub async fn end_friendship_relationship<D: DbExecutor>(
    db: &D,
    viewer_id: &str,
    target_id: &str,
    op: FriendshipEndOp,
) -> Result<bool, DbError> {
    let (u1, u2) = friendship_pair(viewer_id, target_id);
    let row = match op {
        FriendshipEndOp::Remove => {
            db.query_one(
                "DELETE FROM friendships WHERE user_id = ? AND friend_id = ? AND status = 'accepted' RETURNING user_id",
                &[DbParam::Text(u1.to_string()), DbParam::Text(u2.to_string())],
            )
            .await?
        }
        FriendshipEndOp::Cancel => {
            db.query_one(
                "DELETE FROM friendships WHERE user_id = ? AND friend_id = ? AND status = 'pending' AND requested_by = ? RETURNING user_id",
                &[
                    DbParam::Text(u1.to_string()),
                    DbParam::Text(u2.to_string()),
                    DbParam::Text(viewer_id.to_string()),
                ],
            )
            .await?
        }
        FriendshipEndOp::Decline => {
            db.query_one(
                "DELETE FROM friendships WHERE user_id = ? AND friend_id = ? AND status = 'pending' AND requested_by = ? RETURNING user_id",
                &[
                    DbParam::Text(u1.to_string()),
                    DbParam::Text(u2.to_string()),
                    DbParam::Text(target_id.to_string()),
                ],
            )
            .await?
        }
    };
    if row.is_some() {
        return Ok(true);
    }
    Ok(get_friendship_status(db, viewer_id, target_id).await? == "none")
}
