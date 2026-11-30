use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use betabook_db::auth::{
    CreateCredentialUser, CreateOAuthUser, IdentityConflict, SessionRecord, VerificationRow,
    create_oauth_user_and_account, create_session, create_user_with_credential,
    create_verification, delete_account_and_cleanup, delete_session_by_token, delete_verification,
    find_credential_password_by_user_id, find_oauth_account_user_id, find_user_by_email,
    find_valid_verification, find_verification, get_share_link_owner, get_terms_acceptance,
    get_user_by_id, get_user_id_by_name_nocase, link_oauth_account, mark_email_verified,
    record_terms_acceptance, reset_credential_password_and_revoke_sessions, unique_display_name,
};
use betabook_domain::display_name::{DISPLAY_NAME_TAKEN_MESSAGE, display_name_problem};
use betabook_domain::password::{
    LegacyEmailVerification, hash_password, legacy_email_verification, random_bytes, random_hex,
    verify_password,
};
use betabook_domain::profile_share::profile_share_from_path;
use betabook_domain::terms::{
    TERMS_REQUIRED_MESSAGE, TERMS_UPDATED_LABEL, TERMS_VERSION, has_accepted_current_terms,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use url::form_urlencoded;

use crate::auth::cookies::{
    OAUTH_STATE_COOKIE, SESSION_EXPIRES_MS, build_oauth_state_cookie, build_session_cookie_header,
    clear_oauth_state_cookie, clear_session_cookies, read_session_token, read_signed_cookie,
};
use crate::auth::email::{
    send_reset_password_email, send_verification_email, welcome_new_account_once,
};
use crate::auth::session::resolve_optional_session;
use crate::state::{ApiError, AppState, http_get_bearer_json, http_post_form};

const MIN_PASSWORD_LEN: usize = 8;
const MAX_PASSWORD_LEN: usize = 128;
const VERIFICATION_TTL_MS: i64 = 1000 * 60 * 60;
const PASSWORD_RESET_TTL_MS: i64 = 1000 * 60 * 60;

fn safe_relative_path(raw: Option<&str>, fallback: &str, auth_url: &str) -> String {
    let Some(input) = raw.filter(|s| !s.contains('\\') && !s.chars().any(char::is_control)) else {
        return fallback.into();
    };
    let Ok(base) = url::Url::parse(auth_url) else {
        return fallback.into();
    };
    let target = if input.starts_with('/') && !input.starts_with("//") {
        base.join(input)
    } else {
        url::Url::parse(input)
    };
    let Ok(target) = target else {
        return fallback.into();
    };

    // The Location header receives a path. A serialized path must remain local
    // when the browser resolves it again, including after dot-segment normalization.
    let location = &target[url::Position::BeforePath..];
    if target.origin() != base.origin()
        || !target.username().is_empty()
        || target.password().is_some()
        || !location.starts_with('/')
        || location.starts_with("//")
    {
        return fallback.into();
    }
    location.into()
}

/// Set the error on the validated, relative return URL without changing its fragment
/// or dropping other parameters (in particular the SPA's nested `next` route).
fn callback_error_location(callback: &str, error: &str) -> String {
    let (path_query, fragment) = callback.split_once('#').unwrap_or((callback, ""));
    let (path, query) = path_query.split_once('?').unwrap_or((path_query, ""));
    let mut params = form_urlencoded::Serializer::new(String::new());
    params.extend_pairs(form_urlencoded::parse(query.as_bytes()).filter(|(key, _)| key != "error"));
    params.append_pair("error", error);
    let mut location = format!("{path}?{}", params.finish());
    if callback.contains('#') {
        location.push('#');
        location.push_str(fragment);
    }
    location
}

fn no_store_json(status: StatusCode, body: Value) -> Response {
    let mut resp = (status, Json(body)).into_response();
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    resp
}

fn redirect_response(location: &str, cookies: &[String]) -> Response {
    let mut resp = (
        StatusCode::FOUND,
        [
            (header::LOCATION, location),
            (header::CACHE_CONTROL, "private, no-store"),
        ],
        axum::body::Body::empty(),
    )
        .into_response();
    for cookie in cookies {
        if let Ok(val) = HeaderValue::from_str(cookie) {
            resp.headers_mut().append(header::SET_COOKIE, val);
        }
    }
    resp
}

async fn verify_turnstile(
    state: &AppState,
    headers: &HeaderMap,
    body_token: Option<&str>,
) -> Result<(), ApiError> {
    let (Some(_site_key), Some(secret_key)) = (
        state.env_var("TURNSTILE_SITE_KEY"),
        state.env_var("TURNSTILE_SECRET_KEY"),
    ) else {
        return Ok(());
    };
    let token = headers
        .get("x-captcha-response")
        .and_then(|v| v.to_str().ok())
        .or(body_token)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            ApiError::with_code(
                StatusCode::FORBIDDEN,
                "CAPTCHA_REQUIRED",
                "Please complete the verification check.",
            )
        })?;

    let mut encoder = form_urlencoded::Serializer::new(String::new());
    encoder.append_pair("secret", &secret_key);
    encoder.append_pair("response", token);
    if let Some(ip) = headers
        .get("cf-connecting-ip")
        .and_then(|v| v.to_str().ok())
    {
        encoder.append_pair("remoteip", ip);
    }
    let form = encoder.finish();
    let (status, resp_text) = http_post_form(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        &form,
    )
    .await?;
    let parsed: Value = serde_json::from_str(&resp_text).unwrap_or(Value::Null);
    if !(200..300).contains(&status) || parsed.get("success").and_then(Value::as_bool) != Some(true)
    {
        return Err(ApiError::with_code(
            StatusCode::FORBIDDEN,
            "CAPTCHA_FAILED",
            "Verification failed — please try again.",
        ));
    }
    Ok(())
}

