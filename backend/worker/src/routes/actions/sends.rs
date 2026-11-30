use super::{
    FormFields, JOURNAL_RATE_LIMIT_MESSAGE, action_err, action_ok, action_value, allow_rate_limit,
    map_mutation_result, parse_pos_i64_arg, read_companion_selection, read_photo_fields,
    read_video_fields, today_utc,
};
use crate::state::{ApiError, AppState};
use axum::response::Response;
use betabook_db::auth::AuthSession;
use betabook_db::journal::{get_ascent_entry_id, get_journal_entry_for_edit};
use betabook_db::member_catalog::get_climb_by_id;
use betabook_db::sends::{
    SendEdit, create_undated_send, delete_user_send, get_user_send_by_id, get_user_send_for_climb,
    update_send_with_journal,
};
use betabook_domain::sends::{assert_loggable_on_climb, normalize_tags, validate_send_input};
use serde_json::{Value, json};

pub(super) async fn editor(
    state: &AppState,
    session: &AuthSession,
    args: &[Value],
) -> Result<Response, ApiError> {
    let target = args.first().and_then(Value::as_object);
    let requested_send_id = target.and_then(|o| o.get("sendId"));
    let requested_entry_id = target.and_then(|o| o.get("entryId"));

    let (requested_entry, send) = if requested_send_id.is_some() {
        let send_id = match parse_pos_i64_arg(requested_send_id, "Send not found") {
            Ok(id) => id,
            Err(msg) => return Ok(action_err(msg)),
        };
        (
            None,
            get_user_send_by_id(state.db(), &session.user.id, send_id).await?,
        )
    } else {
        let entry_id = match parse_pos_i64_arg(
            requested_entry_id,
            "This entry is no longer linked to a send — refresh and try again",
        ) {
            Ok(id) => id,
            Err(msg) => return Ok(action_err(msg)),
        };
        let entry = get_journal_entry_for_edit(state.db(), entry_id, &session.user.id).await?;
        let Some(climb_id) = entry
            .as_ref()
            .filter(|e| e.is_ascent)
            .and_then(|e| e.climb_id)
        else {
            return Ok(action_err(
                "This entry is no longer linked to a send — refresh and try again",
            ));
        };
        let s = get_user_send_for_climb(state.db(), &session.user.id, climb_id).await?;
        (entry, s)
    };

    let Some(send_row) = send else {
        return Ok(action_err("Send not found"));
    };
    let Some(climb) = get_climb_by_id(state.db(), send_row.climb_id).await? else {
        return Ok(action_err("Climb not found"));
    };
    let entry_id = get_ascent_entry_id(state.db(), &session.user.id, send_row.climb_id).await?;
    if let Some(ref req_entry) = requested_entry
        && entry_id != Some(req_entry.id)
    {
        return Ok(action_err("The journal changed — refresh and try again"));
    }
    let mut entry = match requested_entry {
        Some(e) => Some(e),
        None => match entry_id {
            Some(eid) => get_journal_entry_for_edit(state.db(), eid, &session.user.id).await?,
            None => None,
        },
    };
    if let Some(e) = entry.as_mut() {
        crate::routes::journal_photos::sign_entries(state, std::slice::from_mut(e));
    }

    Ok(action_value(json!({
        "send": send_row.into_editable(),
        "entry": entry,
        "climb": {
            "id": climb.id,
            "areaId": climb.area_id,
            "type": climb.climb_type,
            "grade": climb.grade,
            "brokenOn": climb.broken_on,
        },
    })))
}

