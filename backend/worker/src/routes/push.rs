//! Web push delivery for friend send alerts and friend requests.
use betabook_db::send_alerts::{self, PushTarget};
use betabook_domain::web_push::{self, PushFailure, PushOutcome, Subscription, Vapid};
use futures_util::{StreamExt, stream};
use serde_json::json;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use worker::{Fetch, Headers, Method, Request, RequestInit};

use crate::state::AppState;

/// Push services drop a message nobody fetched within a day.
const PUSH_TTL_SECS: &str = "86400";
/// Deliveries in flight at once, so a large friend list finishes inside `waitUntil`.
const PUSH_CONCURRENCY: usize = 8;
/// Devices pushed per message. Each delivery is a subrequest, and a Worker
/// invocation has a subrequest budget; the in-app alert still reaches everyone.
const MAX_PUSH_DELIVERIES: usize = 400;

/// A bad key or subject is logged once per isolate, not on every page load.
static CONFIG_ERROR_LOGGED: AtomicBool = AtomicBool::new(false);

/// The configured VAPID identity, or `None` where push is not set up.
pub(crate) fn vapid(state: &AppState) -> Option<Vapid> {
    let key = state.env_var("VAPID_PRIVATE_KEY")?;
    let subject = state.env_var("VAPID_SUBJECT")?;
    match Vapid::new(&key, &subject) {
        Ok(vapid) => Some(vapid),
        Err(error) => {
            if !CONFIG_ERROR_LOGGED.swap(true, Ordering::Relaxed) {
                crate::observability::background_error("web_push_config", error);
            }
            None
        }
    }
}

/// Pushes `payload` to `targets`. Failures are logged, never returned: the
/// in-app badge already carries the news.
pub(crate) async fn notify(state: &AppState, vapid: &Vapid, targets: &[PushTarget], payload: &str) {
    if targets.is_empty() {
        return;
    }
    let now_secs = state.now_ms() / 1000;
    let skipped = targets.len().saturating_sub(MAX_PUSH_DELIVERIES);
    let mut tokens: HashMap<String, String> = HashMap::new();
    let deliveries: Vec<_> = targets
        .iter()
        .take(MAX_PUSH_DELIVERIES)
        .map(|target| {
            let authorization = web_push::push_service_audience(&target.endpoint).map(|audience| {
                tokens
                    .entry(audience)
                    .or_insert_with_key(|audience| vapid.authorization(audience, now_secs))
                    .clone()
            });
            (target, authorization)
        })
        .collect();
    let failures: Vec<PushFailure> = stream::iter(deliveries)
        .map(|(target, authorization)| deliver(state, target, authorization, payload.as_bytes()))
        .buffer_unordered(PUSH_CONCURRENCY)
        .filter_map(|result| async move { result.err() })
        .collect()
        .await;
    for failure in failures {
        crate::observability::background_error("web_push_delivery", failure);
    }
    if skipped > 0 {
        crate::observability::background_error(
            "web_push_delivery",
            format!("skipped {skipped} devices over the per-message limit"),
        );
    }
}

/// Tells the recipient of a new friend request, after the response.
pub(crate) fn friend_request(
    state: &AppState,
    requester_id: &str,
    requester_name: &str,
    recipient_id: &str,
) {
    let Some(vapid) = vapid(state) else {
        return;
    };
    let background = state.clone();
    let payload = json!({
        "title": format!("{requester_name} sent you a friend request"),
        "body": "Tap to accept or decline.",
        "url": "/friends?view=requests",
        "tag": format!("friend-request:{requester_id}"),
    })
    .to_string();
    let recipient_id = recipient_id.to_owned();
    state.ctx().wait_until(async move {
        match send_alerts::friend_request_push_targets(background.db(), &recipient_id).await {
            Ok(targets) => notify(&background, &vapid, &targets, &payload).await,
            Err(error) => crate::observability::background_error("friend_request_push", error),
        }
    });
}

async fn deliver(
    state: &AppState,
    target: &PushTarget,
    authorization: Option<String>,
    payload: &[u8],
) -> Result<(), PushFailure> {
    let (Some(authorization), Ok(subscription)) = (
        authorization,
        Subscription::parse(&target.p256dh, &target.auth),
    ) else {
        return forget(state, target).await;
    };
    let body = web_push::encrypt(&subscription, payload).map_err(|_| PushFailure::Encrypt)?;
    let status = post(&target.endpoint, &authorization, &body)
        .await
        .map_err(|_| PushFailure::Request)?;
    match PushOutcome::from_status(status) {
        PushOutcome::Delivered => Ok(()),
        PushOutcome::Gone => forget(state, target).await,
        PushOutcome::Failed(status) => Err(PushFailure::Status(status)),
    }
}

async fn forget(state: &AppState, target: &PushTarget) -> Result<(), PushFailure> {
    send_alerts::forget_push_endpoint(state.db(), &target.endpoint)
        .await
        .map_err(|_| PushFailure::Storage)
}

async fn post(endpoint: &str, authorization: &str, body: &[u8]) -> worker::Result<u16> {
    let headers = Headers::new();
    headers.set("Authorization", authorization)?;
    headers.set("Content-Encoding", "aes128gcm")?;
    headers.set("Content-Type", "application/octet-stream")?;
    headers.set("TTL", PUSH_TTL_SECS)?;
    headers.set("Urgency", "normal")?;
    let mut init = RequestInit::new();
    init.with_method(Method::Post)
        .with_headers(headers)
        .with_body(Some(worker::js_sys::Uint8Array::from(body).into()));
    let response = Fetch::Request(Request::new_with_init(endpoint, &init)?)
        .send()
        .await?;
    Ok(response.status_code())
}