async fn resolve_referred_by(
    state: &AppState,
    share_path: Option<&str>,
) -> Result<Option<String>, ApiError> {
    let Some((user_id, token)) = profile_share_from_path(share_path) else {
        return Ok(None);
    };
    let Some(owner) = get_share_link_owner(state.db(), &token).await? else {
        return Ok(None);
    };
    if owner.id == user_id {
        Ok(Some(user_id))
    } else {
        Ok(None)
    }
}

/// Signup accepts practical mailbox addresses with DNS-style domains, as the
/// previous email validator did. Existing account lookup stays compatible.
fn valid_signup_email(address: &str) -> bool {
    #[expect(clippy::expect_used, reason = "constant email pattern")]
    static EMAIL: std::sync::LazyLock<regex_lite::Regex> = std::sync::LazyLock::new(|| {
        regex_lite::Regex::new(r"^(?:[A-Za-z0-9_'+-]+\.)*[A-Za-z0-9_'+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$")
            .expect("valid signup email pattern")
    });
    address.len() <= 254 && address.find('@').is_some_and(|at| at <= 64) && EMAIL.is_match(address)
}

fn invalid_credentials() -> ApiError {
    ApiError::with_code(
        StatusCode::UNAUTHORIZED,
        "INVALID_EMAIL_OR_PASSWORD",
        "Invalid email or password",
    )
}

/// Keep failed credential lookups on the password-work path using bounded input.
fn reject_without_credential(error: ApiError) -> Result<Response, ApiError> {
    hash_password("betabook-dummy-password").map_err(ApiError::internal)?;
    Err(error)
}

fn validate_password_len(password: &str) -> Result<(), ApiError> {
    let len = password.encode_utf16().take(MAX_PASSWORD_LEN + 1).count();
    if len < MIN_PASSWORD_LEN {
        return Err(ApiError::with_code(
            StatusCode::BAD_REQUEST,
            "PASSWORD_TOO_SHORT",
            format!("Password must be at least {MIN_PASSWORD_LEN} characters."),
        ));
    }
    if len > MAX_PASSWORD_LEN {
        return Err(ApiError::with_code(
            StatusCode::BAD_REQUEST,
            "PASSWORD_TOO_LONG",
            format!("Password must be at most {MAX_PASSWORD_LEN} characters."),
        ));
    }
    Ok(())
}

#[worker::send]
pub async fn get_session(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let session = resolve_optional_session(&state, &headers).await?;
    let body = match session {
        Some(data) => serde_json::to_value(data).map_err(ApiError::internal)?,
        None => Value::Null,
    };
    Ok(no_store_json(StatusCode::OK, body))
}

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SignUpEmailBody {
    pub name: String,
    pub email: String,
    pub password: String,
    #[serde(rename = "callbackURL")]
    pub callback_url: Option<String>,
    pub accepted_terms_version: Option<String>,
    pub share_path: Option<String>,
    pub captcha_token: Option<String>,
}

