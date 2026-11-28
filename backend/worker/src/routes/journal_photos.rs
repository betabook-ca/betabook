//! See docs/features/journal-photos.md.

use axum::{
    body::Body,
    extract::{OriginalUri, Path, State},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
};
use betabook_db::feed::FeedPage;
use betabook_db::journal::JournalEntry;
use betabook_db::journal_photos::{
    JournalPhoto, NewPhoto, UploadRefusal, clear_pending_deletes, insert_unattached,
    pending_deletes, release_upload, reserve_upload, sweep_unattached, upload_standing,
};
use betabook_domain::journal_photos::{
    ACCEPTED_JOURNAL_PHOTO_TYPES, JOURNAL_PHOTO_CACHE_CONTROL, JOURNAL_PHOTO_CONTENT_TYPE,
    JOURNAL_PHOTO_LONG_EDGE, JOURNAL_PHOTO_QUALITY, JOURNAL_PHOTO_UPLOADS_HINT_FROM,
    MAX_JOURNAL_PHOTO_UPLOAD_BYTES, MAX_JOURNAL_PHOTO_UPLOADS_PER_MONTH, PhotoUrlWindow,
    R2ReadCredentials, UNATTACHED_PHOTO_TTL_MS, fallback_photo_url, is_journal_photo_key,
    journal_photo_key, seed_photo_url, upload_dimensions, upload_month, verify_fallback_photo_url,
    webp_dimensions,
};
use serde::Serialize;
use worker::{Bucket, Env, HttpMetadata};

use super::actions::{ImageTransform, action_err, action_value, allow_rate_limit, transform_image};
use crate::auth::session::require_member_session;
use crate::state::{ApiError, AppState};

const BUCKET_BINDING: &str = "JOURNAL_PHOTOS";
const BUCKET_NAME: &str = "betabook-journal-photos";
const UNAVAILABLE: &str = "Photo uploads are unavailable right now. Please try again later.";
const UNREADABLE: &str = "That file doesn't look like a photo we can read. Try another one.";
const DRAIN_BATCH: usize = 500;

/// With read-only R2 credentials the browser loads photos straight from R2;
/// without them the Worker serves them behind an equivalent URL of its own.
pub(crate) struct PhotoSigner {
    source: SignedSource,
    /// Seed data's placeholder photos are honoured only on a local origin.
    local: bool,
}

enum SignedSource {
    R2(R2ReadCredentials),
    Worker(String),
}

impl PhotoSigner {
    pub(crate) fn for_state(state: &AppState) -> Result<Self, ApiError> {
        let local = crate::middleware::local_auth_base(&state.auth_url());
        let r2 = (
            state.env_var("R2_ACCOUNT_ID"),
            state.env_var("R2_PHOTO_ACCESS_KEY_ID"),
            state.env_var("R2_PHOTO_SECRET_ACCESS_KEY"),
        );
        let source = if let (Some(account_id), Some(access_key_id), Some(secret_access_key)) = r2 {
            SignedSource::R2(R2ReadCredentials {
                account_id,
                bucket: BUCKET_NAME.to_string(),
                access_key_id,
                secret_access_key,
            })
        } else {
            SignedSource::Worker(state.auth_secret()?)
        };
        Ok(Self { source, local })
    }

    fn sign(&self, key: &str, window: PhotoUrlWindow) -> String {
        if self.local
            && let Some(url) = seed_photo_url(key)
        {
            return url.to_string();
        }
        match &self.source {
            SignedSource::R2(creds) => creds.presigned_get(key, window),
            SignedSource::Worker(secret) => fallback_photo_url(key, window, secret),
        }
    }

    fn sign_all<'a>(&self, now_ms: i64, photos: impl Iterator<Item = &'a mut JournalPhoto>) {
        let window = PhotoUrlWindow::at(now_ms);
        for photo in photos {
            photo.url = self.sign(&photo.key, window);
        }
    }
}

pub(crate) fn sign_entries(state: &AppState, entries: &mut [JournalEntry]) -> Result<(), ApiError> {
    if entries.iter().all(|e| e.photos.is_empty()) {
        return Ok(());
    }
    PhotoSigner::for_state(state)?.sign_all(
        state.now_ms(),
        entries.iter_mut().flat_map(|e| e.photos.iter_mut()),
    );
    Ok(())
}

