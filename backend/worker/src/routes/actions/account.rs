use super::{PUSH_UNSUPPORTED_MESSAGE, action_err, action_ok, action_value};
use crate::state::{ApiError, AppState};
use axum::response::Response;
use betabook_db::auth::AuthSession;
use betabook_db::send_alerts;
use betabook_db::social::{
    EmailChoices, VisibilityColumn, dismiss_feature_announcement, replace_user_image,
    reset_profile_share_link, update_user_grade_preferences, update_user_private,
    update_user_visibility, upsert_product_tour_status,
};
use betabook_domain::profile_photo::profile_photo_key_owned_by;
use betabook_domain::sends::{
    parse_boulder_scale, parse_rope_scale, parse_send_comment_audience, parse_sharing_audience,
};
use serde_json::{Value, json};

pub(super) async fn dismiss_announcement(
    state: &AppState,
    session: &AuthSession,
    args: &[Value],
) -> Result<Response, ApiError> {
    let Some(feature_id) = args.first().and_then(Value::as_str) else {
        return Ok(action_err("Invalid feature announcement."));
    };
    // Each year's recap banner is dismissed once, like an announcement.
    if feature_id != "analytics-customize"
        && !betabook_domain::year_review::is_banner_feature_id(feature_id)
    {
        return Ok(action_err("Invalid feature announcement."));
    }
    dismiss_feature_announcement(state.db(), &session.user.id, feature_id).await?;
    Ok(action_ok())
}

pub(super) async fn save_product_tour_status(
    state: &AppState,
    session: &AuthSession,
    args: &[Value],
) -> Result<Response, ApiError> {
    let id = args.first().and_then(Value::as_str).unwrap_or("");
    let version = args.get(1).and_then(Value::as_i64).unwrap_or(0);
    let status = args.get(2).and_then(Value::as_str).unwrap_or("");
    if id != "journal" || version != 7 {
        return Ok(action_err(
            "This tour has changed. Reload the page and try again.",
        ));
    }
    if status != "dismissed" && status != "completed" {
        return Ok(action_err("Invalid product tour status"));
    }
    upsert_product_tour_status(state.db(), &session.user.id, id, version, status).await?;
    Ok(action_ok())
}

pub(super) async fn set_user_private(
    state: &AppState,
    session: &AuthSession,
    args: &[Value],
) -> Result<Response, ApiError> {
    let Some(is_private) = args.first().and_then(Value::as_bool) else {
        return Ok(action_err("Choose a valid private profile setting."));
    };
    update_user_private(state.db(), &session.user.id, is_private, state.now_ms()).await?;
    Ok(action_ok())
}

pub(super) async fn set_visibility(
    state: &AppState,
    session: &AuthSession,
    args: &[Value],
    name: &str,
) -> Result<Response, ApiError> {
    let raw = args.first().and_then(Value::as_str).unwrap_or("");
    let parsed = if name == "setSendCommentVisibility" {
        parse_send_comment_audience(raw)
    } else {
        parse_sharing_audience(raw)
    };
    let value = match parsed {
        Ok(v) => v,
        Err(msg) => return Ok(action_err(msg)),
    };
    let col = match name {
        "setJournalVisibility" => VisibilityColumn::Journal,
        "setSendCommentVisibility" => VisibilityColumn::SendComment,
        "setTripVisibility" => VisibilityColumn::Trip,
        _ => VisibilityColumn::ClimbList,
    };
    update_user_visibility(state.db(), &session.user.id, col, value, state.now_ms()).await?;
    Ok(action_ok())
}

pub(super) async fn set_grade_preferences(
    state: &AppState,
    session: &AuthSession,
    args: &[Value],
) -> Result<Response, ApiError> {
    let obj = args.first().and_then(Value::as_object);
    let raw_b = obj
        .and_then(|o| o.get("boulder"))
        .and_then(Value::as_str)
        .unwrap_or("");
    let raw_r = obj
        .and_then(|o| o.get("rope"))
        .and_then(Value::as_str)
        .unwrap_or("");
    let boulder = match parse_boulder_scale(raw_b) {
        Ok(v) => v,
        Err(msg) => return Ok(action_err(msg)),
    };
    let rope = match parse_rope_scale(raw_r) {
        Ok(v) => v,
        Err(msg) => return Ok(action_err(msg)),
    };
    update_user_grade_preferences(
        state.db(),
        &session.user.id,
        boulder.as_str(),
        rope.as_str(),
        state.now_ms(),
    )
    .await?;
    Ok(action_ok())
}

