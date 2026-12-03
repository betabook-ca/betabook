//! Pure domain logic, validation, grade tables, password hashing, and SEO
//! helpers shared across native tests and the Cloudflare Worker.

pub mod analytics_layout;
pub mod climb_lists;
pub mod display_name;
pub mod email_template;
pub mod goals;
pub mod grades;
pub mod journal_photos;
pub mod markdown;
pub mod password;
pub mod profile_photo;
pub mod profile_share;
pub mod public_catalog;
pub mod security_headers;
pub mod sends;
pub mod seo;
pub mod site;
pub mod slug;
pub mod terms;
pub mod trips;
pub mod web_push;
pub mod year_review;

#[cfg(feature = "api-spec")]
pub mod wire;
