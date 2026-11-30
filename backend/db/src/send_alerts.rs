//! Friend send alerts: one row per recipient, climber and send date.
//!
//! Rows carry no send facts. Every read joins the climber's current sends,
//! the accepted friendship and profile privacy, so an alert disappears as soon
//! as any of them stops allowing it.
use betabook_domain::sends::days_between;

use crate::content_access::accepted_friend_ids_sql;
use crate::{DbError, DbExecutor, DbParam, DbRow};

/// Each push is a Worker subrequest. Fetch one extra row to detect overflow.
pub const MAX_PUSH_DELIVERIES: usize = 400;

/// Sends dated further back than this many days alert no one.
const SEND_ALERT_WINDOW_DAYS: i64 = 7;

/// `today` is the UTC date; a climber east of UTC may already log tomorrow.
pub fn alerts_for_day(day: &str, today: &str) -> bool {
    days_between(day, today).is_some_and(|age| (-1..=SEND_ALERT_WINDOW_DAYS).contains(&age))
}

fn alert_allowed_sql(actor: &str, day: &str) -> String {
    format!(
        "{actor}.is_private = 0
         AND EXISTS (SELECT 1 FROM sends s WHERE s.user_id = {actor}.id AND s.date_sent = {day})"
    )
}

/// Records a new send dated `day` for each accepted friend and returns their
/// ids. Same-day sends refresh one row and mark it unread.
pub async fn fan_out<D: DbExecutor>(
    db: &D,
    actor_id: &str,
    day: &str,
    now_ms: i64,
) -> Result<Vec<String>, DbError> {
    let mut params = vec![DbParam::Text(day.to_owned()), DbParam::Int(now_ms)];
    let friends = accepted_friend_ids_sql(actor_id, &mut params);
    params.extend([
        DbParam::Text(actor_id.to_owned()),
        DbParam::Text(day.to_owned()),
    ]);
    let allowed = alert_allowed_sql("actor", "?");
    let sql = format!(
        "INSERT INTO send_alerts (recipient_id, actor_id, day, updated_at, read_at)
         SELECT recipient.id, actor.id, ?, ?, NULL
         FROM ({friends}) f
         JOIN user recipient ON recipient.id = f.id
         JOIN user actor ON actor.id = ?
         WHERE {allowed}
         ON CONFLICT (recipient_id, actor_id, day)
           DO UPDATE SET updated_at = excluded.updated_at, read_at = NULL
         RETURNING recipient_id"
    );
    db.query_all(&sql, &params)
        .await?
        .iter()
        .map(|row| row.get_string("recipient_id"))
        .collect()
}

/// The recipient's alerts that every current permission still allows.
fn visible_alerts_sql(recipient_id: &str, params: &mut Vec<DbParam>) -> String {
    let friends = accepted_friend_ids_sql(recipient_id, params);
    params.push(DbParam::Text(recipient_id.to_owned()));
    let allowed = alert_allowed_sql("actor", "a.day");
    format!(
        "SELECT a.read_at
         FROM send_alerts a
         JOIN ({friends}) f ON f.id = a.actor_id
         JOIN user actor ON actor.id = a.actor_id
         WHERE a.recipient_id = ? AND {allowed}"
    )
}

pub async fn unread_count<D: DbExecutor>(db: &D, recipient_id: &str) -> Result<i64, DbError> {
    let mut params = Vec::new();
    let visible = visible_alerts_sql(recipient_id, &mut params);
    let row = db
        .query_one(
            &format!("SELECT count(*) AS count FROM ({visible}) WHERE read_at IS NULL"),
            &params,
        )
        .await?;
    row.ok_or(DbError::Column("count"))?.get_i64("count")
}

pub async fn mark_read<D: DbExecutor>(
    db: &D,
    recipient_id: &str,
    now_ms: i64,
) -> Result<(), DbError> {
    db.execute(
        "UPDATE send_alerts SET read_at = ? WHERE recipient_id = ? AND read_at IS NULL",
        &[DbParam::Int(now_ms), DbParam::Text(recipient_id.to_owned())],
    )
    .await?;
    Ok(())
}

/// A device subscribed to push alerts. The endpoint is a capability URL:
/// never log it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PushTarget {
    pub endpoint: String,
    pub p256dh: String,
    pub auth: String,
}

/// What one push says about a climber's send date.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PushSummary {
    pub name: String,
    pub sends: i64,
    pub climbs: Vec<String>,
    pub latest_send_id: i64,
    pub latest_date: String,
}

/// Registers this device for the user, taking it over from any earlier account.
pub async fn save_push_subscription<D: DbExecutor>(
    db: &D,
    user_id: &str,
    target: &PushTarget,
    choices: Option<(bool, bool)>,
) -> Result<(bool, bool), DbError> {
    let (requests, sends) = choices.unwrap_or_default();
    let row = db.query_one(
        "INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, push_friend_requests, push_friend_sends)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id,
           p256dh = excluded.p256dh, auth = excluded.auth,
           last_registered_at = excluded.created_at,
           push_friend_requests = CASE WHEN ? OR user_id != excluded.user_id THEN excluded.push_friend_requests ELSE push_friend_requests END,
           push_friend_sends = CASE WHEN ? OR user_id != excluded.user_id THEN excluded.push_friend_sends ELSE push_friend_sends END
         RETURNING push_friend_requests, push_friend_sends",
        &[
            DbParam::Text(target.endpoint.clone()),
            DbParam::Text(user_id.to_owned()),
            DbParam::Text(target.p256dh.clone()),
            DbParam::Text(target.auth.clone()),
            DbParam::Int(i64::from(requests)),
            DbParam::Int(i64::from(sends)),
            DbParam::Int(i64::from(choices.is_some())),
            DbParam::Int(i64::from(choices.is_some())),
        ],
    ).await?.ok_or_else(|| DbError::Query("Missing push subscription".into()))?;
    Ok((
        row.get_bool("push_friend_requests")?,
        row.get_bool("push_friend_sends")?,
    ))
}