#[worker::send]
pub async fn sign_up_email(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<SignUpEmailBody>,
) -> Result<Response, ApiError> {
    verify_turnstile(&state, &headers, body.captcha_token.as_deref()).await?;

    if body.accepted_terms_version.as_deref() != Some(TERMS_VERSION) {
        return Err(ApiError::with_code(
            StatusCode::BAD_REQUEST,
            "TERMS_ACCEPTANCE_REQUIRED",
            TERMS_REQUIRED_MESSAGE,
        ));
    }

    let name = body.name.trim();
    if let Some(problem) = display_name_problem(name) {
        return Err(ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, problem));
    }
    let email = body.email.trim().to_ascii_lowercase();
    if !valid_signup_email(&email) {
        return Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "Enter a valid email address.",
        ));
    }
    validate_password_len(&body.password)?;

    let name_taken = || ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, DISPLAY_NAME_TAKEN_MESSAGE);
    if get_user_id_by_name_nocase(state.db(), name)
        .await?
        .is_some()
    {
        return Err(name_taken());
    }
    let password_hash = hash_password(&body.password).map_err(ApiError::internal)?;
    let user_id = random_hex(16).map_err(ApiError::internal)?;
    let accepted = || {
        no_store_json(
            StatusCode::OK,
            json!({
                "token":Value::Null,"user":{"id":user_id,"name":name,"email":email,"emailVerified":false}
            }),
        )
    };
    if find_user_by_email(state.db(), &email).await?.is_some() {
        return Ok(accepted());
    }

    let referred_by = resolve_referred_by(&state, body.share_path.as_deref()).await?;
    let account_id = random_hex(16).map_err(ApiError::internal)?;
    let ver_id = random_hex(16).map_err(ApiError::internal)?;
    let ver_token = random_hex(24).map_err(ApiError::internal)?;
    let now = state.now_ms();

    if let Err(error) = create_user_with_credential(
        state.db(),
        &CreateCredentialUser {
            user_id: &user_id,
            account_id: &account_id,
            name,
            email: &email,
            password_hash: &password_hash,
            terms_version: TERMS_VERSION,
            referred_by: referred_by.as_deref(),
            now_ms: now,
        },
    )
    .await
    {
        return match IdentityConflict::from_error(&error) {
            Some(IdentityConflict::DisplayName) => Err(name_taken()),
            Some(IdentityConflict::Email) => {
                if get_user_id_by_name_nocase(state.db(), name)
                    .await?
                    .is_some()
                {
                    Err(name_taken())
                } else {
                    Ok(accepted())
                }
            }
            _ => Err(error.into()),
        };
    }

    create_verification(
        state.db(),
        &VerificationRow {
            id: ver_id,
            identifier: format!("email-verification:{ver_token}"),
            value: user_id.clone(),
            expires_at: now + VERIFICATION_TTL_MS,
        },
        now,
    )
    .await?;

    let callback = safe_relative_path(body.callback_url.as_deref(), "/sign-in", &state.auth_url());
    let mut qs = form_urlencoded::Serializer::new(String::new());
    qs.append_pair("token", &ver_token);
    qs.append_pair("callbackURL", &callback);
    let verify_url = format!(
        "{}/api/auth/verify-email?{}",
        state.auth_url().trim_end_matches('/'),
        qs.finish()
    );
    if let Err(err) = send_verification_email(&state, &email, &verify_url).await {
        crate::observability::background_error("verification_email", err);
    }

    Ok(accepted())
}

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SendVerificationBody {
    pub email: String,
    #[serde(rename = "callbackURL")]
    pub callback_url: Option<String>,
}

#[worker::send]
pub async fn send_verification_email_route(
    State(state): State<AppState>,
    Json(body): Json<SendVerificationBody>,
) -> Result<Response, ApiError> {
    let email = body.email.trim().to_ascii_lowercase();
    if let Some(user) = find_user_by_email(state.db(), &email).await?
        && !user.email_verified
    {
        let ver_id = random_hex(16).map_err(ApiError::internal)?;
        let ver_token = random_hex(24).map_err(ApiError::internal)?;
        let now = state.now_ms();
        create_verification(
            state.db(),
            &VerificationRow {
                id: ver_id,
                identifier: format!("email-verification:{ver_token}"),
                value: user.id,
                expires_at: now + VERIFICATION_TTL_MS,
            },
            now,
        )
        .await?;
        let callback =
            safe_relative_path(body.callback_url.as_deref(), "/sign-in", &state.auth_url());
        let mut qs = form_urlencoded::Serializer::new(String::new());
        qs.append_pair("token", &ver_token);
        qs.append_pair("callbackURL", &callback);
        let verify_url = format!(
            "{}/api/auth/verify-email?{}",
            state.auth_url().trim_end_matches('/'),
            qs.finish()
        );
        if let Err(err) = send_verification_email(&state, &user.email, &verify_url).await {
            crate::observability::background_error("verification_email", err);
        }
    }
    Ok(no_store_json(StatusCode::OK, json!({ "status": true })))
}

#[derive(Deserialize)]
pub struct VerifyEmailQuery {
    pub token: Option<String>,
    #[serde(rename = "callbackURL")]
    pub callback_url: Option<String>,
}

#[worker::send]
pub async fn verify_email(
    State(state): State<AppState>,
    Query(query): Query<VerifyEmailQuery>,
) -> Result<Response, ApiError> {
    let fallback = safe_relative_path(query.callback_url.as_deref(), "/sign-in", &state.auth_url());
    let failure = |code| redirect_response(&callback_error_location(&fallback, code), &[]);
    let Some(token) = query.token.as_deref().filter(|s| !s.is_empty()) else {
        return Ok(failure("INVALID_TOKEN"));
    };
    let identifier = format!("email-verification:{token}");
    let now = state.now_ms();
    let stored = find_verification(state.db(), &identifier, None).await?;
    let user = if let Some(ver) = &stored {
        if ver.expires_at <= now {
            return Ok(failure("TOKEN_EXPIRED"));
        }
        get_user_by_id(state.db(), &ver.value).await?
    } else {
        match legacy_email_verification(token, &state.auth_secret()?, now) {
            Some(LegacyEmailVerification::Current { user_id, email }) => {
                get_user_by_id(state.db(), &user_id)
                    .await?
                    .filter(|user| user.email == email)
            }
            Some(LegacyEmailVerification::Expired) => return Ok(failure("TOKEN_EXPIRED")),
            None => None,
        }
    };
    let Some(user) = user else {
        return Ok(failure("INVALID_TOKEN"));
    };
    if !user.email_verified {
        mark_email_verified(state.db(), &user.id, now).await?;
    }
    if let Some(ver) = stored {
        delete_verification(state.db(), &ver.id).await?;
    }
    if !user.email_verified {
        welcome_new_account_once(&state, &user.id, &user.email, &user.name).await;
    }
    Ok(redirect_response(&fallback, &[]))
}

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SignInEmailBody {
    pub email: String,
    pub password: String,
    pub captcha_token: Option<String>,
}

