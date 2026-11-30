use super::actions::{
    action_err, action_ok, action_value, allow_rate_limit, map_mutation_result, parse_pos_i64_arg,
};
use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::Response,
};
use betabook_db::auth::AuthSession;
use betabook_db::projects::{self, SharedAccess};
use betabook_domain::profile_share::parse_share_token;
use serde::Deserialize;
use serde_json::Value;
use serde_json::json;

use super::member_pages::no_store_json;
use crate::auth::session::require_member_session;
use crate::state::{ApiError, AppState};

#[derive(Deserialize)]
pub struct BoardQuery {
    #[serde(default)]
    sent: bool,
}

#[worker::send]
pub async fn board(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(owner): Path<String>,
    Query(query): Query<BoardQuery>,
) -> Result<Response, ApiError> {
    let session = require_member_session(&state, &headers).await?;
    if session.user.id != owner {
        return Err(ApiError::new(StatusCode::NOT_FOUND, "Climber not found").no_store());
    }
    let data = projects::project_board(state.db(), &session.user.id, query.sent).await?;
    Ok(no_store_json(StatusCode::OK, json!(data)))
}

pub(super) async fn resolve_link(state: &AppState, token: &str) -> Result<SharedAccess, ApiError> {
    let Some(token) = parse_share_token(token) else {
        return Ok(SharedAccess::Hidden);
    };
    Ok(projects::shared_project(state.db(), token).await?)
}

#[worker::send]
pub async fn shared(
    State(state): State<AppState>,
    Path(token): Path<String>,
) -> Result<Response, ApiError> {
    let access = resolve_link(&state, &token).await?;
    if matches!(access, SharedAccess::Hidden) {
        return Err(ApiError::new(StatusCode::NOT_FOUND, "Project not found").no_store());
    }
    Ok(no_store_json(StatusCode::OK, json!(access)))
}

pub(super) async fn action(
    state: &AppState,
    session: &AuthSession,
    args: &[Value],
    name: &str,
) -> Result<Response, ApiError> {
    use betabook_db::projects::{pin_project, share_project, unpin_project, unshare_project};
    use betabook_domain::profile_share::share_expiry_modifier;

    let user = &session.user.id;
    let climb = match parse_pos_i64_arg(args.first(), "Climb not found") {
        Ok(climb) => climb,
        Err(message) => return Ok(action_err(message)),
    };
    let expiry = if name == "shareProject" {
        match share_expiry_modifier(args.get(1).and_then(Value::as_str).unwrap_or("")) {
            Ok(expiry) => expiry,
            Err(message) => return Ok(action_err(message)),
        }
    } else {
        None
    };
    if !allow_rate_limit(state, "JOURNAL_RATE_LIMITER", user).await {
        return Ok(action_err("Too many changes — try again in a minute"));
    }
    match name {
        "pinProject" => {
            map_mutation_result(pin_project(state.db(), user, climb).await, |()| action_ok())
        }
        "shareProject" => map_mutation_result(
            share_project(state.db(), user, climb, expiry).await,
            action_value,
        ),
        "unpinProject" => {
            unpin_project(state.db(), user, climb).await?;
            Ok(action_ok())
        }
        _ => {
            unshare_project(state.db(), user, climb).await?;
            Ok(action_ok())
        }
    }
}
