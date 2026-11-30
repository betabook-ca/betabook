//! See docs/features/journal-photos.md.

use std::collections::HashMap;

use betabook_domain::journal_photos::{
    MAX_JOURNAL_PHOTO_BYTES_PER_USER, MAX_JOURNAL_PHOTO_UPLOADS_PER_MONTH,
    MAX_JOURNAL_PHOTOS_PER_ENTRY,
};
use serde::Serialize;

use crate::content_access::{journal_visible_sql, send_comment_visible_sql};
use crate::executor::{DbError, DbExecutor, DbParam};
use crate::sends::MutationError;

pub const PHOTOS_CHANGED_MESSAGE: &str = "A photo is no longer available. Add it again, then save.";

/// A photo as readers receive it. `url` is empty until the Worker signs it:
/// the database layer never holds the credentials that make it viewable.
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct JournalPhoto {
    pub id: i64,
    pub width: i64,
    pub height: i64,
    pub url: String,
    #[serde(skip)]
    pub key: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UploadRefusal {
    Unverified,
    MonthlyLimit,
    AccountStorage,
}

impl UploadRefusal {
    pub fn message(self) -> String {
        match self {
            Self::Unverified => "Verify your email address to add photos.".to_string(),
            Self::MonthlyLimit => format!(
                "You've added {MAX_JOURNAL_PHOTO_UPLOADS_PER_MONTH} photos this month — that's the monthly limit."
            ),
            Self::AccountStorage => format!(
                "Your photos use the {} MB this account can store. Remove some to add more.",
                MAX_JOURNAL_PHOTO_BYTES_PER_USER / (1024 * 1024)
            ),
        }
    }
}

pub struct UploadStanding {
    pub verified: bool,
    pub stored_bytes: i64,
    pub uploads_this_month: i64,
}

pub async fn upload_standing<D: DbExecutor>(
    db: &D,
    user_id: &str,
    month: &str,
) -> Result<Option<UploadStanding>, DbError> {
    let row = db
        .query_one(
            "SELECT u.email_verified AS verified,
               (SELECT COALESCE(SUM(p.bytes), 0) FROM journal_photos p WHERE p.user_id = u.id) AS storedBytes,
               COALESCE((SELECT c.count FROM journal_photo_uploads c WHERE c.user_id = u.id AND c.month = ?), 0) AS uploads
             FROM user u WHERE u.id = ?",
            &[DbParam::Text(month.to_string()), DbParam::Text(user_id.to_string())],
        )
        .await?;
    let Some(row) = row else { return Ok(None) };
    Ok(Some(UploadStanding {
        verified: row.get_bool("verified")?,
        stored_bytes: row.get_i64("storedBytes")?,
        uploads_this_month: row.get_i64("uploads")?,
    }))
}

impl UploadStanding {
    pub fn refusal(&self) -> Option<UploadRefusal> {
        if !self.verified {
            Some(UploadRefusal::Unverified)
        } else if self.uploads_this_month >= MAX_JOURNAL_PHOTO_UPLOADS_PER_MONTH {
            Some(UploadRefusal::MonthlyLimit)
        } else if self.stored_bytes >= MAX_JOURNAL_PHOTO_BYTES_PER_USER {
            Some(UploadRefusal::AccountStorage)
        } else {
            None
        }
    }
}

/// Runs before the image transformation, which is what the monthly
/// allowance protects. `None` once the month is spent.
pub async fn reserve_upload<D: DbExecutor>(
    db: &D,
    user_id: &str,
    month: &str,
) -> Result<Option<i64>, DbError> {
    let row = db
        .query_one(
            "INSERT INTO journal_photo_uploads (user_id, month, count) VALUES (?, ?, 1)
             ON CONFLICT (user_id, month) DO UPDATE SET count = count + 1 WHERE count < ?
             RETURNING count",
            &[
                DbParam::Text(user_id.to_string()),
                DbParam::Text(month.to_string()),
                DbParam::Int(MAX_JOURNAL_PHOTO_UPLOADS_PER_MONTH),
            ],
        )
        .await?;
    row.map(|r| r.get_i64("count")).transpose()
}

/// Gives back an upload whose photo was never stored, so a server-side
/// failure doesn't spend the climber's allowance.
pub async fn release_upload<D: DbExecutor>(
    db: &D,
    user_id: &str,
    month: &str,
) -> Result<(), DbError> {
    db.execute(
        "UPDATE journal_photo_uploads SET count = count - 1
         WHERE user_id = ? AND month = ? AND count > 0",
        &[
            DbParam::Text(user_id.to_string()),
            DbParam::Text(month.to_string()),
        ],
    )
    .await?;
    Ok(())
}

pub struct NewPhoto<'a> {
    pub user_id: &'a str,
    pub key: &'a str,
    pub width: i64,
    pub height: i64,
    pub bytes: i64,
    pub now_ms: i64,
}

