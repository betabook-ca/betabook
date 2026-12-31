use crate::executor::{DbError, DbExecutor, DbParam};
use betabook_domain::password::random_hex;
use serde::Serialize;

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UserProfileRow {
    pub id: String,
    pub name: String,
    pub image: Option<String>,
    pub is_private: bool,
}

pub async fn get_user_profile<D: DbExecutor>(
    db: &D,
    user_id: &str,
) -> Result<Option<UserProfileRow>, DbError> {
    let Some(row) = db
        .query_one(
            "SELECT id, name, image, is_private AS isPrivate FROM user WHERE id = ? LIMIT 1",
            &[DbParam::Text(user_id.to_string())],
        )
        .await?
    else {
        return Ok(None);
    };
    Ok(Some(UserProfileRow {
        id: row.get_string("id")?,
        name: row.get_string("name")?,
        image: row.get_opt_string("image")?,
        is_private: row.get_i64("isPrivate")? == 1,
    }))
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AccountUserRow {
    pub id: String,
    pub name: String,
    pub email: String,
    pub image: Option<String>,
    pub role: Option<String>,
    pub is_private: bool,
    pub journal_visibility: String,
    pub send_comment_visibility: String,
    pub trip_visibility: String,
    pub climb_list_visibility: String,
    pub boulder_grade_scale: String,
    pub rope_grade_scale: String,
    pub email_friend_requests: bool,
    pub email_companion_tags: bool,
    pub email_change_requests: bool,
    pub push_friend_requests: bool,
    pub push_friend_sends: bool,
}

pub async fn get_account_user<D: DbExecutor>(
    db: &D,
    user_id: &str,
) -> Result<Option<AccountUserRow>, DbError> {
    let Some(row) = db
        .query_one(
            "SELECT id, name, email, image, role, is_private AS isPrivate,
                    journal_visibility AS journalVisibility,
                    send_comment_visibility AS sendCommentVisibility,
                    trip_visibility AS tripVisibility,
                    climb_list_visibility AS climbListVisibility,
                    boulder_grade_scale AS boulderGradeScale,
                    rope_grade_scale AS ropeGradeScale,
                    email_friend_requests AS emailFriendRequests,
                    email_companion_tags AS emailCompanionTags,
                    email_change_requests AS emailChangeRequests,
                    push_friend_requests AS pushFriendRequests,
                    push_friend_sends AS pushFriendSends
             FROM user WHERE id = ? LIMIT 1",
            &[DbParam::Text(user_id.to_string())],
        )
        .await?
    else {
        return Ok(None);
    };
    Ok(Some(AccountUserRow {
        id: row.get_string("id")?,
        name: row.get_string("name")?,
        email: row.get_string("email")?,
        image: row.get_opt_string("image")?,
        role: row.get_opt_string("role")?,
        is_private: row.get_i64("isPrivate")? == 1,
        journal_visibility: row.get_string("journalVisibility")?,
        send_comment_visibility: row.get_string("sendCommentVisibility")?,
        trip_visibility: row.get_string("tripVisibility")?,
        climb_list_visibility: row.get_string("climbListVisibility")?,
        boulder_grade_scale: row.get_string("boulderGradeScale")?,
        rope_grade_scale: row.get_string("ropeGradeScale")?,
        email_friend_requests: row.get_bool("emailFriendRequests")?,
        email_companion_tags: row.get_bool("emailCompanionTags")?,
        email_change_requests: row.get_bool("emailChangeRequests")?,
        push_friend_requests: row.get_bool("pushFriendRequests")?,
        push_friend_sends: row.get_bool("pushFriendSends")?,
    }))
}

/// The account's email switches. `None` leaves a switch as it is.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct EmailChoices {
    pub friend_requests: Option<bool>,
    pub companion_tags: Option<bool>,
    pub change_requests: Option<bool>,
}

pub async fn update_notification_emails<D: DbExecutor>(
    db: &D,
    user: &str,
    choices: EmailChoices,
    now: i64,
) -> Result<(), DbError> {
    db.execute(
        "UPDATE user SET email_friend_requests = coalesce(?, email_friend_requests),
                email_companion_tags = coalesce(?, email_companion_tags),
                email_change_requests = coalesce(?, email_change_requests),
                updated_at = ? WHERE id = ?",
        &[
            choices.friend_requests.into(),
            choices.companion_tags.into(),
            choices.change_requests.into(),
            DbParam::Int(now),
            DbParam::Text(user.to_owned()),
        ],
    )
    .await?;
    Ok(())
}