pub async fn update_push_choices<D: DbExecutor>(
    db: &D,
    user: &str,
    endpoint: &str,
    requests: bool,
    sends: bool,
) -> Result<bool, DbError> {
    Ok(db.query_one("UPDATE push_subscriptions SET push_friend_requests = ?, push_friend_sends = ? WHERE user_id = ? AND endpoint = ? RETURNING endpoint", &[
        DbParam::Int(i64::from(requests)), DbParam::Int(i64::from(sends)), DbParam::Text(user.to_owned()), DbParam::Text(endpoint.to_owned()),
    ]).await?.is_some())
}

pub async fn delete_push_subscription<D: DbExecutor>(
    db: &D,
    user_id: &str,
    endpoint: &str,
) -> Result<(), DbError> {
    db.execute(
        "DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?",
        &[
            DbParam::Text(endpoint.to_owned()),
            DbParam::Text(user_id.to_owned()),
        ],
    )
    .await?;
    Ok(())
}

/// Drops an endpoint the push service reported gone (404 or 410).
pub async fn forget_push_endpoint<D: DbExecutor>(db: &D, endpoint: &str) -> Result<(), DbError> {
    db.execute(
        "DELETE FROM push_subscriptions WHERE endpoint = ?",
        &[DbParam::Text(endpoint.to_owned())],
    )
    .await?;
    Ok(())
}

/// The recipient's devices, while they still want friend request pushes.
pub async fn friend_request_push_targets<D: DbExecutor>(
    db: &D,
    recipient_id: &str,
) -> Result<Vec<PushTarget>, DbError> {
    db.query_all(
        "SELECT p.endpoint, p.p256dh, p.auth FROM push_subscriptions p
         WHERE p.user_id = ? AND p.push_friend_requests = 1 ORDER BY p.endpoint",
        &[DbParam::Text(recipient_id.to_owned())],
    )
    .await?
    .iter()
    .map(push_target)
    .collect()
}

/// Devices of the climber's friends who want a push for their sends that day.
pub async fn send_push_targets<D: DbExecutor>(
    db: &D,
    actor_id: &str,
    day: &str,
) -> Result<Vec<PushTarget>, DbError> {
    let mut params = Vec::new();
    let friends = accepted_friend_ids_sql(actor_id, &mut params);
    params.extend([
        DbParam::Text(actor_id.to_owned()),
        DbParam::Text(day.to_owned()),
    ]);
    let allowed = alert_allowed_sql("actor", "?");
    db.query_all(
        &format!(
            "SELECT p.endpoint, p.p256dh, p.auth
             FROM ({friends}) f
             JOIN user recipient ON recipient.id = f.id
             JOIN push_subscriptions p ON p.user_id = recipient.id
             JOIN user actor ON actor.id = ?
             WHERE p.push_friend_sends = 1 AND {allowed}
             ORDER BY p.endpoint LIMIT {}",
            MAX_PUSH_DELIVERIES + 1
        ),
        &params,
    )
    .await?
    .iter()
    .map(push_target)
    .collect()
}

fn push_target(row: &DbRow) -> Result<PushTarget, DbError> {
    Ok(PushTarget {
        endpoint: row.get_string("endpoint")?,
        p256dh: row.get_string("p256dh")?,
        auth: row.get_string("auth")?,
    })
}

pub async fn record_alert_send<D: DbExecutor>(
    db: &D,
    actor: &str,
    climb_id: i64,
    sent: &str,
    logged: &str,
) -> Result<(), DbError> {
    db.execute("UPDATE sends SET alert_logged_day=? WHERE user_id=? AND climb_id=? AND date_sent=? AND alert_logged_day IS NULL AND EXISTS (SELECT 1 FROM user WHERE id=sends.user_id AND is_private=0)",
        &[DbParam::Text(logged.into()), DbParam::Text(actor.into()), DbParam::Int(climb_id), DbParam::Text(sent.into())]).await?;
    Ok(())
}

pub async fn push_summary<D: DbExecutor>(
    db: &D,
    actor: &str,
    logged: &str,
) -> Result<Option<PushSummary>, DbError> {
    let rows = db.query_all("SELECT u.name, count(*) OVER () AS sends, c.name AS climb,
        s.id AS latestId, s.date_sent AS latestDate
        FROM sends s JOIN user u ON u.id=s.user_id JOIN climbs c ON c.id=s.climb_id
        WHERE s.user_id=? AND s.alert_logged_day=? AND s.date_sent IS NOT NULL AND u.is_private=0 ORDER BY s.date_sent DESC, s.id DESC LIMIT 3",
        &[DbParam::Text(actor.into()), DbParam::Text(logged.into())]).await?;
    let Some(first) = rows.first() else {
        return Ok(None);
    };
    Ok(Some(PushSummary {
        name: first.get_string("name")?,
        sends: first.get_i64("sends")?,
        latest_send_id: first.get_i64("latestId")?,
        latest_date: first.get_string("latestDate")?,
        climbs: rows
            .iter()
            .map(|row| row.get_string("climb"))
            .collect::<Result<_, _>>()?,
    }))
}