pub(crate) fn sign_feed(state: &AppState, page: &mut FeedPage) -> Result<(), ApiError> {
    let mut photos = page
        .days
        .iter_mut()
        .flat_map(|d| d.activities.iter_mut())
        .flat_map(|a| a.photos.iter_mut())
        .peekable();
    if photos.peek().is_none() {
        return Ok(());
    }
    PhotoSigner::for_state(state)?.sign_all(state.now_ms(), photos);
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
pub(crate) struct UploadedJournalPhoto {
    pub id: i64,
    pub url: String,
    pub width: i64,
    pub height: i64,
    /// Present once few enough of the month's uploads remain to mention.
    pub uploads_left: Option<i64>,
}

fn stored_size(width: u32, height: u32) -> (u32, u32) {
    let long = width.max(height);
    if long <= JOURNAL_PHOTO_LONG_EDGE {
        return (width, height);
    }
    let scale = |side: u32| {
        ((u64::from(side) * u64::from(JOURNAL_PHOTO_LONG_EDGE) + u64::from(long) / 2)
            / u64::from(long))
        .max(1) as u32
    };
    (scale(width), scale(height))
}

/// `Ok(Err)` is a refusal to show the climber. On any failure nothing stays
/// stored.
async fn store_photo(
    state: &AppState,
    bucket: &Bucket,
    owner: &str,
    data: &[u8],
    (source_width, source_height): (u32, u32),
    now: i64,
) -> Result<Result<JournalPhoto, String>, ApiError> {
    let (width, height) = stored_size(source_width, source_height);
    let spec = ImageTransform {
        width,
        height,
        fit: "scale-down",
        quality: JOURNAL_PHOTO_QUALITY,
    };
    let encoded = match transform_image(state, data, spec).await {
        Ok(bytes) => bytes,
        Err(message) => return Ok(Err(message)),
    };
    let Some((stored_width, stored_height)) = webp_dimensions(&encoded) else {
        return Ok(Err(UNREADABLE.to_string()));
    };

    let random = betabook_domain::password::random_bytes(16).map_err(ApiError::internal)?;
    let key = journal_photo_key(owner, &random);
    let bytes = encoded.len() as i64;
    bucket
        .put(&key, encoded)
        .http_metadata(HttpMetadata {
            content_type: Some(JOURNAL_PHOTO_CONTENT_TYPE.to_string()),
            cache_control: Some(JOURNAL_PHOTO_CACHE_CONTROL.to_string()),
            content_language: None,
            content_disposition: None,
            content_encoding: None,
            cache_expiry: None,
        })
        .execute()
        .await?;

    let inserted = insert_unattached(
        state.db(),
        &NewPhoto {
            user_id: owner,
            key: &key,
            width: i64::from(stored_width),
            height: i64::from(stored_height),
            bytes,
            now_ms: now,
        },
    )
    .await;
    match inserted {
        Ok(Ok(id)) => Ok(Ok(JournalPhoto {
            id,
            width: i64::from(stored_width),
            height: i64::from(stored_height),
            url: String::new(),
            key,
        })),
        Ok(Err(refusal)) => {
            let _ = bucket.delete(&key).await;
            Ok(Err(refusal.message()))
        }
        Err(err) => {
            let _ = bucket.delete(&key).await;
            Err(err.into())
        }
    }
}

pub(crate) async fn handle_upload(
    state: &AppState,
    headers: &HeaderMap,
    photo: Option<(Option<String>, Vec<u8>)>,
) -> Result<Response, ApiError> {
    let session = match require_member_session(state, headers).await {
        Ok(s) => s,
        Err(err) => return super::actions::session_error(err),
    };
    let owner = session.user.id.as_str();
    let Some((content_type, data)) = photo else {
        return Ok(action_err("Choose a photo to upload."));
    };
    if data.len() > MAX_JOURNAL_PHOTO_UPLOAD_BYTES {
        return Ok(action_err("That photo is too large — pick one under 3 MB."));
    }
    // The size comes from the file itself so the server can request exact
    // dimensions; the Images binding's local stand-in ignores `fit`.
    let accepted = content_type
        .as_deref()
        .is_some_and(|ct| ACCEPTED_JOURNAL_PHOTO_TYPES.contains(&ct));
    let Some(source) = accepted.then(|| upload_dimensions(&data)).flatten() else {
        return Ok(action_err(UNREADABLE));
    };

    let now = state.now_ms();
    let month = upload_month(now);
    let Some(standing) = upload_standing(state.db(), owner, &month).await? else {
        return Ok(action_err(UploadRefusal::Unverified.message()));
    };
    if let Some(refusal) = standing.refusal() {
        return Ok(action_err(refusal.message()));
    }
    let Ok(bucket) = state.env().bucket(BUCKET_BINDING) else {
        return Ok(action_err(UNAVAILABLE));
    };
    if !allow_rate_limit(state, "JOURNAL_PHOTO_RATE_LIMITER", owner).await {
        return Ok(action_err(
            "That's a lot of photos at once — try again in a minute.",
        ));
    }
    let Some(used) = reserve_upload(state.db(), owner, &month).await? else {
        return Ok(action_err(UploadRefusal::MonthlyLimit.message()));
    };
    let mut photo = match store_photo(state, &bucket, owner, &data, source, now).await {
        Ok(Ok(photo)) => photo,
        Ok(Err(message)) => {
            let _ = release_upload(state.db(), owner, &month).await;
            return Ok(action_err(message));
        }
        Err(err) => {
            let _ = release_upload(state.db(), owner, &month).await;
            return Err(err);
        }
    };
    PhotoSigner::for_state(state)?.sign_all(now, std::iter::once(&mut photo));
    let left = MAX_JOURNAL_PHOTO_UPLOADS_PER_MONTH - used;
    Ok(action_value(UploadedJournalPhoto {
        id: photo.id,
        url: photo.url,
        width: photo.width,
        height: photo.height,
        uploads_left: (used >= JOURNAL_PHOTO_UPLOADS_HINT_FROM).then_some(left),
    }))
}

fn not_found() -> Response {
    (
        StatusCode::NOT_FOUND,
        [(header::CACHE_CONTROL, "private, no-store")],
        Body::from("Not found"),
    )
        .into_response()
}

/// Serves a photo behind a Worker-signed URL when R2 credentials aren't set.
/// The signature is the whole authorization, exactly as with a presigned R2
/// URL: the read that signed it already checked the viewer's access.
#[worker::send]
pub async fn get_photo(
    State(state): State<AppState>,
    Path(key): Path<String>,
    OriginalUri(uri): OriginalUri,
) -> Result<Response, ApiError> {
    if !is_journal_photo_key(&key) {
        return Ok(not_found());
    }
    let mut expires = None;
    let mut signature = None;
    for (name, value) in url::form_urlencoded::parse(uri.query().unwrap_or("").as_bytes()) {
        match name.as_ref() {
            "expires" => expires = value.parse::<i64>().ok(),
            "signature" => signature = Some(value.into_owned()),
            _ => {}
        }
    }
    let (Some(expires), Some(signature)) = (expires, signature) else {
        return Ok(not_found());
    };
    let secret = state.auth_secret()?;
    if !verify_fallback_photo_url(&key, expires, &signature, &secret, state.now_ms()) {
        return Ok(not_found());
    }
    let Ok(bucket) = state.env().bucket(BUCKET_BINDING) else {
        return Ok(not_found());
    };
    let Some(object) = bucket.get(&key).execute().await? else {
        return Ok(not_found());
    };
    let Some(body) = object.body() else {
        return Ok(not_found());
    };
    let bytes = body.bytes().await?;
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, JOURNAL_PHOTO_CONTENT_TYPE)
        .header(header::CACHE_CONTROL, JOURNAL_PHOTO_CACHE_CONTROL)
        .header(header::CONTENT_LENGTH, bytes.len().to_string())
        .body(Body::from(bytes))
        .map_err(ApiError::internal)
}

