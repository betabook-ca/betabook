use super::{
    FormFields, JOURNAL_RATE_LIMIT_MESSAGE, action_err, action_ok, allow_rate_limit,
    map_mutation_result, parse_pos_i64_arg, read_companion_selection, read_photo_fields,
    read_video_fields, today_utc,
};
use crate::state::{ApiError, AppState};
use axum::response::Response;
use betabook_db::auth::AuthSession;
use betabook_db::journal::{
    JournalEntryWrite, create_journal_entry_with_sync, delete_journal_entry_with_sync,
    remove_my_journal_tag, update_journal_entry_with_sync,
};
use betabook_db::member_catalog::get_climb_by_id;
use betabook_db::sends::get_user_send_for_climb;
use betabook_domain::sends::{validate_journal_input, validate_send_input};
use serde_json::Value;

fn carries_send_fields(form: &FormFields) -> bool {
    [
        "ascentStyle",
        "rating",
        "suggestedGrade",
        "gradeFeel",
        "video",
    ]
    .iter()
    .any(|field| form.get_all(field).iter().any(|v| !v.is_empty()))
}

pub(super) async fn create(
    state: &AppState,
    session: &AuthSession,
    args: &[Value],
) -> Result<Response, ApiError> {
    if !allow_rate_limit(state, "JOURNAL_RATE_LIMITER", &session.user.id).await {
        return Ok(action_err(JOURNAL_RATE_LIMIT_MESSAGE));
    }
    let form = match FormFields::from_arg(args.first()) {
        Ok(f) => f,
        Err(msg) => return Ok(action_err(msg)),
    };
    let today = today_utc(state);
    let input = match validate_journal_input(
        form.get("kind"),
        form.get("climbId"),
        form.get("sent"),
        form.get("entryDate"),
        form.get("body"),
        &form.get_all("tag"),
        &today,
    ) {
        Ok(v) => v,
        Err(msg) => return Ok(action_err(msg)),
    };
    let companions = match read_companion_selection(&form) {
        Ok(c) => c,
        Err(msg) => return Ok(action_err(msg)),
    };
    let photos = match read_photo_fields(&form) {
        Ok(p) => p,
        Err(msg) => return Ok(action_err(msg)),
    };
    let has_send_fields = carries_send_fields(&form);
    let mut send_input_if_new = None;
    if input.sent
        && let Some(cid) = input.climb_id
        && let Some(climb) = get_climb_by_id(state.db(), cid).await?
        && get_user_send_for_climb(state.db(), &session.user.id, cid)
            .await?
            .is_none()
    {
        let videos = read_video_fields(&form);
        let parsed_send = match validate_send_input(
            climb.climb_type,
            form.get("ascentStyle"),
            Some(&input.entry_date),
            input.body.as_deref(),
            form.get("rating"),
            form.get("suggestedGrade"),
            form.get("gradeFeel"),
            videos.as_deref(),
            &today,
        ) {
            Ok(v) => v,
            Err(msg) => return Ok(action_err(msg)),
        };
        send_input_if_new = Some(parsed_send);
    }

    let res = create_journal_entry_with_sync(
        state.db(),
        send_input_if_new.as_ref(),
        JournalEntryWrite {
            user_id: &session.user.id,
            input: &input,
            carries_send_fields: has_send_fields,
            companions: companions.as_deref(),
            photos: photos.as_deref(),
            now_ms: state.now_ms(),
        },
    )
    .await;
    map_mutation_result(res, |_| {
        crate::routes::goal_refresh::schedule(state, &session.user.id);
        if send_input_if_new.is_some()
            && let Some(climb_id) = input.climb_id
        {
            let logged = form
                .get("loggedDay")
                .filter(|value| {
                    betabook_domain::sends::days_between(value, &today)
                        .is_some_and(|days| days.abs() <= 1)
                })
                .unwrap_or(&today);
            crate::routes::send_alerts::schedule(
                state,
                &session.user.id,
                climb_id,
                &input.entry_date,
                logged,
            );
        }
        action_ok()
    })
}

pub(super) async fn update(
    state: &AppState,
    session: &AuthSession,
    args: &[Value],
) -> Result<Response, ApiError> {
    if !allow_rate_limit(state, "JOURNAL_RATE_LIMITER", &session.user.id).await {
        return Ok(action_err(JOURNAL_RATE_LIMIT_MESSAGE));
    }
    let entry_id = match parse_pos_i64_arg(args.first(), "Entry not found") {
        Ok(id) => id,
        Err(msg) => return Ok(action_err(msg)),
    };
    let form = match FormFields::from_arg(args.get(1)) {
        Ok(f) => f,
        Err(msg) => return Ok(action_err(msg)),
    };
    let input = match validate_journal_input(
        form.get("kind"),
        form.get("climbId"),
        form.get("sent"),
        form.get("entryDate"),
        form.get("body"),
        &form.get_all("tag"),
        &today_utc(state),
    ) {
        Ok(v) => v,
        Err(msg) => return Ok(action_err(msg)),
    };
    let companions = match read_companion_selection(&form) {
        Ok(c) => c,
        Err(msg) => return Ok(action_err(msg)),
    };
    let photos = match read_photo_fields(&form) {
        Ok(p) => p,
        Err(msg) => return Ok(action_err(msg)),
    };
    let res = update_journal_entry_with_sync(
        state.db(),
        entry_id,
        JournalEntryWrite {
            user_id: &session.user.id,
            input: &input,
            carries_send_fields: carries_send_fields(&form),
            companions: companions.as_deref(),
            photos: photos.as_deref(),
            now_ms: state.now_ms(),
        },
    )
    .await;
    map_mutation_result(res, |_| {
        crate::routes::goal_refresh::schedule(state, &session.user.id);
        action_ok()
    })
}

pub(super) async fn delete(
    state: &AppState,
    session: &AuthSession,
    args: &[Value],
) -> Result<Response, ApiError> {
    if !allow_rate_limit(state, "JOURNAL_RATE_LIMITER", &session.user.id).await {
        return Ok(action_err(JOURNAL_RATE_LIMIT_MESSAGE));
    }
    let entry_id = match parse_pos_i64_arg(args.first(), "Entry not found") {
        Ok(id) => id,
        Err(msg) => return Ok(action_err(msg)),
    };
    let res = delete_journal_entry_with_sync(state.db(), &session.user.id, entry_id).await;
    map_mutation_result(res, |_| {
        crate::routes::goal_refresh::schedule(state, &session.user.id);
        action_ok()
    })
}

pub(super) async fn remove_tag(
    state: &AppState,
    session: &AuthSession,
    args: &[Value],
) -> Result<Response, ApiError> {
    if !allow_rate_limit(state, "JOURNAL_RATE_LIMITER", &session.user.id).await {
        return Ok(action_err(JOURNAL_RATE_LIMIT_MESSAGE));
    }
    let entry_id = match parse_pos_i64_arg(args.first(), "Entry not found") {
        Ok(id) => id,
        Err(msg) => return Ok(action_err(msg)),
    };
    let res = remove_my_journal_tag(state.db(), &session.user.id, entry_id).await;
    map_mutation_result(res, |()| action_ok())
}
