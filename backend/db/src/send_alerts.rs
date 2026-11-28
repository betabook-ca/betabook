//! Friend send alerts: one row per recipient, climber and send date.
//!
//! Rows carry no send facts. Every read joins the climber's current sends,
//! the accepted friendship, profile privacy and both alert settings, so an
//! alert disappears as soon as any of them stops allowing it.
use betabook_domain::sends::days_between;

use crate::content_access::accepted_friend_ids_sql;
use crate::{DbError, DbExecutor, DbParam};

/// Sends dated further back than this many days alert no one.
const SEND_ALERT_WINDOW_DAYS: i64 = 7;

/// `today` is the UTC date; a climber east of UTC may already log tomorrow.
pub fn alerts_for_day(day: &str, today: &str) -> bool {
    days_between(day, today).is_some_and(|age| (-1..=SEND_ALERT_WINDOW_DAYS).contains(&age))
}

fn alert_allowed_sql(actor: &str, recipient: &str, day: &str) -> String {
    format!(
        "{actor}.is_private = 0 AND {actor}.send_alerts_to_friends = 1
         AND {recipient}.receive_friend_send_alerts = 1
         AND EXISTS (SELECT 1 FROM sends s WHERE s.user_id = {actor}.id AND s.date_sent = {day})"
    )
}

/// Records a new send dated `day` for each friend who may be alerted and
/// returns their ids. Same-day sends refresh one row and mark it unread.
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
    let allowed = alert_allowed_sql("actor", "recipient", "?");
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
    let allowed = alert_allowed_sql("actor", "me", "a.day");
    format!(
        "SELECT a.read_at
         FROM send_alerts a
         JOIN ({friends}) f ON f.id = a.actor_id
         JOIN user actor ON actor.id = a.actor_id
         JOIN user me ON me.id = a.recipient_id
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
    Ok(row
        .and_then(|r| r.get_opt_i64("count").ok().flatten())
        .unwrap_or(0))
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

pub async fn update_preferences<D: DbExecutor>(
    db: &D,
    user_id: &str,
    share_with_friends: bool,
    receive: bool,
    now_ms: i64,
) -> Result<(), DbError> {
    db.execute(
        "UPDATE user SET send_alerts_to_friends = ?, receive_friend_send_alerts = ?, updated_at = ?
         WHERE id = ?",
        &[
            DbParam::Int(i64::from(share_with_friends)),
            DbParam::Int(i64::from(receive)),
            DbParam::Int(now_ms),
            DbParam::Text(user_id.to_owned()),
        ],
    )
    .await?;
    Ok(())
}
