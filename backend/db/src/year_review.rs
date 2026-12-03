//! Year in review: the rows the SPA builds a climber's recap from, its share
//! links and the banner's status check.
//!
//! The owner reads their own rows. A link reads the same rows, the recap as
//! the owner sees it, but every statement re-checks the token, so a link
//! revoked between two reads gets nothing from the second.

use crate::content_access::companions_json_sql;
use crate::executor::{DbError, DbExecutor, DbParam};
use crate::feed::JournalCompanion;
use crate::sends::MutationError;
use serde::Serialize;
use std::collections::BTreeMap;

const LIVE: &str = "(link.expires_at IS NULL OR link.expires_at>datetime('now'))";

/// A link is readable while it is live and its year is still `recap_year`,
/// the reader's recap year in the request's timezone: every link stops when
/// the year changes over. The owner's privacy doesn't enter into it: a link
/// shares what its owner sees.
fn readable(recap_year: i32, p: &mut Vec<DbParam>) -> String {
    p.push(i64::from(recap_year).into());
    format!("{LIVE} AND link.year=?")
}

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YearSend {
    climb_id: i64,
    climb_name: String,
    #[cfg_attr(
        feature = "api-spec",
        schemars(with = "betabook_domain::grades::ClimbType")
    )]
    climb_type: String,
    /// The send's suggested grade, the one grade every analytics chart uses.
    grade: i64,
    area_id: i64,
    #[cfg_attr(
        feature = "api-spec",
        schemars(with = "betabook_domain::wire::AscentStyle")
    )]
    ascent_style: String,
    date_sent: Option<String>,
    rating: Option<i64>,
    comment: Option<String>,
    /// The climb's community rating aggregate, including this send's rating.
    rating_sum: i64,
    rating_count: i64,
}

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YearSession {
    id: i64,
    climb_id: i64,
    climb_name: String,
    #[cfg_attr(
        feature = "api-spec",
        schemars(with = "betabook_domain::grades::ClimbType")
    )]
    climb_type: String,
    /// The climb's listed grade, for climbs tried but not sent.
    climb_grade: i64,
    area_id: i64,
    entry_date: String,
    sent: bool,
    is_ascent: bool,
    /// Tagged friends, for the requested year's sessions only.
    companions: Vec<JournalCompanion>,
}

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YearTrip {
    id: i64,
    name: String,
    start_date: String,
    end_date: String,
}

/// An area the owner climbed in, or an ancestor of one. `path` is root-first
/// and ends with the area itself.
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Serialize, Debug, PartialEq)]
pub struct YearArea {
    pub id: i64,
    pub name: String,
    pub path: Vec<i64>,
}

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Serialize)]
pub struct YearReviewData {
    sends: Vec<YearSend>,
    sessions: Vec<YearSession>,
    trips: Vec<YearTrip>,
    areas: Vec<YearArea>,
}

/// Who reads the rows. Each read puts the reader's check in its own WHERE.
pub enum YearReader<'a> {
    Owner,
    /// `recap_year` is the reader's, in the request's timezone.
    Link {
        token: &'a str,
        recap_year: i32,
    },
}

impl YearReader<'_> {
    fn covers(&self, owner_column: &str, p: &mut Vec<DbParam>) -> String {
        match self {
            Self::Owner => "1".to_owned(),
            Self::Link { token, recap_year } => {
                p.push((*token).into());
                let readable = readable(*recap_year, p);
                format!(
                    "EXISTS(SELECT 1 FROM year_review_share_links link
                     WHERE link.token=? AND link.user_id={owner_column} AND {readable})"
                )
            }
        }
    }
}

/// Everything the recap builder reads, and nothing the recap doesn't show:
/// all-time sends and sessions (new grades, new areas and return trips look
/// back before the year) with comments and companions only for the year,
/// trips that have started by `today` with names only for the year's, and
/// the area paths. A link gets positions in place of trip and entry ids.
pub async fn data<D: DbExecutor>(
    db: &D,
    owner: &str,
    reader: &YearReader<'_>,
    year: i32,
    today: &str,
) -> Result<YearReviewData, DbError> {
    let sends = sends(db, owner, reader, year).await?;
    let mut sessions = sessions(db, owner, reader, year).await?;
    let mut trips = trips(db, owner, reader, year, today).await?;
    let areas = areas(db, owner, reader).await?;
    if matches!(reader, YearReader::Link { .. }) {
        for (position, session) in sessions.iter_mut().enumerate() {
            session.id = position as i64;
        }
        for (position, trip) in trips.iter_mut().enumerate() {
            trip.id = position as i64;
        }
    }
    Ok(YearReviewData {
        sends,
        sessions,
        trips,
        areas,
    })
}