/// Every limit is checked in the INSERT itself, so parallel uploads cannot
/// pass one together.
pub async fn insert_unattached<D: DbExecutor>(
    db: &D,
    photo: &NewPhoto<'_>,
) -> Result<Result<i64, UploadRefusal>, DbError> {
    let row = db
        .query_one(
            "INSERT INTO journal_photos (user_id, object_key, width, height, bytes, created_at)
             SELECT ?1, ?2, ?3, ?4, ?5, ?6
             WHERE EXISTS (SELECT 1 FROM user WHERE id = ?1 AND email_verified = 1)
               AND (SELECT COALESCE(SUM(bytes), 0) FROM journal_photos WHERE user_id = ?1) + ?5 <= ?7
             RETURNING id",
            &[
                DbParam::Text(photo.user_id.to_string()),
                DbParam::Text(photo.key.to_string()),
                DbParam::Int(photo.width),
                DbParam::Int(photo.height),
                DbParam::Int(photo.bytes),
                DbParam::Int(photo.now_ms),
                DbParam::Int(MAX_JOURNAL_PHOTO_BYTES_PER_USER),
            ],
        )
        .await?;
    if let Some(row) = row {
        return Ok(Ok(row.get_i64("id")?));
    }
    let verified = upload_standing(db, photo.user_id, "")
        .await?
        .is_some_and(|s| s.verified);
    Ok(Err(if verified {
        UploadRefusal::AccountStorage
    } else {
        UploadRefusal::Unverified
    }))
}

#[derive(Clone, Copy)]
pub enum EntryRef {
    JustInserted,
    Existing(i64),
}

impl EntryRef {
    fn sql(self) -> &'static str {
        match self {
            Self::JustInserted => "last_insert_rowid()",
            Self::Existing(_) => "?",
        }
    }

    fn param(self) -> Option<DbParam> {
        match self {
            Self::JustInserted => None,
            Self::Existing(id) => Some(DbParam::Int(id)),
        }
    }
}

/// `None` leaves an entry's photos as they are.
pub fn read_photo_selection(
    photos_changed: bool,
    ids: &[&str],
) -> Result<Option<Vec<i64>>, String> {
    if !photos_changed {
        return Ok(None);
    }
    if ids.len() > MAX_JOURNAL_PHOTOS_PER_ENTRY {
        return Err(format!(
            "An entry can have up to {MAX_JOURNAL_PHOTOS_PER_ENTRY} photos."
        ));
    }
    let mut parsed = Vec::with_capacity(ids.len());
    for raw in ids {
        let id = raw
            .trim()
            .parse::<i64>()
            .ok()
            .filter(|id| *id > 0)
            .ok_or_else(|| PHOTOS_CHANGED_MESSAGE.to_string())?;
        if parsed.contains(&id) {
            return Err(PHOTOS_CHANGED_MESSAGE.to_string());
        }
        parsed.push(id);
    }
    Ok(Some(parsed))
}

/// The statements insert no rows, so a following `last_insert_rowid()` still
/// names the entry. A listed photo that is not the owner's, or already
/// belongs to another entry, fails the whole batch.
pub fn build_photo_attach_stmts(
    owner_id: &str,
    entry: EntryRef,
    photo_ids: &[i64],
) -> Result<Vec<(String, Vec<DbParam>)>, DbError> {
    let ids_json = serde_json::to_string(photo_ids)?;
    let entry_sql = entry.sql();
    let mut stmts = Vec::new();

    if let EntryRef::Existing(id) = entry {
        stmts.push((
            "DELETE FROM journal_photos
             WHERE entry_id = ? AND user_id = ? AND id NOT IN (SELECT value FROM json_each(?))"
                .to_string(),
            vec![
                DbParam::Int(id),
                DbParam::Text(owner_id.to_string()),
                DbParam::Text(ids_json.clone()),
            ],
        ));
    }
    if photo_ids.is_empty() {
        return Ok(stmts);
    }

    let mut attach = Vec::new();
    attach.extend(entry.param());
    attach.push(DbParam::Text(owner_id.to_string()));
    attach.push(DbParam::Text(ids_json.clone()));
    stmts.push((
        format!(
            "UPDATE journal_photos SET entry_id = {entry_sql}
             WHERE user_id = ? AND entry_id IS NULL AND id IN (SELECT value FROM json_each(?))"
        ),
        attach,
    ));

    let mut guard = vec![DbParam::Text(owner_id.to_string())];
    guard.extend(entry.param());
    guard.push(DbParam::Text(ids_json.clone()));
    guard.push(DbParam::Text(ids_json));
    stmts.push((
        format!(
            "INSERT INTO journal_photos (user_id)
             SELECT NULL WHERE (
               SELECT count(*) FROM journal_photos
               WHERE user_id = ? AND entry_id = {entry_sql} AND id IN (SELECT value FROM json_each(?))
             ) <> json_array_length(?)"
        ),
        guard,
    ));
    Ok(stmts)
}

