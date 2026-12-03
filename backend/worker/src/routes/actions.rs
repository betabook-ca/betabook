mod account;
mod catalog;
mod friendships;
pub(super) mod images;
mod journal;
mod sends;

use std::collections::HashSet;

use axum::{
    body::Body,
    extract::{Path, State},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
};
use betabook_db::auth::{get_user_by_id, get_user_id_by_name_nocase, insert_friend_request};
use betabook_db::sends::MutationError;
use betabook_db::social::update_user_display_name;
use betabook_domain::display_name::{DISPLAY_NAME_TAKEN_MESSAGE, display_name_problem};
use betabook_domain::sends::MAX_JOURNAL_COMPANIONS;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use url::Url;

use crate::auth::session::{require_member_session, resolve_optional_session};
use crate::state::{ApiError, AppState, now_iso_from_ms};

const MAX_ERROR_BODY_BYTES: usize = 4096;
const MAX_JSON_ACTION_BYTES: usize = 512 * 1024;
const MAX_MULTIPART_ACTION_BYTES: usize = 4 * 1024 * 1024;
const CONTACT_TO_EMAIL: &str = "hello@betabook.ca";
const CONTACT_FROM_EMAIL: &str = "Betabook <noreply@betabook.ca>";
const MIN_CONTACT_FILL_MS: f64 = 2000.0;
pub(super) const JOURNAL_RATE_LIMIT_MESSAGE: &str =
    "You're logging entries quickly — take a breather and try again in a minute.";

pub(super) fn action_ok() -> Response {
    crate::state::no_store_json(StatusCode::OK, json!({"ok":true}))
}

pub(super) fn action_value<T: Serialize>(value: T) -> Response {
    crate::state::no_store_json(StatusCode::OK, json!({"ok":true,"value":value}))
}

pub(super) fn action_err(message: impl Into<String>) -> Response {
    crate::state::no_store_json(StatusCode::OK, json!({"ok":false,"error":message.into()}))
}

/// Keep ordinary authentication denials in the action envelope, while internal
/// failures reach the request logger with their method and redacted route.
pub(super) fn session_error(error: ApiError) -> Result<Response, ApiError> {
    if error.status.is_server_error() {
        Err(error)
    } else if error.status == StatusCode::UNAUTHORIZED {
        Ok(action_err(
            "Your session has expired — sign in again to continue.",
        ))
    } else {
        Ok(action_err(error.message))
    }
}

pub(super) fn map_mutation_result<T, F>(
    res: Result<T, MutationError>,
    on_ok: F,
) -> Result<Response, ApiError>
where
    F: FnOnce(T) -> Response,
{
    match res {
        Ok(val) => Ok(on_ok(val)),
        Err(MutationError::Validation(msg)) => Ok(action_err(msg)),
        Err(MutationError::Db(err)) => Err(err.into()),
    }
}

pub(super) async fn allow_rate_limit(state: &AppState, binding: &str, key: &str) -> bool {
    let limiter = match state.env().rate_limiter(binding) {
        Ok(limiter) => limiter,
        Err(error) => {
            crate::observability::background_error(binding, error);
            return true;
        }
    };
    match limiter.limit(key.to_string()).await {
        Ok(outcome) => outcome.success,
        Err(error) => {
            crate::observability::background_error(binding, error);
            true
        }
    }
}

const PUSH_UNSUPPORTED_MESSAGE: &str = "This browser's notifications aren't supported.";

pub(super) fn today_utc(state: &AppState) -> String {
    let iso = now_iso_from_ms(state.now_ms());
    iso.get(..10).unwrap_or("2026-01-01").to_string()
}

pub(super) struct FormFields {
    entries: Vec<(String, String)>,
}