async fn sends<D: DbExecutor>(
    db: &D,
    owner: &str,
    reader: &YearReader<'_>,
    year: i32,
) -> Result<Vec<YearSend>, DbError> {
    // Earlier sends set the bar for new grades; only the year's are quoted.
    let mut p = vec![year.to_string().into(), owner.into()];
    let covered = reader.covers("s.user_id", &mut p);
    let sql = format!(
        "SELECT s.climb_id, c.name, c.type, s.suggested_grade, c.area_id, s.ascent_style,
           s.date_sent, s.rating, CASE WHEN substr(s.date_sent,1,4)=? THEN s.comment END comment,
           c.rating_sum, c.rating_count
         FROM sends s JOIN climbs c ON c.id=s.climb_id
         WHERE s.user_id=? AND {covered} ORDER BY s.date_sent, s.id"
    );
    db.query_all(&sql, &p)
        .await?
        .iter()
        .map(|r| {
            Ok(YearSend {
                climb_id: r.get_i64("climb_id")?,
                climb_name: r.get_string("name")?,
                climb_type: r.get_string("type")?,
                grade: r.get_i64("suggested_grade")?,
                area_id: r.get_i64("area_id")?,
                ascent_style: r.get_string("ascent_style")?,
                date_sent: r.get_opt_string("date_sent")?,
                rating: r.get_opt_i64("rating")?,
                comment: r.get_opt_string("comment")?,
                rating_sum: r.get_i64("rating_sum")?,
                rating_count: r.get_i64("rating_count")?,
            })
        })
        .collect()
}

async fn sessions<D: DbExecutor>(
    db: &D,
    owner: &str,
    reader: &YearReader<'_>,
    year: i32,
) -> Result<Vec<YearSession>, DbError> {
    // Companions are read as the owner sees them, and only for the year.
    let mut p = vec![year.to_string().into()];
    let companions = companions_json_sql(Some(owner), "j.id", &mut p);
    p.push(owner.into());
    let covered = reader.covers("j.user_id", &mut p);
    let sql = format!(
        "SELECT j.id, j.climb_id, c.name, c.type, c.grade, c.area_id, j.entry_date, j.sent,
           j.is_ascent, CASE WHEN substr(j.entry_date,1,4)=? THEN {companions} END companions
         FROM journal_entries j JOIN climbs c ON c.id=j.climb_id
         WHERE j.user_id=? AND j.kind='session' AND {covered} ORDER BY j.entry_date, j.id"
    );
    db.query_all(&sql, &p)
        .await?
        .iter()
        .map(|r| {
            Ok(YearSession {
                id: r.get_i64("id")?,
                climb_id: r.get_i64("climb_id")?,
                climb_name: r.get_string("name")?,
                climb_type: r.get_string("type")?,
                climb_grade: r.get_i64("grade")?,
                area_id: r.get_i64("area_id")?,
                entry_date: r.get_string("entry_date")?,
                sent: r.get_bool("sent")?,
                is_ascent: r.get_bool("is_ascent")?,
                companions: match r.get_opt_string("companions")? {
                    Some(json) => serde_json::from_str(&json)?,
                    None => Vec::new(),
                },
            })
        })
        .collect()
}

async fn trips<D: DbExecutor>(
    db: &D,
    owner: &str,
    reader: &YearReader<'_>,
    year: i32,
    today: &str,
) -> Result<Vec<YearTrip>, DbError> {
    // Earlier trips only count return visits, so they go out unnamed; a trip
    // that hasn't started isn't part of any recap.
    let mut p = vec![year.to_string().into(), owner.into(), today.into()];
    let covered = reader.covers("t.user_id", &mut p);
    let sql = format!(
        "SELECT t.id, CASE WHEN substr(t.start_date,1,4)=? THEN t.name ELSE '' END name,
           t.start_date, t.end_date FROM trips t
         WHERE t.user_id=? AND t.start_date<=? AND {covered} ORDER BY t.start_date, t.id"
    );
    db.query_all(&sql, &p)
        .await?
        .iter()
        .map(|r| {
            Ok(YearTrip {
                id: r.get_i64("id")?,
                name: r.get_string("name")?,
                start_date: r.get_string("start_date")?,
                end_date: r.get_string("end_date")?,
            })
        })
        .collect()
}