pub(super) async fn create_undated(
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
    if !form.get_all("companion").is_empty() {
        return Ok(action_err("Add a date to tag friends"));
    }
    let Some(climb_id) = form
        .get("climbId")
        .and_then(|s| s.trim().parse::<i64>().ok())
        .filter(|&id| id >= 1)
    else {
        return Ok(action_err("Invalid climb"));
    };
    let Some(climb) = get_climb_by_id(state.db(), climb_id).await? else {
        return Ok(action_err("Climb not found"));
    };
    if let Err(msg) = assert_loggable_on_climb(climb.broken_on.as_deref(), None) {
        return Ok(action_err(msg));
    }
    if get_user_send_for_climb(state.db(), &session.user.id, climb_id)
        .await?
        .is_some()
    {
        return Ok(action_err(
            "You've already logged this climb — use Edit send to change it",
        ));
    }
    let videos = read_video_fields(&form);
    let input = match validate_send_input(
        climb.climb_type,
        form.get("ascentStyle"),
        form.get("dateSent"),
        form.get("comment"),
        form.get("rating"),
        form.get("suggestedGrade"),
        form.get("gradeFeel"),
        videos.as_deref(),
        &today_utc(state),
    ) {
        Ok(v) => v,
        Err(msg) => return Ok(action_err(msg)),
    };
    if input.date_sent.is_some() {
        return Ok(action_err("Use the journal to log a dated send"));
    }
    let res = create_undated_send(
        state.db(),
        &session.user.id,
        climb_id,
        climb.climb_type,
        &input,
        state.now_ms(),
    )
    .await;
    map_mutation_result(res, |()| action_ok())
}

pub(super) async fn update(
    state: &AppState,
    session: &AuthSession,
    args: &[Value],
) -> Result<Response, ApiError> {
    let send_id = match parse_pos_i64_arg(args.first(), "Send not found") {
        Ok(id) => id,
        Err(msg) => return Ok(action_err(msg)),
    };
    let form = match FormFields::from_arg(args.get(1)) {
        Ok(f) => f,
        Err(msg) => return Ok(action_err(msg)),
    };
    let existing = match get_user_send_by_id(state.db(), &session.user.id, send_id).await? {
        Some(s) => s,
        None => return Ok(action_err("Send not found")),
    };
    let Some(climb) = get_climb_by_id(state.db(), existing.climb_id).await? else {
        return Ok(action_err("Climb not found"));
    };
    let videos = read_video_fields(&form);
    let input = match validate_send_input(
        climb.climb_type,
        form.get("ascentStyle"),
        form.get("dateSent"),
        form.get("comment"),
        form.get("rating"),
        form.get("suggestedGrade"),
        form.get("gradeFeel"),
        videos.as_deref(),
        &today_utc(state),
    ) {
        Ok(v) => v,
        Err(msg) => return Ok(action_err(msg)),
    };
    let companions = match read_companion_selection(&form) {
        Ok(c) => c,
        Err(msg) => return Ok(action_err(msg)),
    };
    let tags_changed = form.has("tagsChanged");
    let normalized_tags = if tags_changed {
        match normalize_tags(&form.get_all("tag")) {
            Ok(t) => Some(t),
            Err(msg) => return Ok(action_err(msg)),
        }
    } else {
        None
    };
    let photos = match read_photo_fields(&form) {
        Ok(p) => p,
        Err(msg) => return Ok(action_err(msg)),
    };
    let expected_je_id = form
        .has("journalEntryId")
        .then(|| form.get("journalEntryId").unwrap_or(""));
    let res = update_send_with_journal(
        state.db(),
        &session.user.id,
        send_id,
        SendEdit {
            input: &input,
            companions: companions.as_deref(),
            expected_journal_entry_id: expected_je_id,
            tags_changed,
            normalized_tags: normalized_tags.as_deref(),
            photos: photos.as_deref(),
            now_ms: state.now_ms(),
        },
    )
    .await;
    map_mutation_result(res, |_| {
        if input.date_sent.is_some() {
            crate::routes::goal_refresh::schedule(state, &session.user.id);
        }
        action_ok()
    })
}

pub(super) async fn delete(
    state: &AppState,
    session: &AuthSession,
    args: &[Value],
) -> Result<Response, ApiError> {
    let send_id = match parse_pos_i64_arg(args.first(), "Send not found") {
        Ok(id) => id,
        Err(msg) => return Ok(action_err(msg)),
    };
    let res = delete_user_send(state.db(), &session.user.id, send_id).await;
    map_mutation_result(res, |_| {
        crate::routes::goal_refresh::schedule(state, &session.user.id);
        action_ok()
    })
}