impl FormFields {
    pub(super) fn from_arg(value: Option<&Value>) -> Result<Self, &'static str> {
        let Some(obj) = value.and_then(Value::as_object) else {
            return Err("Invalid form data");
        };
        let Some(pairs) = obj.get("__formData").and_then(Value::as_array) else {
            return Err("Invalid form data");
        };
        let mut entries = Vec::with_capacity(pairs.len());
        for item in pairs {
            let Some(pair) = item.as_array() else {
                continue;
            };
            if let (Some(k), Some(v)) = (
                pair.first().and_then(Value::as_str),
                pair.get(1).and_then(Value::as_str),
            ) {
                entries.push((k.to_string(), v.to_string()));
            }
        }
        Ok(Self { entries })
    }

    pub(super) fn get(&self, key: &str) -> Option<&str> {
        self.entries
            .iter()
            .find(|(k, _)| k == key)
            .map(|(_, v)| v.as_str())
    }

    fn has(&self, key: &str) -> bool {
        self.entries.iter().any(|(k, _)| k == key)
    }

    fn get_all(&self, key: &str) -> Vec<String> {
        self.entries
            .iter()
            .filter(|(k, _)| k == key)
            .map(|(_, v)| v.clone())
            .collect()
    }

    fn require_trimmed(&self, key: &str, label: &str) -> Result<String, String> {
        let trimmed = self.get(key).map(str::trim).unwrap_or("");
        if trimmed.is_empty() {
            return Err(format!("{label} is required"));
        }
        Ok(trimmed.to_string())
    }

    fn trim_or_none(&self, key: &str) -> Option<String> {
        self.get(key)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
    }
}

fn read_companion_selection(form: &FormFields) -> Result<Option<Vec<String>>, String> {
    let raw = form.get_all("companion");
    if !form.has("companionsChanged") && raw.is_empty() {
        return Ok(None);
    }
    if raw.len() > 100 {
        return Err("Choose at most 10 friends".to_string());
    }
    let mut ids = Vec::new();
    let mut seen = HashSet::new();
    for id in raw {
        if id.trim().is_empty() || id.len() > 128 {
            return Err("Invalid friend selection".to_string());
        }
        if seen.insert(id.clone()) {
            ids.push(id);
        }
    }
    if ids.len() > MAX_JOURNAL_COMPANIONS {
        return Err("Choose at most 10 friends".to_string());
    }
    Ok(Some(ids))
}

fn read_photo_fields(form: &FormFields) -> Result<Option<Vec<i64>>, String> {
    let raw = form.get_all("photo");
    let ids: Vec<&str> = raw.iter().map(String::as_str).collect();
    betabook_db::journal_photos::read_photo_selection(form.has("photosChanged"), &ids)
}

fn read_video_fields(form: &FormFields) -> Option<Vec<String>> {
    form.has("videosChanged").then(|| form.get_all("video"))
}

pub(super) fn parse_pos_i64_arg(val: Option<&Value>, not_found: &str) -> Result<i64, String> {
    val.and_then(Value::as_i64)
        .and_then(betabook_domain::public_catalog::positive_id)
        .ok_or_else(|| not_found.to_string())
}

#[worker::send]
pub async fn client_errors(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Body,
) -> Response {
    let origin = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok());
    if origin != Some(state.request_origin.as_str()) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let key = crate::auth::limits::client_address(&headers);
    if !allow_rate_limit(&state, "CLIENT_ERROR_RATE_LIMITER", &key).await {
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    }
    let Ok(bytes) = axum::body::to_bytes(body, MAX_ERROR_BODY_BYTES).await else {
        return StatusCode::PAYLOAD_TOO_LARGE.into_response();
    };
    let Ok(report) = serde_json::from_slice::<Value>(&bytes) else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    let Some(event) = crate::observability::client_report(&report) else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    crate::observability::emit(event);
    StatusCode::NO_CONTENT.into_response()
}

#[derive(Deserialize)]
pub struct ActionCallBody {
    #[serde(default)]
    args: Vec<Value>,
}

#[derive(Deserialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
pub(crate) struct ContactPayload {
    name: Option<String>,
    email: Option<String>,
    message: Option<String>,
    website: Option<String>,
    elapsed: Option<f64>,
}

