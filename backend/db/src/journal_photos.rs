//! See docs/features/journal-photos.md.

use std::collections::HashMap;

use betabook_domain::journal_photos::{
    JOURNAL_PHOTO_STORAGE_CEILING_BYTES, MAX_JOURNAL_PHOTO_BYTES_PER_USER,
    MAX_JOURNAL_PHOTO_UPLOADS_PER_MONTH, MAX_JOURNAL_PHOTOS_PER_ENTRY,
};
use serde::Serialize;

use crate::content_access::send_comment_visible_sql;
use crate::executor::{DbError, DbExecutor, DbParam};
use crate::sends::MutationError;

pub const JOURNAL_PHOTOS_BUCKET: &str = "JOURNAL_PHOTOS";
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
    Blocked,
    MonthlyLimit,
    AccountStorage,
    StoragePaused,
}

impl UploadRefusal {
    pub fn message(self) -> String {
        match self {
            Self::Unverified => "Verify your email address to add photos.".to_string(),
            Self::Blocked => "Photo uploads are turned off for this account.".to_string(),
            Self::MonthlyLimit => format!(
                "You've added {MAX_JOURNAL_PHOTO_UPLOADS_PER_MONTH} photos this month — that's the monthly limit."
            ),
            Self::AccountStorage => format!(
                "Your photos use the {} MB this account can store. Remove some to add more.",
                MAX_JOURNAL_PHOTO_BYTES_PER_USER / (1024 * 1024)
            ),
            Self::StoragePaused => {
                "Photo uploads are paused for everyone while we add storage. Try again later."
                    .to_string()
            }
        }
    }
}

pub struct UploadStanding {
    pub verified: bool,
    pub blocked: bool,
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
            "SELECT u.email_verified AS verified, u.photo_uploads_blocked AS blocked,
               (SELECT COALESCE(SUM(p.bytes), 0) FROM journal_photos p WHERE p.user_id = u.id) AS storedBytes,
               COALESCE((SELECT c.count FROM journal_photo_uploads c WHERE c.user_id = u.id AND c.month = ?), 0) AS uploads
             FROM user u WHERE u.id = ?",
            &[DbParam::Text(month.to_string()), DbParam::Text(user_id.to_string())],
        )
        .await?;
    let Some(row) = row else { return Ok(None) };
    Ok(Some(UploadStanding {
        verified: row.get_bool("verified")?,
        blocked: row.get_bool("blocked")?,
        stored_bytes: row.get_i64("storedBytes")?,
        uploads_this_month: row.get_i64("uploads")?,
    }))
}