#[worker::send]
pub async fn sign_in_email(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<SignInEmailBody>,
) -> Result<Response, ApiError> {
    verify_turnstile(&state, &headers, body.captcha_token.as_deref()).await?;

    if let Err(error) = validate_password_len(&body.password) {
        return reject_without_credential(error);
    }
    let email = body.email.trim().to_ascii_lowercase();
    let Some(user) = find_user_by_email(state.db(), &email).await? else {
        return reject_without_credential(invalid_credentials());
    };
    let Some(stored_hash) = find_credential_password_by_user_id(state.db(), &user.id).await? else {
        return reject_without_credential(invalid_credentials());
    };
    if !verify_password(&stored_hash, &body.password) {
        return Err(invalid_credentials());
    }
    if !user.email_verified {
        return Err(ApiError::with_code(
            StatusCode::FORBIDDEN,
            "EMAIL_NOT_VERIFIED",
            "Email not verified",
        ));
    }

    let now = state.now_ms();
    let session_id = random_hex(16).map_err(ApiError::internal)?;
    let session_token = random_hex(24).map_err(ApiError::internal)?;
    let ip_address = headers
        .get("cf-connecting-ip")
        .and_then(|v| v.to_str().ok())
        .map(ToString::to_string);
    let user_agent = headers
        .get(header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .map(ToString::to_string);

    create_session(
        state.db(),
        &SessionRecord {
            id: session_id,
            expires_at: now + SESSION_EXPIRES_MS,
            token: session_token.clone(),
            created_at: now,
            updated_at: now,
            ip_address,
            user_agent,
            user_id: user.id.clone(),
        },
    )
    .await?;

    let secret = state.auth_secret()?;
    let cookie = build_session_cookie_header(&session_token, &secret, state.is_secure_cookies());
    let mut resp = no_store_json(
        StatusCode::OK,
        json!({
            "redirect": false,
            "token": session_token,
            "user": {
                "id": user.id,
                "name": user.name,
                "email": user.email,
                "emailVerified": user.email_verified,
                "image": user.image,
                "role": user.role,
            }
        }),
    );
    if let Ok(val) = HeaderValue::from_str(&cookie) {
        resp.headers_mut().append(header::SET_COOKIE, val);
    }
    Ok(resp)
}

#[worker::send]
pub async fn sign_out(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let secret = state.auth_secret()?;
    let secure = state.is_secure_cookies();
    if let Some(token) = read_session_token(&headers, &secret, secure) {
        delete_session_by_token(state.db(), &token).await?;
    }
    let mut resp = no_store_json(StatusCode::OK, json!({ "success": true }));
    clear_session_cookies(resp.headers_mut());
    Ok(resp)
}

#[derive(Deserialize)]
pub struct LegacyResetQuery {
    #[serde(rename = "callbackURL")]
    callback_url: Option<String>,
}

/// Honor previously delivered password-reset email links after switching workers.
#[worker::send]
pub async fn reset_link(
    State(state): State<AppState>,
    Path(token): Path<String>,
    Query(query): Query<LegacyResetQuery>,
) -> Result<Response, ApiError> {
    let base = url::Url::parse(&state.auth_url()).map_err(ApiError::internal)?;
    let mut target = query
        .callback_url
        .as_deref()
        .and_then(|raw| base.join(raw).ok())
        .filter(|url| {
            url.origin() == base.origin() && url.username().is_empty() && url.password().is_none()
        })
        .unwrap_or(base.join("/reset-password").map_err(ApiError::internal)?);
    if find_valid_verification(
        state.db(),
        &format!("reset-password:{token}"),
        state.now_ms(),
    )
    .await?
    .is_some()
    {
        target.query_pairs_mut().append_pair("token", &token);
    } else {
        target
            .query_pairs_mut()
            .append_pair("error", "INVALID_TOKEN");
    }
    Ok(redirect_response(target.as_str(), &[]))
}

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestPasswordResetBody {
    pub email: String,
    pub redirect_to: Option<String>,
    pub captcha_token: Option<String>,
}

#[worker::send]
pub async fn request_password_reset(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<RequestPasswordResetBody>,
) -> Result<Response, ApiError> {
    verify_turnstile(&state, &headers, body.captcha_token.as_deref()).await?;
    let email = body.email.trim().to_ascii_lowercase();
    if let Some(user) = find_user_by_email(state.db(), &email).await? {
        let ver_id = random_hex(16).map_err(ApiError::internal)?;
        let reset_token = random_hex(24).map_err(ApiError::internal)?;
        let now = state.now_ms();
        create_verification(
            state.db(),
            &VerificationRow {
                id: ver_id,
                identifier: format!("reset-password:{reset_token}"),
                value: user.id,
                expires_at: now + PASSWORD_RESET_TTL_MS,
            },
            now,
        )
        .await?;
        let redirect_path = safe_relative_path(
            body.redirect_to.as_deref(),
            "/reset-password",
            &state.auth_url(),
        );
        let sep = if redirect_path.contains('?') {
            '&'
        } else {
            '?'
        };
        let reset_url = format!(
            "{}{redirect_path}{sep}token={reset_token}",
            state.auth_url().trim_end_matches('/')
        );
        if let Err(err) = send_reset_password_email(&state, &user.email, &reset_url).await {
            crate::observability::background_error("password_reset_email", err);
        }
    }
    Ok(no_store_json(StatusCode::OK, json!({ "status": true })))
}

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResetPasswordBody {
    pub new_password: String,
    pub token: String,
}

#[worker::send]
pub async fn reset_password(
    State(state): State<AppState>,
    Json(body): Json<ResetPasswordBody>,
) -> Result<Response, ApiError> {
    validate_password_len(&body.new_password)?;
    let identifier = format!("reset-password:{}", body.token);
    let now = state.now_ms();
    let Some(ver) = find_valid_verification(state.db(), &identifier, now).await? else {
        return Err(ApiError::with_code(
            StatusCode::BAD_REQUEST,
            "INVALID_TOKEN",
            "Invalid or expired token",
        ));
    };
    let hash = hash_password(&body.new_password).map_err(ApiError::internal)?;
    let new_account_id = random_hex(16).map_err(ApiError::internal)?;
    let consumed = reset_credential_password_and_revoke_sessions(
        state.db(),
        &ver.value,
        &new_account_id,
        &hash,
        &ver.id,
        now,
    )
    .await?;
    if !consumed {
        return Err(ApiError::with_code(
            StatusCode::BAD_REQUEST,
            "INVALID_TOKEN",
            "Invalid or expired token",
        ));
    }

    Ok(no_store_json(StatusCode::OK, json!({ "status": true })))
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct OAuthStatePayload {
    expires_at: i64,
    state: String,
    code_verifier: String,
    callback_url: String,
    error_callback_url: String,
    accepted_terms_version: Option<String>,
    share_path: Option<String>,
}

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SocialAdditionalData {
    pub accepted_terms_version: Option<String>,
    pub share_path: Option<String>,
}

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SocialSignInBody {
    pub provider: String,
    #[serde(rename = "callbackURL")]
    pub callback_url: Option<String>,
    #[serde(rename = "errorCallbackURL")]
    pub error_callback_url: Option<String>,
    pub additional_data: Option<SocialAdditionalData>,
}

#[worker::send]
pub async fn sign_in_social(
    State(state): State<AppState>,
    Json(body): Json<SocialSignInBody>,
) -> Result<Response, ApiError> {
    if body.provider != "google" {
        return Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "Unsupported OAuth provider",
        ));
    }
    let (Some(client_id), Some(_client_secret)) = (
        state.env_var("GOOGLE_CLIENT_ID"),
        state.env_var("GOOGLE_CLIENT_SECRET"),
    ) else {
        return Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "Google sign-in is not configured.",
        ));
    };
    let oauth_state = random_hex(16).map_err(ApiError::internal)?;
    let verifier_bytes = random_bytes(32).map_err(ApiError::internal)?;
    let code_verifier = URL_SAFE_NO_PAD.encode(verifier_bytes);
    let challenge_digest = Sha256::digest(code_verifier.as_bytes());
    let code_challenge = URL_SAFE_NO_PAD.encode(challenge_digest);

    let payload = OAuthStatePayload {
        expires_at: state.now_ms() + 600_000,
        state: oauth_state.clone(),
        code_verifier,
        callback_url: safe_relative_path(body.callback_url.as_deref(), "/", &state.auth_url()),
        error_callback_url: safe_relative_path(
            body.error_callback_url.as_deref(),
            "/sign-in",
            &state.auth_url(),
        ),
        accepted_terms_version: body
            .additional_data
            .as_ref()
            .and_then(|d| d.accepted_terms_version.clone()),
        share_path: body
            .additional_data
            .as_ref()
            .and_then(|d| d.share_path.clone()),
    };
    let payload_json = serde_json::to_string(&payload).map_err(ApiError::internal)?;
    let secret = state.auth_secret()?;
    let state_cookie = build_oauth_state_cookie(&payload_json, &secret, state.is_secure_cookies());

    let redirect_uri = format!(
        "{}/api/auth/callback/google",
        state.auth_url().trim_end_matches('/')
    );
    let mut qs = form_urlencoded::Serializer::new(String::new());
    qs.append_pair("client_id", &client_id);
    qs.append_pair("redirect_uri", &redirect_uri);
    qs.append_pair("response_type", "code");
    qs.append_pair("scope", "openid email profile");
    qs.append_pair("state", &oauth_state);
    qs.append_pair("code_challenge", &code_challenge);
    qs.append_pair("code_challenge_method", "S256");
    qs.append_pair("access_type", "offline");
    qs.append_pair("prompt", "select_account");
    let auth_url = format!(
        "https://accounts.google.com/o/oauth2/v2/auth?{}",
        qs.finish()
    );

    let mut resp = no_store_json(StatusCode::OK, json!({ "url": auth_url, "redirect": true }));
    if let Ok(val) = HeaderValue::from_str(&state_cookie) {
        resp.headers_mut().append(header::SET_COOKIE, val);
    }
    Ok(resp)
}