/// Root-first paths, with names, for every area holding one of the owner's
/// climbs and every ancestor of those. One statement and one reference to the
/// ancestor chain keeps it inside D1's CTE expansion limit, and names come
/// back in the same rows, so no IN list can pass D1's parameter limit.
async fn areas<D: DbExecutor>(
    db: &D,
    owner: &str,
    reader: &YearReader<'_>,
) -> Result<Vec<YearArea>, DbError> {
    let mut p = vec![owner.into()];
    let sends = reader.covers("s.user_id", &mut p);
    p.push(owner.into());
    let entries = reader.covers("j.user_id", &mut p);
    let sql = format!(
        "WITH RECURSIVE targets(area_id) AS (
           SELECT c.area_id FROM sends s JOIN climbs c ON c.id=s.climb_id WHERE s.user_id=? AND {sends}
           UNION
           SELECT c.area_id FROM journal_entries j JOIN climbs c ON c.id=j.climb_id WHERE j.user_id=? AND {entries}
         ),
         chain(area_id, ancestor_id, dist) AS (
           SELECT targets.area_id, areas.parent_id, 1 FROM targets JOIN areas ON areas.id=targets.area_id
           WHERE areas.parent_id IS NOT NULL
           UNION ALL
           SELECT chain.area_id, areas.parent_id, chain.dist+1 FROM chain JOIN areas ON areas.id=chain.ancestor_id
           WHERE areas.parent_id IS NOT NULL
         )
         SELECT t.area_id, self.name area_name, chain.ancestor_id, ancestor.name ancestor_name, chain.dist
         FROM targets t JOIN areas self ON self.id=t.area_id
         LEFT JOIN chain ON chain.area_id=t.area_id
         LEFT JOIN areas ancestor ON ancestor.id=chain.ancestor_id"
    );
    let mut names = BTreeMap::new();
    let mut chains: BTreeMap<i64, Vec<(i64, i64)>> = BTreeMap::new();
    for r in db.query_all(&sql, &p).await? {
        let area = r.get_i64("area_id")?;
        names.insert(area, r.get_string("area_name")?);
        let chain = chains.entry(area).or_default();
        if let (Some(ancestor), Some(dist)) =
            (r.get_opt_i64("ancestor_id")?, r.get_opt_i64("dist")?)
        {
            chain.push((dist, ancestor));
            names.insert(
                ancestor,
                r.get_opt_string("ancestor_name")?.unwrap_or_default(),
            );
        }
    }
    Ok(area_paths(&names, chains))
}

/// Every target area gets its full path, and every ancestor its own shorter
/// path, so a common ancestor can be printed and placed too.
fn area_paths(
    names: &BTreeMap<i64, String>,
    chains: BTreeMap<i64, Vec<(i64, i64)>>,
) -> Vec<YearArea> {
    let mut paths: BTreeMap<i64, Vec<i64>> = BTreeMap::new();
    for (area, mut chain) in chains {
        chain.sort_by_key(|(dist, _)| std::cmp::Reverse(*dist));
        let mut path: Vec<i64> = chain.into_iter().map(|(_, id)| id).collect();
        path.push(area);
        for depth in 1..path.len() {
            paths
                .entry(path[depth - 1])
                .or_insert_with(|| path[..depth].to_vec());
        }
        paths.insert(area, path);
    }
    paths
        .into_iter()
        .map(|(id, path)| YearArea {
            id,
            name: names.get(&id).cloned().unwrap_or_default(),
            path,
        })
        .collect()
}

/// The banner and journal card's cheap check: the year's days out and dated
/// sends, and whether the owner dismissed that year's banner. Not the recap.
pub struct YearStatus {
    pub days_out: i64,
    pub sends: i64,
    pub dismissed: bool,
}

pub async fn status<D: DbExecutor>(
    db: &D,
    owner: &str,
    year: i32,
    feature_id: &str,
) -> Result<YearStatus, DbError> {
    let from = format!("{year}-01-01");
    let to = format!("{year}-12-31");
    let row = db
        .query_one(
            "SELECT
               (SELECT COUNT(*) FROM (
                  SELECT entry_date FROM journal_entries
                  WHERE user_id=? AND kind='session' AND entry_date BETWEEN ? AND ?
                  UNION
                  SELECT date_sent FROM sends WHERE user_id=? AND date_sent BETWEEN ? AND ?)) days_out,
               (SELECT COUNT(*) FROM sends WHERE user_id=? AND date_sent BETWEEN ? AND ?) sends,
               EXISTS(SELECT 1 FROM feature_announcement_dismissals WHERE user_id=? AND feature_id=?) dismissed",
            &[
                owner.into(),
                from.as_str().into(),
                to.as_str().into(),
                owner.into(),
                from.as_str().into(),
                to.as_str().into(),
                owner.into(),
                from.as_str().into(),
                to.as_str().into(),
                owner.into(),
                feature_id.into(),
            ],
        )
        .await?
        .ok_or(DbError::Column("days_out"))?;
    Ok(YearStatus {
        days_out: row.get_i64("days_out")?,
        sends: row.get_i64("sends")?,
        dismissed: row.get_bool("dismissed")?,
    })
}

/// What a token resolves to. `Hidden` is no such token. An expired link (its
/// deadline passed, or its year is no longer the recap year) names its
/// owner, so the owner can be sent on.
pub enum ShareAccess {
    Hidden,
    Expired {
        owner: String,
        year: i32,
    },
    Visible {
        owner: String,
        name: String,
        image: Option<String>,
        year: i32,
    },
}