async fn handle_contact(
    state: &AppState,
    headers: &HeaderMap,
    payload: Value,
) -> Result<Response, ApiError> {
    let parsed: ContactPayload = serde_json::from_value(payload).unwrap_or(ContactPayload {
        name: None,
        email: None,
        message: None,
        website: None,
        elapsed: None,
    });

    let honeypot = parsed.website.as_deref().map(str::trim).unwrap_or("");
    let elapsed = parsed.elapsed.unwrap_or(0.0);
    if !honeypot.is_empty() || !elapsed.is_finite() || elapsed < MIN_CONTACT_FILL_MS {
        return Ok(action_ok());
    }

    let name = parsed
        .name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if let Some(n) = name
        && n.chars().count() > 100
    {
        return Ok(action_err("Name must be 100 characters or fewer"));
    }

    let email = parsed.email.as_deref().map(str::trim).unwrap_or("");
    if email.is_empty() {
        return Ok(action_err("Email is required"));
    }
    if email.chars().count() > 254 {
        return Ok(action_err("Email must be 254 characters or fewer"));
    }
    let valid_email = !email
        .chars()
        .any(|c| c.is_whitespace() || "<>,".contains(c))
        && email
            .split_once('@')
            .is_some_and(|(local, domain)| !local.is_empty() && domain.contains('.'));
    if !valid_email {
        return Ok(action_err("Enter a valid email address"));
    }

    let message = parsed.message.as_deref().map(str::trim).unwrap_or("");
    if message.is_empty() {
        return Ok(action_err("Message is required"));
    }
    if message.chars().count() > 5000 {
        return Ok(action_err("Message must be 5000 characters or fewer"));
    }

    let key = crate::auth::limits::client_address(headers);
    let limiter = state.env().rate_limiter("CONTACT_RATE_LIMITER")?;
    if !limiter.limit(key).await?.success {
        return Ok(action_err(
            "Too many messages from this network. Try again in a minute.",
        ));
    }

    let from_label: String = name
        .unwrap_or(email)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(60)
        .collect();
    let subject = format!("Betabook contact: {from_label}");
    let text = format!(
        "From: {}\nEmail: {email}\n\n{message}",
        name.unwrap_or("(no name given)")
    );

    if let Some(api_key) = state.env_var("RESEND_API_KEY") {
        let body = json!({
            "from": CONTACT_FROM_EMAIL,
            "to": [CONTACT_TO_EMAIL],
            "reply_to": email,
            "subject": subject,
            "text": text,
        });
        crate::auth::email::post_resend_email(&api_key, &body).await?;
    } else {
        let base_url = state.auth_url();
        let parsed_url = Url::parse(&base_url).map_err(ApiError::internal)?;
        let is_local = matches!(
            parsed_url.host_str(),
            Some("localhost" | "127.0.0.1" | "[::1]")
        );
        if !is_local {
            return Err(ApiError::internal("Email delivery is not configured"));
        }
        worker::console_log!("[dev] {subject} to {CONTACT_TO_EMAIL}, reply to {email}:\n{text}");
    }

    Ok(action_ok())
}

async fn accept_terms(
    state: &AppState,
    headers: &HeaderMap,
    args: &[Value],
) -> Result<Response, ApiError> {
    let Some(session) = resolve_optional_session(state, headers).await? else {
        return Ok(action_err("Not signed in"));
    };
    let version = args.first().and_then(Value::as_str);
    let agreed = args.get(1).and_then(Value::as_bool) == Some(true);
    if let Err(error) =
        crate::auth::routes::accept_current_terms(state, &session.user.id, version, agreed).await
    {
        return if error.status.is_server_error() {
            Err(error)
        } else {
            Ok(action_err(error.message))
        };
    }
    Ok(action_ok())
}