#[derive(Deserialize)]
pub struct GoogleCallbackQuery {
    pub code: Option<String>,
    pub state: Option<String>,
    pub error: Option<String>,
}

#[worker::send]
pub async fn google_callback(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<GoogleCallbackQuery>,
) -> Result<Response, ApiError> {
    let secret = state.auth_secret()?;
    let secure = state.is_secure_cookies();
    let clear_state = clear_oauth_state_cookie(secure);

    let Some(raw_payload) = read_signed_cookie(&headers, OAUTH_STATE_COOKIE, &secret) else {
        return Ok(redirect_response(
            "/sign-in?error=oauth_state_missing",
            &[clear_state],
        ));
    };
    let Ok(mut oauth_data) = serde_json::from_str::<OAuthStatePayload>(&raw_payload) else {
        return Ok(redirect_response(
            "/sign-in?error=oauth_state_invalid",
            &[clear_state],
        ));
    };
    // State issued before a deployment may carry a previously accepted return URL.
    let auth_url = state.auth_url();
    oauth_data.callback_url = safe_relative_path(Some(&oauth_data.callback_url), "/", &auth_url);
    oauth_data.error_callback_url =
        safe_relative_path(Some(&oauth_data.error_callback_url), "/sign-in", &auth_url);

    if oauth_data.expires_at <= state.now_ms()
        || query.state.as_deref() != Some(oauth_data.state.as_str())
    {
        return Ok(redirect_response(
            &callback_error_location(&oauth_data.error_callback_url, "oauth_cancelled"),
            &[clear_state],
        ));
    }
    if let Some(reason) = query.error.as_deref() {
        let error = if reason == "access_denied" {
            "access_denied"
        } else {
            "oauth_cancelled"
        };
        return Ok(redirect_response(
            &callback_error_location(&oauth_data.error_callback_url, error),
            &[clear_state],
        ));
    }
    let Some(code) = query.code.as_deref() else {
        return Ok(redirect_response(
            &callback_error_location(&oauth_data.error_callback_url, "oauth_missing_code"),
            &[clear_state],
        ));
    };
    let (Some(client_id), Some(client_secret)) = (
        state.env_var("GOOGLE_CLIENT_ID"),
        state.env_var("GOOGLE_CLIENT_SECRET"),
    ) else {
        return Err(ApiError::internal("Google OAuth credentials missing"));
    };

    let redirect_uri = format!(
        "{}/api/auth/callback/google",
        state.auth_url().trim_end_matches('/')
    );
    let mut form = form_urlencoded::Serializer::new(String::new());
    form.append_pair("code", code);
    form.append_pair("client_id", &client_id);
    form.append_pair("client_secret", &client_secret);
    form.append_pair("redirect_uri", &redirect_uri);
    form.append_pair("code_verifier", &oauth_data.code_verifier);
    form.append_pair("grant_type", "authorization_code");

    let (token_status, token_text) =
        http_post_form("https://oauth2.googleapis.com/token", &form.finish()).await?;
    let token_json: Value = serde_json::from_str(&token_text).unwrap_or(Value::Null);
    let Some(access_token) = token_json.get("access_token").and_then(Value::as_str) else {
        crate::observability::background_error("google_token_exchange", token_status);
        return Ok(redirect_response(
            &callback_error_location(&oauth_data.error_callback_url, "oauth_token_failed"),
            &[clear_state],
        ));
    };
    let id_token = token_json.get("id_token").and_then(Value::as_str);

    let (info_status, info_json) = http_get_bearer_json(
        "https://openidconnect.googleapis.com/v1/userinfo",
        access_token,
    )
    .await?;
    if !(200..300).contains(&info_status) {
        return Ok(redirect_response(
            &callback_error_location(&oauth_data.error_callback_url, "oauth_userinfo_failed"),
            &[clear_state],
        ));
    }

    let Some(sub) = info_json.get("sub").and_then(Value::as_str) else {
        return Ok(redirect_response(
            &callback_error_location(&oauth_data.error_callback_url, "oauth_missing_sub"),
            &[clear_state],
        ));
    };
    let email = info_json
        .get("email")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    let email_verified = info_json
        .get("email_verified")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    if email.is_empty() || !email_verified {
        return Ok(redirect_response(
            &callback_error_location(&oauth_data.error_callback_url, "oauth_email_unverified"),
            &[clear_state],
        ));
    }
    let google_name = info_json
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or("Climber");
    let picture = info_json.get("picture").and_then(Value::as_str);
    let now = state.now_ms();

    let mut retried = false;
    let user_id = loop {
        if let Some(existing_user_id) =
            find_oauth_account_user_id(state.db(), "google", sub).await?
        {
            break existing_user_id;
        }
        if let Some(existing_user) = find_user_by_email(state.db(), &email).await? {
            let acct_id = random_hex(16).map_err(ApiError::internal)?;
            let linked = link_oauth_account(
                state.db(),
                &betabook_db::auth::LinkOAuthAccount {
                    oauth_record_id: &acct_id,
                    provider_id: "google",
                    provider_account_id: sub,
                    user_id: &existing_user.id,
                    verified_email: &email,
                    access_token: Some(access_token),
                    id_token,
                    now_ms: now,
                },
            )
            .await?;
            if !linked {
                return Ok(redirect_response(
                    &callback_error_location(&oauth_data.error_callback_url, "account_not_linked"),
                    &[clear_state],
                ));
            }
            break existing_user.id;
        }
        if oauth_data.accepted_terms_version.as_deref() != Some(TERMS_VERSION) {
            return Ok(redirect_response(
                &callback_error_location(
                    &oauth_data.error_callback_url,
                    "terms_acceptance_required",
                ),
                &[clear_state],
            ));
        }
        let new_user_id = random_hex(16).map_err(ApiError::internal)?;
        let acct_id = random_hex(16).map_err(ApiError::internal)?;
        let display_name = unique_display_name(state.db(), google_name).await?;
        let referred_by = resolve_referred_by(&state, oauth_data.share_path.as_deref()).await?;
        if let Err(error) = create_oauth_user_and_account(
            state.db(),
            &CreateOAuthUser {
                user_id: &new_user_id,
                oauth_record_id: &acct_id,
                provider_id: "google",
                provider_account_id: sub,
                name: &display_name,
                email: &email,
                image: picture,
                access_token: Some(access_token),
                id_token,
                terms_version: TERMS_VERSION,
                referred_by: referred_by.as_deref(),
                now_ms: now,
            },
        )
        .await
        {
            if IdentityConflict::from_error(&error).is_none() {
                return Err(error.into());
            }
            if retried {
                return Ok(redirect_response(
                    &callback_error_location(
                        &oauth_data.error_callback_url,
                        "account_creation_failed",
                    ),
                    &[clear_state],
                ));
            }
            // Resolve the winning provider binding or verified email before retrying creation.
            retried = true;
            continue;
        }
        welcome_new_account_once(&state, &new_user_id, &email, &display_name).await;
        break new_user_id;
    };

    let session_id = random_hex(16).map_err(ApiError::internal)?;
    let session_token = random_hex(24).map_err(ApiError::internal)?;
    let ip_address = headers
        .get("cf-connecting-ip")
        .and_then(|v| v.to_str().ok())
        .map(ToString::to_string);
    let user_agent = headers
        .get(header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .map(ToString::to_string);
    create_session(
        state.db(),
        &SessionRecord {
            id: session_id,
            expires_at: now + SESSION_EXPIRES_MS,
            token: session_token.clone(),
            created_at: now,
            updated_at: now,
            ip_address,
            user_agent,
            user_id,
        },
    )
    .await?;

    let session_cookie = build_session_cookie_header(&session_token, &secret, secure);
    Ok(redirect_response(
        &oauth_data.callback_url,
        &[clear_state, session_cookie],
    ))
}

#[worker::send]
pub async fn delete_user(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let Some(auth_session) = resolve_optional_session(&state, &headers).await? else {
        return Err(ApiError::unauthorized());
    };
    // Match the existing account deletion policy: the confirmation requires
    // a session created within the past day, independent of sliding expiry.
    if state
        .now_ms()
        .saturating_sub(auth_session.session.created_at)
        >= 86_400_000
    {
        return Err(ApiError::with_code(
            StatusCode::BAD_REQUEST,
            "SESSION_EXPIRED",
            "Sign in again to delete your account.",
        )
        .no_store());
    }
    let user_id = &auth_session.user.id;
    if let Ok(bucket) = state.env().bucket("PROFILE_PHOTOS") {
        let prefix = format!("{user_id}/");
        let mut cursor: Option<String> = None;
        loop {
            let mut list = bucket.list().prefix(&prefix);
            if let Some(c) = cursor.take() {
                list = list.cursor(c);
            }
            let page = list.execute().await?;
            let keys: Vec<String> = page.objects().into_iter().map(|obj| obj.key()).collect();
            if !keys.is_empty() {
                bucket.delete_multiple(keys).await?;
            }
            if !page.truncated() {
                break;
            }
            cursor = page.cursor();
        }
    }
    crate::routes::journal_photos::delete_account_photos(&state, user_id).await?;
    delete_account_and_cleanup(state.db(), user_id).await?;
    let mut resp = no_store_json(StatusCode::OK, json!({ "success": true }));
    clear_session_cookies(resp.headers_mut());
    Ok(resp)
}

#[worker::send]
pub async fn terms_status(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let session = resolve_optional_session(&state, &headers).await?;
    let acceptance = match &session {
        Some(s) => get_terms_acceptance(state.db(), &s.user.id).await?,
        None => None,
    };
    let required = session.is_some()
        && !acceptance.as_ref().is_some_and(|a| {
            has_accepted_current_terms(a.terms_version.as_deref(), a.terms_accepted_at)
        });
    Ok(no_store_json(
        StatusCode::OK,
        json!({
            "userId": session.as_ref().map(|s| s.user.id.as_str()),
            "required": required,
            "version": TERMS_VERSION,
            "versionLabel": TERMS_UPDATED_LABEL,
            "previousVersion": acceptance.and_then(|a| a.terms_version),
        }),
    ))
}

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Deserialize)]
pub struct AcceptTermsBody {
    pub version: Option<String>,
    pub agreed: Option<bool>,
}

