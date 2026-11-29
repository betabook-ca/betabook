//! Friend send alerts: the Feed badge fan-out and web push after a new send,
//! and the unread count on the badge.
use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    response::Response,
};
use betabook_db::send_alerts;
use serde_json::json;

use super::member_pages::no_store_json;
use crate::auth::session::require_member_session;
use crate::state::{ApiError, AppState};

/// Alert the climber's friends after the response. A failure leaves the send
/// committed; the next same-day send retries the fan-out.
pub(super) fn schedule(state: &AppState, actor: &str, climb_id: i64, day: &str, logged: &str) {
    if !send_alerts::alerts_for_day(day, &super::actions::today_utc(state)) {
        return;
    }
    let logged = logged.to_owned();
    let background = state.clone();
    let actor = actor.to_owned();
    let day = day.to_owned();
    state.ctx().wait_until(async move {
        if let Err(error) =
            send_alerts::fan_out(background.db(), &actor, &day, background.now_ms()).await
        {
            crate::observability::background_error("send_alerts", error);
        }
        if let Err(error) =
            send_alerts::record_alert_send(background.db(), &actor, climb_id, &day, &logged).await
        {
            crate::observability::background_error("send_alerts", error);
            return;
        }
        if let Err(error) = push(&background, &actor, &day, &logged).await {
            crate::observability::background_error("send_alerts", error);
        }
    });
}

async fn push(state: &AppState, actor: &str, day: &str, logged: &str) -> Result<(), ApiError> {
    let Some(vapid) = super::push::vapid(state) else {
        return Ok(());
    };
    let targets = send_alerts::send_push_targets(state.db(), actor, day).await?;
    if targets.is_empty() {
        return Ok(());
    }
    let Some(summary) = send_alerts::push_summary(state.db(), actor, logged).await? else {
        return Ok(());
    };
    let names = &summary.climbs;
    let (title, body) = match names.as_slice() {
        [] => return Ok(()),
        [one] => (
            format!("{} sent {one}", summary.name),
            "Tap to view the send.".to_owned(),
        ),
        [one, two, ..] => {
            let body = match summary.sends {
                2 => format!("{one} and {two}"),
                3 => format!("{one}, {two}, and {}", names[2]),
                n => format!("{one}, {two}, and {} more", n - 2),
            };
            (
                format!("{} logged {} sends", summary.name, summary.sends),
                body,
            )
        }
    };
    let query = url::form_urlencoded::Serializer::new(String::new())
        .append_pair("date", &summary.latest_date)
        .append_pair("send", &summary.latest_send_id.to_string())
        .finish();
    let payload = json!({
        "title": title, "body": body, "silent": summary.sends > 1,
        "url": format!("/feed?{query}"),
        "tag": format!("send-alert:{actor}:{logged}"),
    })
    .to_string();
    super::push::notify(state, &vapid, &targets, &payload).await;
    Ok(())
}

#[worker::send]
pub async fn notifications(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let session = require_member_session(&state, &headers).await?;
    let count = send_alerts::unread_count(state.db(), &session.user.id).await?;
    Ok(no_store_json(
        StatusCode::OK,
        json!({ "userId": session.user.id, "count": count }),
    ))
}