/// `recap_year` is the reader's, in the request's timezone.
pub async fn shared<D: DbExecutor>(
    db: &D,
    token: &str,
    recap_year: i32,
) -> Result<ShareAccess, DbError> {
    let mut p = Vec::new();
    let readable = readable(recap_year, &mut p);
    p.push(token.into());
    let sql = format!(
        "SELECT owner.id owner, owner.name, owner.image, link.year, ({readable}) readable
         FROM year_review_share_links link JOIN user owner ON owner.id=link.user_id
         WHERE link.token=?"
    );
    let Some(r) = db.query_one(&sql, &p).await? else {
        return Ok(ShareAccess::Hidden);
    };
    let owner = r.get_string("owner")?;
    let year = r.get_i64("year")? as i32;
    if !r.get_bool("readable")? {
        return Ok(ShareAccess::Expired { owner, year });
    }
    Ok(ShareAccess::Visible {
        owner,
        name: r.get_string("name")?,
        image: r.get_opt_string("image")?,
        year,
    })
}

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "api-spec", schemars(rename = "YearReviewShareLink"))]
pub struct ShareLink {
    pub token: String,
    pub expires_at: Option<String>,
}

/// The owner's live link for `year`, their recap year, for the Share dialog.
/// A link that stopped reads as none.
pub async fn owner_share<D: DbExecutor>(
    db: &D,
    owner: &str,
    year: i32,
) -> Result<Option<ShareLink>, DbError> {
    let sql = format!(
        "SELECT token, expires_at FROM year_review_share_links link
         WHERE user_id=? AND year=? AND {LIVE}"
    );
    db.query_one(&sql, &[owner.into(), i64::from(year).into()])
        .await?
        .map(|r| {
            Ok(ShareLink {
                token: r.get_string("token")?,
                expires_at: r.get_opt_string("expires_at")?,
            })
        })
        .transpose()
}

/// Publishes the recap year behind a link, or resets the clock on a live one.
/// Every link stops by `rollover`, the instant the owner's recap moves on,
/// so the stored deadline is never later and the dialog shows the real one.
/// Renewing a live link keeps its token; sharing again after it lapsed makes
/// a new one. A private profile can share too: the link shows what its owner
/// sees.
pub async fn share<D: DbExecutor>(
    db: &D,
    owner: &str,
    year: i32,
    modifier: Option<&str>,
    rollover: &str,
) -> Result<ShareLink, MutationError> {
    let sql = "INSERT INTO year_review_share_links (user_id, year, expires_at)
        SELECT u.id, ?, CASE WHEN ? IS NULL THEN datetime(?) ELSE min(datetime('now', ?), datetime(?)) END
        FROM user u WHERE u.id=?
        ON CONFLICT (user_id, year) DO UPDATE SET
          token = CASE WHEN year_review_share_links.expires_at IS NOT NULL
                    AND year_review_share_links.expires_at <= datetime('now')
                  THEN lower(hex(randomblob(16))) ELSE year_review_share_links.token END,
          expires_at = excluded.expires_at
        RETURNING token, expires_at";
    let row = db
        .query_one(
            sql,
            &[
                i64::from(year).into(),
                modifier.into(),
                rollover.into(),
                modifier.into(),
                rollover.into(),
                owner.into(),
            ],
        )
        .await?
        .ok_or_else(|| MutationError::Validation("Choose a year to share".into()))?;
    Ok(ShareLink {
        token: row.get_string("token")?,
        expires_at: row.get_opt_string("expires_at")?,
    })
}

/// Withdraws a year's link. Any stored year can be revoked.
pub async fn unshare<D: DbExecutor>(db: &D, owner: &str, year: i32) -> Result<(), DbError> {
    db.execute(
        "DELETE FROM year_review_share_links WHERE user_id=? AND year=?",
        &[owner.into(), i64::from(year).into()],
    )
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gives_every_ancestor_its_own_path() {
        let names = BTreeMap::from([
            (1, "Canada".to_owned()),
            (2, "BC".to_owned()),
            (3, "Squamish".to_owned()),
            (4, "Grand Wall".to_owned()),
        ]);
        let chains = BTreeMap::from([(4, vec![(1, 3), (3, 1), (2, 2)])]);
        let paths = area_paths(&names, chains);
        let path = |id: i64| paths.iter().find(|a| a.id == id).map(|a| a.path.clone());
        assert_eq!(path(4), Some(vec![1, 2, 3, 4]));
        assert_eq!(path(3), Some(vec![1, 2, 3]));
        assert_eq!(path(1), Some(vec![1]));
        assert_eq!(paths.len(), 4);
    }
}
