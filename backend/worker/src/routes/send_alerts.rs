//! Friend send alerts: background fan-out and web push after a new send, and
//! the unread count on the Feed badge.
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
pub(super) fn schedule(state: &AppState, actor: &str, day: &str) {
    if !send_alerts::alerts_for_day(day, &super::actions::today_utc(state)) {
        return;
    }
    let background = state.clone();
    let actor = actor.to_owned();
    let day = day.to_owned();
    state.ctx().wait_until(async move {
        let recipients =
            send_alerts::fan_out(background.db(), &actor, &day, background.now_ms()).await;
        let result = match recipients {
            Ok(recipients) => push(&background, &actor, &day, &recipients).await,
            Err(error) => Err(error.into()),
        };
        if let Err(error) = result {
            crate::observability::background_error("send_alerts", error);
        }
    });
}

async fn push(
    state: &AppState,
    actor: &str,
    day: &str,
    recipients: &[String],
) -> Result<(), ApiError> {
    let Some(vapid) = super::push::vapid(state) else {
        return Ok(());
    };
    let targets = send_alerts::push_targets(state.db(), recipients).await?;
    if targets.is_empty() {
        return Ok(());
    }
    let Some(summary) = send_alerts::push_summary(state.db(), actor, day).await? else {
        return Ok(());
    };
    let (title, body) = if summary.sends == 1 {
        (
            format!("{} sent {}", summary.name, summary.latest_climb),
            "Tap to open your feed.".to_owned(),
        )
    } else {
        (
            format!("{} sent {} climbs", summary.name, summary.sends),
            format!("Latest: {}.", summary.latest_climb),
        )
    };
    let payload = json!({
        "title": title,
        "body": body,
        "url": format!("/feed?date={day}"),
        "tag": format!("send-alert:{actor}:{day}"),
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