/// The address for a friend request email, or `None` once the recipient has
/// turned those emails off.
pub async fn friend_request_email_address<D: DbExecutor>(
    db: &D,
    user_id: &str,
) -> Result<Option<String>, DbError> {
    db.query_one(
        "SELECT email FROM user WHERE id = ? AND email_friend_requests = 1",
        &[DbParam::Text(user_id.to_owned())],
    )
    .await?
    .map(|row| row.get_string("email"))
    .transpose()
}

pub async fn get_profile_share_token<D: DbExecutor>(
    db: &D,
    user_id: &str,
) -> Result<Option<String>, DbError> {
    let row = db
        .query_one(
            "SELECT token FROM profile_share_links WHERE user_id = ? LIMIT 1",
            &[DbParam::Text(user_id.to_string())],
        )
        .await?;
    row.map(|r| r.get_string("token")).transpose()
}

pub async fn reset_profile_share_link<D: DbExecutor>(db: &D, user_id: &str) -> Result<(), DbError> {
    let token = random_hex(16).map_err(|e| DbError::Query(e.to_string()))?;
    db.execute(
        "INSERT INTO profile_share_links (user_id, token) VALUES (?, ?)
         ON CONFLICT (user_id) DO UPDATE SET token = excluded.token",
        &[DbParam::Text(user_id.to_string()), DbParam::Text(token)],
    )
    .await?;
    Ok(())
}

pub async fn update_user_display_name<D: DbExecutor>(
    db: &D,
    user_id: &str,
    name: &str,
    now_ms: i64,
) -> Result<(), DbError> {
    db.execute(
        "UPDATE user SET name = ?, updated_at = ? WHERE id = ?",
        &[
            DbParam::Text(name.to_string()),
            DbParam::Int(now_ms),
            DbParam::Text(user_id.to_string()),
        ],
    )
    .await?;
    Ok(())
}

/// Return the exact image displaced by this write. Reading it in the same
/// transaction prevents overlapping requests from cleaning up a stale pointer.
pub async fn replace_user_image<D: DbExecutor>(
    db: &D,
    user_id: &str,
    image: Option<&str>,
    now_ms: i64,
) -> Result<Option<String>, DbError> {
    let results = db
        .batch_rows(vec![
            (
                "SELECT image FROM user WHERE id = ?".into(),
                vec![user_id.into()],
            ),
            (
                "UPDATE user SET image = ?, updated_at = ? WHERE id = ?".into(),
                vec![DbParam::from(image), now_ms.into(), user_id.into()],
            ),
        ])
        .await?;
    results
        .first()
        .and_then(|rows| rows.first())
        .ok_or_else(|| DbError::Query("Profile no longer exists".into()))?
        .get_opt_string("image")
}

pub async fn update_user_private<D: DbExecutor>(
    db: &D,
    user_id: &str,
    is_private: bool,
    now_ms: i64,
) -> Result<(), DbError> {
    db.execute(
        "UPDATE user SET is_private = ?, updated_at = ? WHERE id = ?",
        &[
            DbParam::Int(i64::from(is_private)),
            DbParam::Int(now_ms),
            DbParam::Text(user_id.to_string()),
        ],
    )
    .await?;
    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VisibilityColumn {
    Journal,
    SendComment,
    Trip,
    ClimbList,
}

impl VisibilityColumn {
    fn sql_column(self) -> &'static str {
        match self {
            Self::Journal => "journal_visibility",
            Self::SendComment => "send_comment_visibility",
            Self::Trip => "trip_visibility",
            Self::ClimbList => "climb_list_visibility",
        }
    }
}

pub async fn update_user_visibility<D: DbExecutor>(
    db: &D,
    user_id: &str,
    col: VisibilityColumn,
    value: &str,
    now_ms: i64,
) -> Result<(), DbError> {
    let sql = format!(
        "UPDATE user SET {} = ?, updated_at = ? WHERE id = ?",
        col.sql_column()
    );
    db.execute(
        &sql,
        &[
            DbParam::Text(value.to_string()),
            DbParam::Int(now_ms),
            DbParam::Text(user_id.to_string()),
        ],
    )
    .await?;
    Ok(())
}

pub async fn update_user_grade_preferences<D: DbExecutor>(
    db: &D,
    user_id: &str,
    boulder_scale: &str,
    rope_scale: &str,
    now_ms: i64,
) -> Result<(), DbError> {
    db.execute(
        "UPDATE user SET boulder_grade_scale = ?, rope_grade_scale = ?, updated_at = ? WHERE id = ?",
        &[
            DbParam::Text(boulder_scale.to_string()),
            DbParam::Text(rope_scale.to_string()),
            DbParam::Int(now_ms),
            DbParam::Text(user_id.to_string()),
        ],
    )
    .await?;
    Ok(())
}
