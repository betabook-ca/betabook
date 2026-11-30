pub mod actions;
pub mod avatars;
pub mod catalog_export;
pub mod climb_lists;
pub mod entry_pages;
pub mod goal_refresh;
pub mod goals;
pub mod import_sources;
pub mod imports;
pub mod journal_photos;
pub mod member_pages;
pub mod member_search;
pub mod moderation;
pub mod profile_analytics;
pub(crate) mod profile_payloads;
pub mod projects;
pub mod public_catalog;
mod public_catalog_html;
mod public_search;
pub(crate) mod push;
pub mod send_alerts;
pub mod seo;
pub mod static_pages;
mod trip_album;
pub mod trips;
pub mod usage;

/// JSON action IDs may be encoded as integral floats by JavaScript clients.
fn positive_id(value: &serde_json::Value) -> Option<i64> {
    let n = value.as_f64()?;
    (n.fract() == 0.0 && (1.0..=9_007_199_254_740_991.0).contains(&n)).then_some(n as i64)
}
