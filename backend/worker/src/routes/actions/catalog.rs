use super::{
    FormFields, action_err, action_ok, action_value, map_mutation_result, parse_pos_i64_arg,
};
use crate::state::{ApiError, AppState};
use axum::response::Response;
use betabook_db::member_catalog::{
    self, get_climb_by_id, update_area_description, update_climb_description,
};
use betabook_db::public_catalog::get_public_area;
use betabook_domain::grades::{ClimbType, native_grade_array};
use serde_json::Value;

pub(super) async fn create_area(state: &AppState, args: &[Value]) -> Result<Response, ApiError> {
    let parent_id = match parse_pos_i64_arg(args.first(), "Parent area not found") {
        Ok(id) => id,
        Err(msg) => return Ok(action_err(msg)),
    };
    if get_public_area(state.db(), parent_id).await?.is_none() {
        return Ok(action_err("Parent area not found"));
    }
    let form = match FormFields::from_arg(args.get(1)) {
        Ok(f) => f,
        Err(msg) => return Ok(action_err(msg)),
    };
    let area_name = match form.require_trimmed("name", "Name") {
        Ok(n) => n,
        Err(msg) => return Ok(action_err(msg)),
    };
    let description = form.trim_or_none("description");
    map_mutation_result(
        member_catalog::create_area(state.db(), parent_id, &area_name, description.as_deref())
            .await,
        action_value,
    )
}

pub(super) async fn update_area(state: &AppState, args: &[Value]) -> Result<Response, ApiError> {
    let area_id = match parse_pos_i64_arg(args.first(), "Area not found") {
        Ok(id) => id,
        Err(msg) => return Ok(action_err(msg)),
    };
    if get_public_area(state.db(), area_id).await?.is_none() {
        return Ok(action_err("Area not found"));
    }
    let form = match FormFields::from_arg(args.get(1)) {
        Ok(f) => f,
        Err(msg) => return Ok(action_err(msg)),
    };
    let description = form.trim_or_none("description");
    map_mutation_result(
        update_area_description(state.db(), area_id, description.as_deref()).await,
        |()| action_ok(),
    )
}

pub(super) async fn create_climb(state: &AppState, args: &[Value]) -> Result<Response, ApiError> {
    let area_id = match parse_pos_i64_arg(args.first(), "Area not found") {
        Ok(id) => id,
        Err(msg) => return Ok(action_err(msg)),
    };
    if get_public_area(state.db(), area_id).await?.is_none() {
        return Ok(action_err("Area not found"));
    }
    let form = match FormFields::from_arg(args.get(1)) {
        Ok(f) => f,
        Err(msg) => return Ok(action_err(msg)),
    };
    let climb_name = match form.require_trimmed("name", "Name") {
        Ok(n) => n,
        Err(msg) => return Ok(action_err(msg)),
    };
    let Some(climb_type) = form.get("type").and_then(ClimbType::parse) else {
        return Ok(action_err("Invalid discipline"));
    };
    let Some(raw_grade) = form.get("grade").filter(|s| !s.is_empty()) else {
        return Ok(action_err("Grade is required"));
    };
    let bounds = native_grade_array(climb_type).len();
    let Ok(parsed_f) = raw_grade.trim().parse::<f64>() else {
        return Ok(action_err("Invalid grade"));
    };
    if !parsed_f.is_finite()
        || parsed_f.fract() != 0.0
        || parsed_f < 0.0
        || (parsed_f as usize) >= bounds
    {
        return Ok(action_err("Invalid grade"));
    }
    let grade = parsed_f as i64;
    let description = form.trim_or_none("description");
    map_mutation_result(
        member_catalog::create_climb(
            state.db(),
            area_id,
            &climb_name,
            climb_type,
            grade,
            description.as_deref(),
        )
        .await,
        action_value,
    )
}

pub(super) async fn update_climb(state: &AppState, args: &[Value]) -> Result<Response, ApiError> {
    let climb_id = match parse_pos_i64_arg(args.first(), "Climb not found") {
        Ok(id) => id,
        Err(msg) => return Ok(action_err(msg)),
    };
    if get_climb_by_id(state.db(), climb_id).await?.is_none() {
        return Ok(action_err("Climb not found"));
    }
    let form = match FormFields::from_arg(args.get(1)) {
        Ok(f) => f,
        Err(msg) => return Ok(action_err(msg)),
    };
    let description = form.trim_or_none("description");
    map_mutation_result(
        update_climb_description(state.db(), climb_id, description.as_deref()).await,
        |()| action_ok(),
    )
}
