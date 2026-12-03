use axum::response::Response;
use betabook_db::{DbError, goal_achievements};
use serde_json::Value;

use super::actions::{action_err, action_ok};
use crate::state::{ApiError, AppState, now_iso_from_ms};
use worker::js_sys::{
    self, Array, Date, Function,
    Intl::{
        DateTimeFormat, DateTimeFormatOptions, DateTimeFormatPart, DateTimeFormatPartType,
        DayFormat, MonthFormat, YearFormat,
    },
    Reflect,
};
use worker::wasm_bindgen::{JsCast, JsValue};

/// Resolve one instant in the goal's IANA timezone using the Worker's ICU data.
pub(crate) fn today(timezone: &str, now_ms: i64) -> Result<String, DbError> {
    let invalid_zone = || DbError::Query("Invalid timezone".to_owned());
    let options = DateTimeFormatOptions::new();
    options.set_time_zone(timezone);
    options.set_year(YearFormat::Numeric);
    options.set_month(MonthFormat::TwoDigit);
    options.set_day(DayFormat::TwoDigit);

    // The typed js-sys constructor does not catch the RangeError for an
    // unrecognized user-supplied timezone. Reflect::construct does.
    let intl = Reflect::get(&js_sys::global(), &"Intl".into()).map_err(|_| invalid_zone())?;
    let constructor: Function = Reflect::get(&intl, &"DateTimeFormat".into())
        .map_err(|_| invalid_zone())?
        .dyn_into()
        .map_err(|_| invalid_zone())?;
    let formatter: DateTimeFormat =
        Reflect::construct(&constructor, &Array::of2(&"en-CA".into(), &options))
            .map_err(|_| invalid_zone())?
            .unchecked_into();
    let parts = formatter.format_to_parts(&Date::new(&JsValue::from_f64(now_ms as f64)));
    let mut date = [String::new(), String::new(), String::new()];
    for part in parts {
        let part: DateTimeFormatPart = part.unchecked_into();
        let index = match part.type_() {
            DateTimeFormatPartType::Year => 0,
            DateTimeFormatPartType::Month => 1,
            DateTimeFormatPartType::Day => 2,
            _ => continue,
        };
        date[index] = part.value().into();
    }
    Ok(date.join("-"))
}

/// How far `timezone`'s wall clock runs ahead of UTC at `now_ms`, in ms
/// (negative west of Greenwich), read from the Worker's ICU data like `today`.
pub(crate) fn utc_offset_ms(timezone: &str, now_ms: i64) -> Result<i64, DbError> {
    let invalid_zone = || DbError::Query("Invalid timezone".to_owned());
    let options = js_sys::Object::new();
    for (key, value) in [
        ("timeZone", timezone),
        ("year", "numeric"),
        ("month", "numeric"),
        ("day", "numeric"),
        ("hour", "numeric"),
        ("minute", "numeric"),
        ("hourCycle", "h23"),
    ] {
        Reflect::set(&options, &key.into(), &value.into()).map_err(|_| invalid_zone())?;
    }
    let intl = Reflect::get(&js_sys::global(), &"Intl".into()).map_err(|_| invalid_zone())?;
    let constructor: Function = Reflect::get(&intl, &"DateTimeFormat".into())
        .map_err(|_| invalid_zone())?
        .dyn_into()
        .map_err(|_| invalid_zone())?;
    let formatter: DateTimeFormat =
        Reflect::construct(&constructor, &Array::of2(&"en-CA".into(), &options))
            .map_err(|_| invalid_zone())?
            .unchecked_into();
    let parts = formatter.format_to_parts(&Date::new(&JsValue::from_f64(now_ms as f64)));
    let mut wall = [0_i64; 5];
    for part in parts {
        let part: DateTimeFormatPart = part.unchecked_into();
        let index = match part.type_() {
            DateTimeFormatPartType::Year => 0,
            DateTimeFormatPartType::Month => 1,
            DateTimeFormatPartType::Day => 2,
            DateTimeFormatPartType::Hour => 3,
            DateTimeFormatPartType::Minute => 4,
            _ => continue,
        };
        wall[index] = String::from(part.value())
            .parse()
            .map_err(|_| invalid_zone())?;
    }
    let month = time::Month::try_from(u8::try_from(wall[1]).map_err(|_| invalid_zone())?)
        .map_err(|_| invalid_zone())?;
    let day = u8::try_from(wall[2]).map_err(|_| invalid_zone())?;
    let date = time::Date::from_calendar_date(
        i32::try_from(wall[0]).map_err(|_| invalid_zone())?,
        month,
        day,
    )
    .map_err(|_| invalid_zone())?;
    let local_ms = date.midnight().assume_utc().unix_timestamp() * 1000
        + wall[3] * 3_600_000
        + wall[4] * 60_000;
    // The wall clock has no seconds, so round to the nearest minute.
    let offset = local_ms - now_ms;
    Ok((offset as f64 / 60_000.0).round() as i64 * 60_000)
}

/// Refresh after the response. A failed projection leaves the committed
/// journal/write intact; the next relevant owner write or Goals visit retries.
pub(super) fn schedule(state: &AppState, owner: &str) {
    let background = state.clone();
    let owner = owner.to_owned();
    state.ctx().wait_until(async move {
        let now = background.now_ms();
        let result =
            goal_achievements::refresh(background.db(), &owner, &now_iso_from_ms(now), &|zone| {
                today(zone, now)
            })
            .await;
        if let Err(error) = result {
            crate::observability::background_error("goal_refresh", error);
        }
    });
}

pub(super) async fn acknowledge(
    state: &AppState,
    session: &betabook_db::auth::AuthSession,
    keys: Option<&Value>,
) -> Result<Response, ApiError> {
    let Some(keys) = goal_achievements::AchievementKey::parse_many(keys) else {
        return Ok(action_err("Invalid achievements."));
    };
    goal_achievements::acknowledge(
        state.db(),
        &session.user.id,
        &keys,
        &now_iso_from_ms(state.now_ms()),
    )
    .await?;
    Ok(action_ok())
}