#[worker::send]
pub async fn dispatch_action(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(name): Path<String>,
    body: Body,
) -> Result<Response, ApiError> {
    use crate::rpc::Action;
    let Some(action) = Action::parse(&name) else {
        return Ok(action_err("Unknown action"));
    };
    let content_type = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();

    if content_type
        .to_ascii_lowercase()
        .starts_with("multipart/form-data")
    {
        let Ok(bytes) = axum::body::to_bytes(body, MAX_MULTIPART_ACTION_BYTES).await else {
            return Ok(action_err("That photo is too large — pick one under 3 MB."));
        };
        if !matches!(
            action,
            Action::UploadProfilePhoto | Action::UploadJournalPhoto
        ) {
            return Ok(action_err("Invalid request"));
        }
        let session = match require_member_session(&state, &headers).await {
            Ok(session) => session,
            Err(err) => return session_error(err),
        };
        if action == Action::UploadProfilePhoto {
            return images::handle_upload_profile_photo(&state, &session, &content_type, bytes)
                .await;
        }
        let photo = images::extract_multipart_field(bytes, &content_type, "photo")
            .await
            .map(|part| (part.content_type, part.data));
        return super::journal_photos::handle_upload(&state, &session, photo).await;
    }

    // A legal 50-row import can exceed 512 KiB when notes contain non-ASCII text.
    let max_json_bytes = if action == Action::ImportSends {
        1024 * 1024
    } else {
        MAX_JSON_ACTION_BYTES
    };
    let Ok(bytes) = axum::body::to_bytes(body, max_json_bytes).await else {
        return Ok(action_err("Request payload too large"));
    };
    let Ok(call) = serde_json::from_slice::<ActionCallBody>(&bytes) else {
        return Ok(action_err("Invalid action payload"));
    };

    let session = match action {
        Action::AcceptTerms => return accept_terms(&state, &headers, &call.args).await,
        Action::SubmitContactMessage => {
            return handle_contact(
                &state,
                &headers,
                call.args.into_iter().next().unwrap_or(Value::Null),
            )
            .await;
        }
        Action::ApproveChangeRequest | Action::RejectChangeRequest => {
            return super::moderation::review(&state, &headers, &name, &call.args).await;
        }
        Action::UploadProfilePhoto | Action::UploadJournalPhoto => {
            return Ok(action_err("Choose a photo to upload."));
        }
        _ => match require_member_session(&state, &headers).await {
            Ok(session) => session,
            Err(error) => return session_error(error),
        },
    };
    if matches!(
        action,
        Action::CreateArea
            | Action::UpdateArea
            | Action::CreateClimb
            | Action::UpdateClimb
            | Action::RequestAreaEdit
            | Action::RequestAreaDelete
            | Action::RequestAreaReparent
            | Action::RequestClimbEdit
            | Action::RequestClimbDelete
            | Action::RequestClimbMove
            | Action::RequestClimbMerge
            | Action::RequestClimbBreak
    ) && !allow_rate_limit(&state, "CATALOG_RATE_LIMITER", &session.user.id).await
    {
        return Ok(action_err(
            "Too many catalog changes. Try again in a minute.",
        ));
    }
    match action {
        Action::ResolveImportClimbs | Action::ResolveImportClimbsInAreas | Action::ImportSends => {
            super::imports::action(&state, &session, &name, &call.args, &bytes).await
        }

        Action::RequestAreaEdit
        | Action::RequestAreaDelete
        | Action::RequestAreaReparent
        | Action::RequestClimbEdit
        | Action::RequestClimbDelete
        | Action::RequestClimbMove
        | Action::RequestClimbMerge
        | Action::RequestClimbBreak => {
            super::moderation::request(&state, &session, &name, &call.args).await
        }
        Action::SaveGoal | Action::DeleteGoal | Action::ArchiveGoal => {
            super::goals::action(&state, &session, &name, &call.args).await
        }
        Action::AcknowledgeGoalAchievements => {
            super::goal_refresh::acknowledge(&state, &session, call.args.first()).await
        }
        Action::SaveAnalyticsLayout => {
            super::profile_analytics::save(&state, &session, &call.args).await
        }
        Action::CreateClimbList
        | Action::UpdateClimbList
        | Action::DeleteClimbList
        | Action::AddClimbToList
        | Action::SaveClimbListEdits
        | Action::ShareClimbList
        | Action::UnshareClimbList
        | Action::CopyClimbList => {
            super::climb_lists::action(&state, &session, &name, &call.args).await
        }
        Action::SaveTrip
        | Action::SaveTripNotes
        | Action::DeleteTrip
        | Action::RemoveMyTripTag
        | Action::ShareTrip
        | Action::UnshareTrip => super::trips::action(&name, &call.args, &state, &session).await,
        Action::ShareYearReview | Action::UnshareYearReview => {
            super::year_review::action(&name, &call.args, &state, &session).await
        }
        Action::UpdateDisplayName => {
            let form = match FormFields::from_arg(call.args.first()) {
                Ok(f) => f,
                Err(msg) => return Ok(action_err(msg)),
            };
            let trimmed = match form.require_trimmed("name", "Display name") {
                Ok(n) => n,
                Err(msg) => return Ok(action_err(msg)),
            };
            if let Some(problem) = display_name_problem(&trimmed) {
                return Ok(action_err(problem));
            }
            if let Some(holder) = get_user_id_by_name_nocase(state.db(), &trimmed).await?
                && holder != session.user.id
            {
                return Ok(action_err(DISPLAY_NAME_TAKEN_MESSAGE));
            }
            update_user_display_name(state.db(), &session.user.id, &trimmed, state.now_ms())
                .await?;
            Ok(action_ok())
        }
        Action::PinProject
        | Action::UnpinProject
        | Action::ShareProject
        | Action::UnshareProject => {
            super::projects::action(&state, &session, &call.args, &name).await
        }
        Action::DismissFeatureAnnouncement => {
            account::dismiss_announcement(&state, &session, &call.args).await
        }
        Action::SaveProductTourStatus => {
            account::save_product_tour_status(&state, &session, &call.args).await
        }
        Action::RequestFriendship => friendships::request(&state, &session, &call.args).await,
        Action::AcceptFriendRequest => friendships::accept(&state, &session, &call.args).await,
        Action::CancelFriendRequest | Action::DeclineFriendRequest | Action::RemoveFriendship => {
            friendships::end(&state, &session, &call.args, &name).await
        }
        Action::SetUserPrivate => account::set_user_private(&state, &session, &call.args).await,
        Action::SetJournalVisibility
        | Action::SetTripVisibility
        | Action::SetClimbListVisibility
        | Action::SetSendCommentVisibility => {
            account::set_visibility(&state, &session, &call.args, &name).await
        }
        Action::SetGradePreferences => {
            account::set_grade_preferences(&state, &session, &call.args).await
        }
        Action::SetNotificationPreferences => {
            account::set_notification_preferences(&state, &session, &call.args).await
        }
        Action::SavePushSubscription => {
            account::save_push_subscription(&state, &session, &call.args).await
        }
        Action::DeletePushSubscription => {
            account::delete_push_subscription(&state, &session, &call.args).await
        }
        Action::MarkNotificationsRead => account::mark_notifications_read(&state, &session).await,
        Action::ResetProfileShareLink => account::reset_share_link(&state, &session).await,
        Action::RemoveProfilePhoto => account::remove_profile_photo(&state, &session).await,
        Action::GetSendEditorData => sends::editor(&state, &session, &call.args).await,
        Action::CreateUndatedSend => sends::create_undated(&state, &session, &call.args).await,
        Action::UpdateSend => sends::update(&state, &session, &call.args).await,
        Action::DeleteSend => sends::delete(&state, &session, &call.args).await,
        Action::CreateJournalEntry => journal::create(&state, &session, &call.args).await,
        Action::UpdateJournalEntry => journal::update(&state, &session, &call.args).await,
        Action::DeleteJournalEntry => journal::delete(&state, &session, &call.args).await,
        Action::RemoveMyJournalTag => journal::remove_tag(&state, &session, &call.args).await,
        Action::CreateArea => catalog::create_area(&state, &call.args).await,
        Action::UpdateArea => catalog::update_area(&state, &call.args).await,
        Action::CreateClimb => catalog::create_climb(&state, &call.args).await,
        Action::UpdateClimb => catalog::update_climb(&state, &call.args).await,
        Action::AcceptTerms
        | Action::SubmitContactMessage
        | Action::ApproveChangeRequest
        | Action::RejectChangeRequest
        | Action::UploadProfilePhoto
        | Action::UploadJournalPhoto => unreachable!("handled before member dispatch"),
    }
}

#[cfg(test)]
mod argument_tests {
    use super::*;
    #[test]
    fn multipart_requires_the_named_form_field() {
        use futures_util::FutureExt;
        let data = axum::body::Bytes::from_static(b"--abc\r\nContent-Disposition: form-data; name=\"unrelated\"; filename=\"photo\"\r\n\r\nwrong\r\n--abc\r\nContent-Disposition: form-data; name=\"photo\"; filename=\"x.webp\"\r\nContent-Type: image/webp\r\n\r\ncorrect\r\n--abc--\r\n");
        let run =
            images::extract_multipart_field(data, "multipart/form-data; BOUNDARY=abc", "photo")
                .now_or_never()
                .flatten();
        assert_eq!(run.map(|p| p.data), Some(b"correct".to_vec()));
    }
    #[test]
    fn rpc_ids_fit_the_wire_integer_range() {
        assert_eq!(parse_pos_i64_arg(Some(&json!(42)), "missing"), Ok(42));
        for value in [json!(0), json!(1.0), json!(9007199254740992_i64)] {
            assert!(parse_pos_i64_arg(Some(&value), "missing").is_err());
        }
    }
}