impl UploadStanding {
    pub fn refusal(&self) -> Option<UploadRefusal> {
        if !self.verified {
            Some(UploadRefusal::Unverified)
        } else if self.blocked {
            Some(UploadRefusal::Blocked)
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
             WHERE EXISTS (SELECT 1 FROM user WHERE id = ?1 AND email_verified = 1 AND photo_uploads_blocked = 0)
               AND (SELECT COALESCE(SUM(bytes), 0) FROM journal_photos WHERE user_id = ?1) + ?5 <= ?7
               AND (SELECT COALESCE(SUM(bytes), 0) FROM journal_photos) + ?5 <= ?8
             RETURNING id",
            &[
                DbParam::Text(photo.user_id.to_string()),
                DbParam::Text(photo.key.to_string()),
                DbParam::Int(photo.width),
                DbParam::Int(photo.height),
                DbParam::Int(photo.bytes),
                DbParam::Int(photo.now_ms),
                DbParam::Int(MAX_JOURNAL_PHOTO_BYTES_PER_USER),
                DbParam::Int(JOURNAL_PHOTO_STORAGE_CEILING_BYTES),
            ],
        )
        .await?;
    if let Some(row) = row {
        return Ok(Ok(row.get_i64("id")?));
    }
    let standing = upload_standing(db, photo.user_id, "").await?;
    let refusal = match standing {
        None => UploadRefusal::Unverified,
        Some(s) if !s.verified => UploadRefusal::Unverified,
        Some(s) if s.blocked => UploadRefusal::Blocked,
        Some(s) if s.stored_bytes + photo.bytes > MAX_JOURNAL_PHOTO_BYTES_PER_USER => {
            UploadRefusal::AccountStorage
        }
        Some(_) => UploadRefusal::StoragePaused,
    };
    Ok(Err(refusal))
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
    attach.push(DbParam::Text(ids_json.clone()));
    attach.push(DbParam::Text(owner_id.to_string()));
    attach.push(DbParam::Text(ids_json.clone()));
    attach.extend(entry.param());
    stmts.push((
        format!(
            "UPDATE journal_photos SET entry_id = {entry_sql},
               position = (SELECT CAST(selection.key AS INTEGER) FROM json_each(?) selection WHERE selection.value = journal_photos.id)
             WHERE user_id = ? AND id IN (SELECT value FROM json_each(?))
               AND (entry_id IS NULL OR entry_id = {entry_sql})"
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
    if msg.contains("journal photo: entry is full") {
        return Some(MutationError::Validation(format!(
            "An entry can have up to {MAX_JOURNAL_PHOTOS_PER_ENTRY} photos."
        )));
    }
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

/// Only for entries the caller's own read already showed the viewer. The
/// commentary audience check lives in this statement rather than the feed's,
/// which is near D1's subquery limit.
pub async fn visible_photos<D: DbExecutor>(
    db: &D,
    viewer_id: Option<&str>,
    entry_ids: &[i64],
    ascents: &[(String, i64)],
) -> Result<VisiblePhotos, DbError> {
    let mut out = VisiblePhotos::default();
    if entry_ids.is_empty() && ascents.is_empty() {
        return Ok(out);
    }
    let mut params = vec![
        DbParam::Text(serde_json::to_string(entry_ids)?),
        DbParam::Text(serde_json::to_string(ascents)?),
    ];
    let vis = send_comment_visible_sql(viewer_id, "j.user_id", &mut params);
    let sql = format!(
        "SELECT p.entry_id AS entryId, j.user_id AS userId, j.climb_id AS climbId,
           j.is_ascent AS isAscent, p.id, p.width, p.height, p.object_key AS objectKey
         FROM journal_photos p JOIN journal_entries j ON j.id = p.entry_id
         WHERE (j.id IN (SELECT value FROM json_each(?1))
             OR (j.is_ascent = 1 AND EXISTS (
               SELECT 1 FROM json_each(?2) pair
               WHERE pair.value->>0 = j.user_id AND pair.value->>1 = j.climb_id)))
           AND (j.is_send_comment = 0 OR {vis})
         ORDER BY p.entry_id, p.position, p.id"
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

pub async fn pending_deletes<D: DbExecutor>(
    db: &D,
    key_prefix: Option<&str>,
    limit: usize,
) -> Result<Vec<String>, DbError> {
    let mut params = vec![DbParam::Text(JOURNAL_PHOTOS_BUCKET.to_string())];
    let prefix_sql = if let Some(prefix) = key_prefix {
        params.push(DbParam::Text(prefix.to_string()));
        "AND substr(object_key, 1, length(?2)) = ?2"
    } else {
        ""
    };
    params.push(DbParam::Int(limit as i64));
    let rows = db
        .query_all(
            &format!(
                "SELECT object_key AS objectKey FROM r2_pending_deletes
                 WHERE bucket = ?1 {prefix_sql}
                 ORDER BY queued_at LIMIT ?{}",
                params.len()
            ),
            &params,
        )
        .await?;
    rows.iter().map(|r| r.get_string("objectKey")).collect()
}

pub async fn clear_pending_deletes<D: DbExecutor>(db: &D, keys: &[String]) -> Result<(), DbError> {
    if keys.is_empty() {
        return Ok(());
    }
    db.execute(
        "DELETE FROM r2_pending_deletes
         WHERE bucket = ? AND object_key IN (SELECT value FROM json_each(?))",
        &[
            DbParam::Text(JOURNAL_PHOTOS_BUCKET.to_string()),
            DbParam::Text(serde_json::to_string(keys)?),
        ],
    )
    .await?;
    Ok(())
}