async fn delete_keys(bucket: &Bucket, keys: Vec<String>) -> Result<(), worker::Error> {
    if keys.is_empty() {
        return Ok(());
    }
    bucket.delete_multiple(keys).await
}

/// Best-effort: the daily cron drains whatever this leaves.
pub(crate) async fn drain_deletes(state: &AppState, owner: Option<&str>) {
    let Ok(bucket) = state.env().bucket(BUCKET_BINDING) else {
        return;
    };
    let prefix = owner.map(|id| format!("{id}/"));
    let Ok(keys) = pending_deletes(state.db(), prefix.as_deref(), DRAIN_BATCH).await else {
        return;
    };
    if delete_keys(&bucket, keys.clone()).await.is_ok() {
        let _ = clear_pending_deletes(state.db(), &keys).await;
    }
}

pub(crate) async fn delete_account_photos(state: &AppState, user_id: &str) -> Result<(), ApiError> {
    let Ok(bucket) = state.env().bucket(BUCKET_BINDING) else {
        return Ok(());
    };
    let prefix = format!("{user_id}/");
    let mut cursor: Option<String> = None;
    loop {
        let mut list = bucket.list().prefix(&prefix);
        if let Some(c) = cursor.take() {
            list = list.cursor(c);
        }
        let page = list.execute().await?;
        let keys: Vec<String> = page.objects().into_iter().map(|obj| obj.key()).collect();
        delete_keys(&bucket, keys).await?;
        if !page.truncated() {
            return Ok(());
        }
        cursor = page.cursor();
    }
}

pub async fn run_daily_cleanup(env: &Env, now_ms: i64) -> Result<(), String> {
    let db = betabook_db::d1::D1Db::new(env.d1("DB").map_err(|e| e.to_string())?);
    sweep_unattached(&db, now_ms - UNATTACHED_PHOTO_TTL_MS)
        .await
        .map_err(|e| e.to_string())?;
    let bucket = env.bucket(BUCKET_BINDING).map_err(|e| e.to_string())?;
    loop {
        let keys = pending_deletes(&db, None, DRAIN_BATCH)
            .await
            .map_err(|e| e.to_string())?;
        let done = keys.len() < DRAIN_BATCH;
        delete_keys(&bucket, keys.clone())
            .await
            .map_err(|e| e.to_string())?;
        clear_pending_deletes(&db, &keys)
            .await
            .map_err(|e| e.to_string())?;
        if done {
            return Ok(());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::stored_size;

    #[test]
    fn stored_size_keeps_the_aspect_ratio_and_never_enlarges() {
        assert_eq!(stored_size(2048, 1536), (1600, 1200));
        assert_eq!(stored_size(1536, 2048), (1200, 1600));
        assert_eq!(stored_size(2048, 2048), (1600, 1600));
        assert_eq!(stored_size(1200, 800), (1200, 800));
        assert_eq!(stored_size(2048, 1), (1600, 1));
        assert_eq!(stored_size(2047, 1365), (1600, 1067));
    }
}
