pub mod actions;
pub mod avatars;
pub mod catalog_export;
pub(crate) mod catalog_payloads;
pub mod climb_lists;
pub mod email_digests;
pub mod entry_pages;
pub mod goal_refresh;
pub mod goals;
pub mod import_sources;
pub mod imports;
pub mod journal_photos;
pub mod member_pages;
pub(crate) mod member_payloads;
pub mod member_search;
pub mod moderation;
pub mod profile_analytics;
pub(crate) mod profile_payloads;
pub(crate) mod progress_payloads;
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
pub mod year_review;

/// Percent-encode one segment using RFC 3986's unreserved characters.
fn encode_segment(segment: &str) -> percent_encoding::PercentEncode<'_> {
    const SET: &percent_encoding::AsciiSet = &percent_encoding::NON_ALPHANUMERIC
        .remove(b'-')
        .remove(b'.')
        .remove(b'_')
        .remove(b'~');
    percent_encoding::utf8_percent_encode(segment, SET)
}

/// JSON action IDs may be encoded as integral floats by JavaScript clients.
fn positive_id(value: &serde_json::Value) -> Option<i64> {
    let n = value.as_f64()?;
    (n.fract() == 0.0)
        .then_some(n as i64)
        .and_then(betabook_domain::public_catalog::positive_id)
}
