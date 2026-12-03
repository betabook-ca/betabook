//! Year in review: the owner's recap, its share link and the banner status.
//! The Worker returns rows; the SPA builds the recap from them.

use super::{
    actions::{action_err, action_ok, action_value, allow_rate_limit, map_mutation_result},
    goal_refresh,
};
use crate::auth::session::{require_member_session, resolve_optional_session};
use crate::state::{ApiError, AppState, no_store_json, now_iso_from_ms};
use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::Response,
};
use betabook_db::year_review::{self, ShareAccess, YearReader};
use betabook_domain::{
    profile_share::{parse_share_token, share_expiry_modifier},
    seo::PageMetadata,
    site::{SITE_DESCRIPTION, SITE_NAME},
    year_review::{OG_IMAGE, banner_feature_id, promoted_year, recap_year},
};
use serde_json::{Value, json};

fn not_found() -> ApiError {
    ApiError::new(StatusCode::NOT_FOUND, "Year in review not found").no_store()
}

/// Today's civil date where the request comes from, and the year the recap
/// page shows on it.
fn today(state: &AppState) -> Result<(String, i32), ApiError> {
    let zone = state.cf_timezone.as_deref().unwrap_or("UTC");
    let today = goal_refresh::today(zone, state.now_ms())?;
    let year = recap_year(&today).ok_or_else(not_found)?;
    Ok((today, year))
}

/// When links to `year` stop: midnight starting March 1 after it, on the
/// request's clock, as a UTC instant. It is the moment the owner's recap moves
/// on, so a link made late on Feb 28 isn't already past its cap.
fn rollover_instant(state: &AppState, year: i32) -> Result<String, ApiError> {
    let zone = state.cf_timezone.as_deref().unwrap_or("UTC");
    let offset = goal_refresh::utc_offset_ms(zone, state.now_ms())?;
    let date = time::Date::from_calendar_date(year + 1, time::Month::March, 1)
        .map_err(ApiError::internal)?;
    let midnight = date.midnight().assume_utc().unix_timestamp() * 1000 - offset;
    Ok(now_iso_from_ms(midnight))
}

fn owner_path(owner: &str, year: i32) -> String {
    let owner = url::form_urlencoded::byte_serialize(owner.as_bytes()).collect::<String>();
    format!("/users/{owner}/year/{year}")
}

/// The owner's recap. It shows one year, the recap year; a link at
/// `/year/{token}` is how anyone else sees it.
#[worker::send]
pub async fn page(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(owner): Path<String>,
) -> Result<Response, ApiError> {
    let session = require_member_session(&state, &headers).await?;
    if session.user.id != owner {
        return Err(not_found());
    }
    let (today, year) = today(&state)?;
    let db = state.db();
    let data = year_review::data(db, &owner, &YearReader::Owner, year, &today).await?;
    let share = year_review::owner_share(db, &owner, year).await?;
    Ok(no_store_json(
        StatusCode::OK,
        json!({"year":year,"today":today,"ownerName":session.user.name,"share":share,"data":data}),
    ))
}

/// A link: the recap as its owner sees it, without the owner's actions.
#[worker::send]
pub async fn shared(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(raw): Path<String>,
) -> Result<Response, ApiError> {
    let token = parse_share_token(&raw).ok_or_else(not_found)?;
    let (today, recap_year) = today(&state)?;
    let access = year_review::shared(state.db(), token, recap_year).await?;
    let owner = match &access {
        ShareAccess::Hidden => return Err(not_found()),
        ShareAccess::Expired { owner, .. } | ShareAccess::Visible { owner, .. } => owner,
    };
    if optional_member(&state, &headers)
        .await?
        .is_some_and(|s| s.user.id == *owner)
    {
        return Ok(no_store_json(
            StatusCode::OK,
            json!({"redirectTo":owner_path(owner, recap_year)}),
        ));
    }
    let ShareAccess::Visible {
        owner,
        name,
        image,
        year,
    } = access
    else {
        return Ok(no_store_json(StatusCode::OK, json!({"expired":true})));
    };
    let reader = YearReader::Link { token, recap_year };
    let data = year_review::data(state.db(), &owner, &reader, year, &today).await?;
    Ok(no_store_json(
        StatusCode::OK,
        json!({"owner":{"id":owner,"name":name,"image":image},"year":year,"today":today,"data":data}),
    ))
}

