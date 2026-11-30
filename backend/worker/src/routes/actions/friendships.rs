use super::{action_err, action_value, allow_rate_limit};
use super::{get_user_by_id, insert_friend_request};
use crate::auth::email::send_friend_request_email;
use crate::state::{ApiError, AppState};
use axum::response::Response;
use betabook_db::auth::AuthSession;
use betabook_db::social::{
    FriendshipEndOp, accept_friend_request, end_friendship_relationship,
    friend_request_email_address, get_friendship_status, get_user_profile,
};
use serde_json::Value;

fn parse_target_user_id(arg: Option<&Value>, viewer_id: &str) -> Result<String, String> {
    let Some(target) = arg.and_then(Value::as_str) else {
        return Err("Invalid climber".to_string());
    };
    if target.trim().is_empty() || target.len() > 128 {
        return Err("Invalid climber".to_string());
    }
    if target == viewer_id {
        return Err("You can't add yourself as a friend".to_string());
    }
    Ok(target.to_string())
}

pub(super) async fn request(
    state: &AppState,
    session: &AuthSession,
    args: &[Value],
) -> Result<Response, ApiError> {
    let target_id = match parse_target_user_id(args.first(), &session.user.id) {
        Ok(id) => id,
        Err(msg) => return Ok(action_err(msg)),
    };
    if !allow_rate_limit(state, "FRIENDSHIP_RATE_LIMITER", &session.user.id).await {
        return Ok(action_err(
            "Too many friend requests — try again in a minute",
        ));
    }
    let inserted = insert_friend_request(state.db(), &session.user.id, &target_id).await?;
    let status = if inserted {
        if let Ok(Some(requester)) = get_user_by_id(state.db(), &session.user.id).await {
            crate::routes::push::friend_request(state, &requester.id, &requester.name, &target_id);
            if let Ok(Some(to)) = friend_request_email_address(state.db(), &target_id).await
                && let Err(err) = send_friend_request_email(state, &to, &requester.name).await
            {
                crate::observability::background_error("friend_request_email", err);
            }
        }
        "outgoing".to_string()
    } else {
        let target = get_user_profile(state.db(), &target_id).await?;
        if target.is_none_or(|t| t.is_private) {
            return Ok(action_err("Climber not found"));
        }
        let current = get_friendship_status(state.db(), &session.user.id, &target_id).await?;
        if current == "none" {
            return Ok(action_err("Climber not found"));
        }
        current
    };
    Ok(action_value(status))
}

pub(super) async fn accept(
    state: &AppState,
    session: &AuthSession,
    args: &[Value],
) -> Result<Response, ApiError> {
    let target_id = match parse_target_user_id(args.first(), &session.user.id) {
        Ok(id) => id,
        Err(msg) => return Ok(action_err(msg)),
    };
    if !accept_friend_request(state.db(), &session.user.id, &target_id).await? {
        return Ok(action_err("This friend request is no longer available"));
    }
    Ok(action_value("friends"))
}

pub(super) async fn end(
    state: &AppState,
    session: &AuthSession,
    args: &[Value],
    name: &str,
) -> Result<Response, ApiError> {
    let target_id = match parse_target_user_id(args.first(), &session.user.id) {
        Ok(id) => id,
        Err(msg) => return Ok(action_err(msg)),
    };
    let op = match name {
        "cancelFriendRequest" => FriendshipEndOp::Cancel,
        "declineFriendRequest" => FriendshipEndOp::Decline,
        _ => FriendshipEndOp::Remove,
    };
    if !end_friendship_relationship(state.db(), &session.user.id, &target_id, op).await? {
        return Ok(action_err(
            "Couldn't save that change. Refresh and try again.",
        ));
    }
    Ok(action_value("none"))
}
