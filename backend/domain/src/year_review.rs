//! The year-in-review calendar: which year the recap shows, when the banner
//! and journal card promote it, and when a share link stops working. The SPA
//! builds the recap itself from the rows the Worker returns.

use crate::seo::OgImage;

/// The share preview for every year-in-review link. It names no climber or
/// numbers, so a dead link's cached preview reveals nothing.
pub const OG_IMAGE: OgImage = OgImage {
    path: "/og/year-in-review.png",
    alt: "My climbing year in review, on Betabook.",
};

/// The recap is promoted from Dec 1 to Jan 14.
const WINDOW_END_DAY: u32 = 14;
/// Before this month, the recap is still last year's.
const ROLLOVER_MONTH: u32 = 3;
/// The earliest year a recap or link may name.
pub const FIRST_YEAR: i32 = 1950;

fn parts(today: &str) -> Option<(i32, u32, u32)> {
    if today.len() != 10 || today.as_bytes()[4] != b'-' || today.as_bytes()[7] != b'-' {
        return None;
    }
    let year = today.get(..4)?.parse().ok()?;
    let month = today
        .get(5..7)?
        .parse()
        .ok()
        .filter(|m| (1..=12).contains(m))?;
    let day = today
        .get(8..)?
        .parse()
        .ok()
        .filter(|d| (1..=31).contains(d))?;
    Some((year, month, day))
}

/// The one year the recap page shows on `today` (a civil `YYYY-MM-DD`): last
/// year until the end of February, this year from March 1.
pub fn recap_year(today: &str) -> Option<i32> {
    let (year, month, _) = parts(today)?;
    Some(if month < ROLLOVER_MONTH {
        year - 1
    } else {
        year
    })
}

/// The year the banner and journal card point to on `today`, or `None`
/// outside Dec 1 – Jan 14. `always_open` (`YEAR_REVIEW_ALWAYS_OPEN`, for
/// local testing) opens the window every day on the year the page shows.
pub fn promoted_year(today: &str, always_open: bool) -> Option<i32> {
    let (year, month, day) = parts(today)?;
    if always_open {
        return recap_year(today);
    }
    match (month, day) {
        (12, _) => Some(year),
        (1, day) if day <= WINDOW_END_DAY => Some(year - 1),
        _ => None,
    }
}

/// A year named in a URL or an action, from `FIRST_YEAR` to `latest`.
pub fn parse_year(raw: &str, latest: i32) -> Option<i32> {
    if raw.len() != 4 || !raw.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    raw.parse()
        .ok()
        .filter(|year| (FIRST_YEAR..=latest).contains(year))
}

/// When a year's link stops at the latest: March 1 UTC of the next year,
/// when the page moves on to that year. A string, because D1 can bind a
/// number as a real and "2027.0-03-01" is not a date.
pub fn link_rollover(year: i32) -> String {
    format!("{}-03-01", year + 1)
}

/// The dismissal id for one year's banner, stored with feature announcements.
pub fn banner_feature_id(year: i32) -> String {
    format!("year-in-review-{year}")
}

/// Whether `feature_id` is a year banner's dismissal id.
pub fn is_banner_feature_id(feature_id: &str) -> bool {
    feature_id
        .strip_prefix("year-in-review-")
        .and_then(|year| parse_year(year, 9999))
        .is_some()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shows_last_year_until_march() {
        assert_eq!(recap_year("2027-01-10"), Some(2026));
        assert_eq!(recap_year("2027-02-28"), Some(2026));
        assert_eq!(recap_year("2027-03-01"), Some(2027));
        assert_eq!(recap_year("2026-12-31"), Some(2026));
        assert_eq!(recap_year("2026-13-01"), None);
        assert_eq!(recap_year("not a date"), None);
    }

    #[test]
    fn promotes_dec_1_to_jan_14() {
        assert_eq!(promoted_year("2026-11-30", false), None);
        assert_eq!(promoted_year("2026-12-01", false), Some(2026));
        assert_eq!(promoted_year("2027-01-14", false), Some(2026));
        assert_eq!(promoted_year("2027-01-15", false), None);
        assert_eq!(promoted_year("2026-06-01", true), Some(2026));
        assert_eq!(promoted_year("2027-02-01", true), Some(2026));
    }

    #[test]
    fn parses_years_and_banner_ids() {
        assert_eq!(parse_year("2026", 2026), Some(2026));
        assert_eq!(parse_year("2027", 2026), None);
        assert_eq!(parse_year("1949", 2026), None);
        assert_eq!(parse_year("26", 2026), None);
        assert_eq!(link_rollover(2026), "2027-03-01");
        assert!(is_banner_feature_id(&banner_feature_id(2026)));
        assert!(!is_banner_feature_id("year-in-review-x"));
        assert!(!is_banner_feature_id("analytics-customize"));
    }
}