/// Whether the signed-in climber's recap is promoted today, for the banner
/// and the journal card: Dec 1 – Jan 14 in the request's timezone, or every
/// day with `YEAR_REVIEW_ALWAYS_OPEN=true` for local testing.
#[worker::send]
pub async fn status(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let session = require_member_session(&state, &headers).await?;
    let (today, _) = today(&state)?;
    let always_open = state.env_var("YEAR_REVIEW_ALWAYS_OPEN").as_deref() == Some("true");
    let Some(year) = promoted_year(&today, always_open) else {
        return Ok(no_store_json(
            StatusCode::OK,
            json!({"userId":session.user.id,"year":null}),
        ));
    };
    let feature_id = banner_feature_id(year);
    let found = year_review::status(state.db(), &session.user.id, year, &feature_id).await?;
    Ok(no_store_json(
        StatusCode::OK,
        json!({
            "userId": session.user.id, "year": year, "featureId": feature_id,
            "active": found.days_out > 0 || found.sends > 0,
            "daysOut": found.days_out, "sends": found.sends, "dismissed": found.dismissed
        }),
    ))
}

pub(super) async fn action(
    name: &str,
    args: &[Value],
    state: &AppState,
    session: &betabook_db::auth::AuthSession,
) -> Result<Response, ApiError> {
    let owner = &session.user.id;
    let Some(year) = args
        .first()
        .and_then(Value::as_i64)
        .and_then(|y| i32::try_from(y).ok())
    else {
        return Ok(action_err("Choose a year to share"));
    };
    if name == "unshareYearReview" {
        // Revoking only reduces exposure: any stored year, no rate limit.
        year_review::unshare(state.db(), owner, year).await?;
        return Ok(action_ok());
    }
    // A new link always points at the year the owner's page shows, whose
    // Share dialog can renew or revoke it.
    let (_, shown) = today(state)?;
    if year != shown {
        return Ok(action_err("Choose a year to share"));
    }
    let modifier = match share_expiry_modifier(args.get(1).and_then(Value::as_str).unwrap_or("")) {
        Ok(m) => m,
        Err(e) => return Ok(action_err(e)),
    };
    if !allow_rate_limit(state, "JOURNAL_RATE_LIMITER", owner).await {
        return Ok(action_err("Too many changes — try again in a minute"));
    }
    let rollover = rollover_instant(state, year)?;
    map_mutation_result(
        year_review::share(state.db(), owner, year, modifier, &rollover).await,
        action_value,
    )
}

/// The owner's recap pages. Signed-out readers get generic member metadata.
#[worker::send]
pub async fn owner_html(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(params): Path<std::collections::HashMap<String, String>>,
) -> Result<Response, ApiError> {
    let owner = params.get("id").ok_or_else(not_found)?;
    let (status, title) = match optional_member(&state, &headers).await? {
        Some(session) if session.user.id == *owner => {
            let (_, year) = today(&state)?;
            (StatusCode::OK, format!("Your {year} in climbing"))
        }
        Some(_) => (StatusCode::NOT_FOUND, "Year in review not found".to_owned()),
        None => (StatusCode::OK, "Member content".to_owned()),
    };
    super::seo::member_shell(
        &state,
        status,
        &PageMetadata::noindex(title, SITE_DESCRIPTION),
        "routes/year-review-route.tsx",
    )
    .await
}

/// A shared recap. A dead link previews as nothing; the owner is sent to
/// their own page.
#[worker::send]
pub async fn shared_html(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(raw): Path<String>,
) -> Result<Response, ApiError> {
    let (_, recap_year) = today(&state)?;
    let access = match parse_share_token(&raw) {
        Some(token) => year_review::shared(state.db(), token, recap_year).await?,
        None => ShareAccess::Hidden,
    };
    let mut status = StatusCode::OK;
    let mut meta = PageMetadata::noindex("Shared year in review", SITE_DESCRIPTION);
    match &access {
        ShareAccess::Hidden => status = StatusCode::NOT_FOUND,
        ShareAccess::Expired { owner, .. } | ShareAccess::Visible { owner, .. } => {
            if optional_member(&state, &headers)
                .await?
                .is_some_and(|s| s.user.id == *owner)
            {
                return Response::builder()
                    .status(StatusCode::TEMPORARY_REDIRECT)
                    .header(http::header::LOCATION, owner_path(owner, recap_year))
                    .header(http::header::CACHE_CONTROL, "private, no-store")
                    .body(axum::body::Body::empty())
                    .map_err(ApiError::internal);
            }
        }
    }
    if let ShareAccess::Visible { name, year, .. } = access {
        meta = PageMetadata::noindex(
            format!("{name}'s {year} climbing year in review"),
            format!(
                "See {name}'s {year} in climbing on {SITE_NAME}: sends, days out, trips and more."
            ),
        );
        meta.og_type = "article";
        meta.image = Some(OG_IMAGE);
    }
    super::seo::member_shell(&state, status, &meta, "routes/year-review-route.tsx").await
}

async fn optional_member(
    state: &AppState,
    headers: &HeaderMap,
) -> Result<Option<betabook_db::auth::AuthSession>, ApiError> {
    Ok(resolve_optional_session(state, headers).await?.filter(|s| {
        betabook_domain::terms::has_accepted_current_terms(
            s.user.terms_version.as_deref(),
            s.user.terms_accepted_at,
        )
    }))
}