#[worker::send]
pub async fn accept_terms(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<AcceptTermsBody>,
) -> Result<Response, ApiError> {
    let Some(session) = resolve_optional_session(&state, &headers).await? else {
        return Err(ApiError::unauthorized());
    };
    if body.agreed != Some(true) {
        return Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "Select the agreement checkbox to continue.",
        ));
    }
    if body.version.as_deref() != Some(TERMS_VERSION) {
        return Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "The terms have changed. Reload this page to review the current version.",
        ));
    }
    let acceptance = record_terms_acceptance(state.db(), &session.user.id, state.now_ms()).await?;
    if !acceptance.is_some_and(|a| {
        has_accepted_current_terms(a.terms_version.as_deref(), a.terms_accepted_at)
    }) {
        return Err(ApiError::unauthorized());
    }
    Ok(no_store_json(StatusCode::OK, json!({ "ok": true })))
}

#[cfg(test)]
mod tests {
    use super::callback_error_location;

    #[test]
    fn callback_paths_resolve_to_stable_same_origin_locations() -> Result<(), url::ParseError> {
        let base = "https://betabook.example";
        let fallback = "/sign-in";
        for (input, expected) in [
            ("/", "/"),
            (
                "/journal?tag=one&tag=two#entry",
                "/journal?tag=one&tag=two#entry",
            ),
            (
                "https://betabook.example:443/account/../search?q=a%2Fb#results",
                "/search?q=a%2Fb#results",
            ),
            ("/account/../journal", "/journal"),
            ("/old/..//journal", fallback),
            ("https://betabook.example//journal", fallback),
            ("https://elsewhere.example/account", fallback),
            ("//journal", fallback),
            ("bare-path", fallback),
        ] {
            let location = super::safe_relative_path(Some(input), fallback, base);
            assert_eq!(location, expected);
            assert!(location.starts_with('/') && !location.starts_with("//"));
            let origin = url::Url::parse(base)?;
            assert_eq!(origin.join(&location)?.origin(), origin.origin());
        }
        Ok(())
    }