pub fn photo_batch_error(err: &DbError) -> Option<MutationError> {
    let msg = err.to_string();
    if msg.contains("NOT NULL constraint failed: journal_photos.") {
        return Some(MutationError::Validation(
            PHOTOS_CHANGED_MESSAGE.to_string(),
        ));
    }
    None
}

#[derive(Default)]
pub struct VisiblePhotos {
    pub by_entry: HashMap<i64, Vec<JournalPhoto>>,
    /// Ascent entries' photos keyed by `(user_id, climb_id)`, for send rows.
    pub by_ascent: HashMap<(String, i64), Vec<JournalPhoto>>,
}

/// Only for entries, or sends' ascents, whose note the caller's own read
/// already showed the viewer. The commentary audience check lives in this
/// statement rather than the feed's, which is near D1's subquery limit. Each
/// branch starts from its id list so photos are found by index, never by
/// scanning `journal_photos`; UNION drops a photo both branches find.
pub async fn visible_photos<D: DbExecutor>(
    db: &D,
    viewer_id: Option<&str>,
    entry_ids: &[i64],
    ascents: &[(String, i64)],
) -> Result<VisiblePhotos, DbError> {
    let mut out = VisiblePhotos::default();
    if viewer_id.is_none() || (entry_ids.is_empty() && ascents.is_empty()) {
        return Ok(out);
    }
    let columns = "p.entry_id AS entryId, j.user_id AS userId, j.climb_id AS climbId,
           j.is_ascent AS isAscent, p.id AS id, p.width AS width, p.height AS height,
           p.object_key AS objectKey";
    let mut params = vec![DbParam::Text(serde_json::to_string(entry_ids)?)];
    let journal_vis = journal_visible_sql(viewer_id, "j.user_id", &mut params);
    let entry_vis = send_comment_visible_sql(viewer_id, "j.user_id", &mut params);
    params.push(DbParam::Text(serde_json::to_string(ascents)?));
    let ascent_vis = send_comment_visible_sql(viewer_id, "j.user_id", &mut params);
    let sql = format!(
        "SELECT {columns}
         FROM json_each(?) listed
         JOIN journal_entries j ON j.id = listed.value
         JOIN journal_photos p ON p.entry_id = j.id
         WHERE (j.is_ascent = 1 OR {journal_vis}) AND (j.is_send_comment = 0 OR {entry_vis})
         UNION
         SELECT {columns}
         FROM json_each(?) pair
         JOIN journal_entries j ON j.user_id = pair.value->>0
           AND j.climb_id = pair.value->>1 AND j.is_ascent = 1
         JOIN journal_photos p ON p.entry_id = j.id
         WHERE {ascent_vis}
         ORDER BY entryId, id"
    );
    for row in db.query_all(&sql, &params).await? {
        let photo = JournalPhoto {
            id: row.get_i64("id")?,
            width: row.get_i64("width")?,
            height: row.get_i64("height")?,
            url: String::new(),
            key: row.get_string("objectKey")?,
        };
        if row.get_bool("isAscent")?
            && let Some(climb_id) = row.get_opt_i64("climbId")?
        {
            out.by_ascent
                .entry((row.get_string("userId")?, climb_id))
                .or_default()
                .push(photo.clone());
        }
        out.by_entry
            .entry(row.get_i64("entryId")?)
            .or_default()
            .push(photo);
    }
    Ok(out)
}

pub async fn sweep_unattached<D: DbExecutor>(db: &D, cutoff_ms: i64) -> Result<u64, DbError> {
    db.execute(
        "DELETE FROM journal_photos WHERE entry_id IS NULL AND created_at < ?",
        &[DbParam::Int(cutoff_ms)],
    )
    .await
}

pub async fn pending_deletes<D: DbExecutor>(db: &D, limit: usize) -> Result<Vec<String>, DbError> {
    let rows = db
        .query_all(
            "SELECT object_key AS objectKey FROM journal_photo_deletes LIMIT ?",
            &[DbParam::Int(limit as i64)],
        )
        .await?;
    rows.iter().map(|r| r.get_string("objectKey")).collect()
}

pub async fn clear_pending_deletes<D: DbExecutor>(db: &D, keys: &[String]) -> Result<(), DbError> {
    if keys.is_empty() {
        return Ok(());
    }
    db.execute(
        "DELETE FROM journal_photo_deletes WHERE object_key IN (SELECT value FROM json_each(?))",
        &[DbParam::Text(serde_json::to_string(keys)?)],
    )
    .await?;
    Ok(())
}