pub(super) async fn set_notification_preferences(
    state: &AppState,
    session: &AuthSession,
    args: &[Value],
) -> Result<Response, ApiError> {
    let obj = args.first().and_then(Value::as_object);
    let flag = |name: &str| obj.and_then(|o| o.get(name)).and_then(Value::as_bool);
    let has_any = |names: &[&str]| obj.is_some_and(|o| names.iter().any(|n| o.contains_key(*n)));
    let emails = EmailChoices {
        friend_requests: flag("friendRequestEmails"),
        companion_tags: flag("companionTagEmails"),
        change_requests: flag("changeRequestEmails"),
    };
    if let Some(endpoint) = obj.and_then(|o| o.get("endpoint")).and_then(Value::as_str) {
        if has_any(&[
            "friendRequestEmails",
            "companionTagEmails",
            "changeRequestEmails",
        ]) {
            return Ok(action_err("Reload the page and try again."));
        }
        let (Some(requests), Some(sends)) = (flag("friendRequestPush"), flag("friendSendPush"))
        else {
            return Ok(action_err("Reload the page and try again."));
        };
        if !send_alerts::update_push_choices(
            state.db(),
            &session.user.id,
            endpoint,
            requests,
            sends,
        )
        .await?
        {
            return Ok(action_err(
                "Turn on push notifications on this device first.",
            ));
        }
    } else if emails != EmailChoices::default() {
        if has_any(&["endpoint", "friendRequestPush", "friendSendPush"]) {
            return Ok(action_err("Reload the page and try again."));
        }
        betabook_db::social::update_notification_emails(
            state.db(),
            &session.user.id,
            emails,
            state.now_ms(),
        )
        .await?;
    } else {
        return Ok(action_err("Reload the page and try again."));
    }
    Ok(action_ok())
}

pub(super) async fn save_push_subscription(
    state: &AppState,
    session: &AuthSession,
    args: &[Value],
) -> Result<Response, ApiError> {
    if !super::allow_rate_limit(state, "PUSH_SUBSCRIPTION_RATE_LIMITER", &session.user.id).await {
        return Ok(action_err("Too many push updates. Try again in a minute."));
    }
    let obj = args.first().and_then(Value::as_object);
    let field = |name: &str| {
        obj.and_then(|o| o.get(name))
            .and_then(Value::as_str)
            .map(str::to_owned)
    };
    let (Some(endpoint), Some(p256dh), Some(auth)) =
        (field("endpoint"), field("p256dh"), field("auth"))
    else {
        return Ok(action_err(PUSH_UNSUPPORTED_MESSAGE));
    };
    if betabook_domain::web_push::push_service_audience(&endpoint).is_none()
        || betabook_domain::web_push::Subscription::parse(&p256dh, &auth).is_err()
    {
        return Ok(action_err(PUSH_UNSUPPORTED_MESSAGE));
    }
    let target = send_alerts::PushTarget {
        endpoint,
        p256dh,
        auth,
    };
    let choices = match obj.and_then(|o| o.get("choices")) {
        None => None,
        Some(value) => match (
            value["friendRequestPush"].as_bool(),
            value["friendSendPush"].as_bool(),
        ) {
            (Some(requests), Some(sends)) => Some((requests, sends)),
            _ => return Ok(action_err("Reload the page and try again.")),
        },
    };
    let (requests, sends) =
        send_alerts::save_push_subscription(state.db(), &session.user.id, &target, choices).await?;
    Ok(action_value(
        json!({"friendRequestPush": requests, "friendSendPush": sends}),
    ))
}

pub(super) async fn delete_push_subscription(
    state: &AppState,
    session: &AuthSession,
    args: &[Value],
) -> Result<Response, ApiError> {
    let Some(endpoint) = args.first().and_then(Value::as_str) else {
        return Ok(action_err("Reload the page and try again."));
    };
    send_alerts::delete_push_subscription(state.db(), &session.user.id, endpoint).await?;
    Ok(action_ok())
}

pub(super) async fn mark_notifications_read(
    state: &AppState,
    session: &AuthSession,
) -> Result<Response, ApiError> {
    send_alerts::mark_read(state.db(), &session.user.id, state.now_ms()).await?;
    Ok(action_ok())
}

pub(super) async fn reset_share_link(
    state: &AppState,
    session: &AuthSession,
) -> Result<Response, ApiError> {
    reset_profile_share_link(state.db(), &session.user.id).await?;
    Ok(action_ok())
}

pub(super) async fn remove_profile_photo(
    state: &AppState,
    session: &AuthSession,
) -> Result<Response, ApiError> {
    let previous = replace_user_image(state.db(), &session.user.id, None, state.now_ms()).await?;
    if let Some(key) = profile_photo_key_owned_by(previous.as_deref(), &session.user.id)
        && let Ok(bucket) = state.env().bucket("PROFILE_PHOTOS")
    {
        crate::observability::report_failure("profile_photo_delete", bucket.delete(key).await);
    }
    Ok(action_ok())
}