    #[test]
    fn oauth_error_preserves_the_return_route_and_fragment() {
        assert_eq!(
            callback_error_location("/sign-in", "oauth_cancelled"),
            "/sign-in?error=oauth_cancelled"
        );
        assert_eq!(
            callback_error_location(
                "/sign-in?next=%2Fsearch%3Fname%3Done%2Btwo&error=old&tag=a&tag=b#form",
                "oauth_cancelled"
            ),
            "/sign-in?next=%2Fsearch%3Fname%3Done%2Btwo&tag=a&tag=b&error=oauth_cancelled#form"
        );
    }
}

#[cfg(test)]
mod credential_input_tests {
    use super::{valid_signup_email, validate_password_len};

    #[test]
    fn signup_checks_mailbox_and_domain_syntax() {
        for email in ["ava+club@example.org", "o'brien.jr@team.example.co.uk"] {
            assert!(valid_signup_email(email));
        }
        for email in [
            "a@",
            "@example.org",
            "a@local",
            "a@@example.org",
            "a..b@example.org",
            "a @example.org",
            "a@-bad.example",
            "a@bad-.example",
        ] {
            assert!(!valid_signup_email(email));
        }
        assert!(!valid_signup_email(&format!(
            "{}@example.org",
            "a".repeat(65)
        )));
    }

    #[test]
    fn sign_in_password_bounds_use_utf16_units() {
        assert!(validate_password_len("1234567").is_err());
        assert!(validate_password_len("12345678").is_ok());
        assert!(validate_password_len(&"🙂".repeat(64)).is_ok());
        assert!(validate_password_len(&format!("{}a", "🙂".repeat(64))).is_err());
    }
}
