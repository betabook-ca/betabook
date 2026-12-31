//! The daily emails: new companion tags for the friends who were tagged, and
//! waiting change requests for the admins who can review them.
use std::time::Duration;

use betabook_db::moderation::{ReviewDigest, review_digests};
use betabook_db::tag_emails::{NewTag, TaggedIn, pending_tag_digests, settle_tag_digest};
use betabook_domain::email_template::EmailLink;
use time::{Date, format_description::well_known::Iso8601};
use worker::{Delay, Env};

use super::encode_segment;
use crate::auth::email::Mailer;
use crate::mail::MailError;

/// Email providers limit requests per second, so sends are spaced out.
const SEND_INTERVAL: Duration = Duration::from_millis(600);
/// A longer list says how many more there are.
const MAX_LISTED_TAGS: usize = 10;

/// Sends both digests. One failed email never stops the others, but it fails
/// the run so the cron history shows it. An unsent tag stays queued for the
/// next day, unless the address can no longer receive email.
pub async fn run(env: &Env, now_ms: i64) -> Result<(), String> {
    let db = betabook_db::d1::D1Db::new(env.d1("DB").map_err(|e| e.to_string())?);
    let mailer = Mailer::from_env(env).map_err(|_| "Email is not configured".to_owned())?;
    let mut failures = 0;
    match review_digests(&db).await {
        Ok(digests) => {
            for digest in digests {
                match send_review_digest(&mailer, &digest, now_ms).await {
                    Ok(()) | Err(MailError::RecipientSuppressed) => {}
                    Err(error) => {
                        crate::observability::background_error("review_digest_email", error);
                        failures += 1;
                    }
                }
                Delay::from(SEND_INTERVAL).await;
            }
        }
        Err(error) => {
            crate::observability::background_error("review_digest_email", error);
            failures += 1;
        }
    }
    for digest in pending_tag_digests(&db).await.map_err(|e| e.to_string())? {
        if !digest.tags.is_empty() {
            let sent = send_tag_digest(&mailer, &digest.email, &digest.tags).await;
            Delay::from(SEND_INTERVAL).await;
            match sent {
                Ok(()) | Err(MailError::RecipientSuppressed) => {}
                Err(error) => {
                    crate::observability::background_error("tag_digest_email", error);
                    failures += 1;
                    continue;
                }
            }
        }
        settle_tag_digest(&db, &digest, now_ms)
            .await
            .map_err(|e| e.to_string())?;
    }
    if failures > 0 {
        return Err(format!("{failures} daily emails failed"));
    }
    Ok(())
}

async fn send_review_digest(
    mailer: &Mailer<'_>,
    digest: &ReviewDigest,
    now_ms: i64,
) -> Result<(), MailError> {
    let waiting = digest.waiting;
    let title = if waiting == 1 {
        "1 change request to review".to_owned()
    } else {
        format!("{waiting} change requests to review")
    };
    let days = (now_ms - digest.oldest_requested_at) / 86_400_000;
    let age = match days {
        ..=0 => "in the last day".to_owned(),
        1 => "yesterday".to_owned(),
        _ => format!("{days} days ago"),
    };
    let sentence = if waiting == 1 {
        format!("A change request is waiting for your review. It came in {age}.")
    } else {
        format!("{waiting} change requests are waiting for your review. The oldest came in {age}.")
    };
    let review_url = mailer.link("/admin/requests");
    let settings_url = mailer.link("/account#notifications");
    let text = format!("{sentence}\n\n{review_url}\n\n{}", opt_out(&settings_url));
    let links = [
        EmailLink {
            href: &review_url,
            label: "Review requests",
        },
        settings_link(&settings_url),
    ];
    mailer
        .deliver(&digest.email, &title, &title, &text, &links, false)
        .await
}

async fn send_tag_digest(mailer: &Mailer<'_>, to: &str, tags: &[NewTag]) -> Result<(), MailError> {
    let title = tag_title(tags);
    let listed: Vec<_> = tags
        .iter()
        .take(MAX_LISTED_TAGS)
        .map(|tag| {
            let (sentence, path, label) = describe_tag(tag);
            (sentence, mailer.link(&path), label)
        })
        .collect();
    let mut paragraphs: Vec<String> = listed
        .iter()
        .map(|(sentence, href, _)| format!("{sentence}\n{href}"))
        .collect();
    if tags.len() > MAX_LISTED_TAGS {
        paragraphs.push(format!("And {} more.", tags.len() - MAX_LISTED_TAGS));
    }
    paragraphs.push("You can remove your tag there.".to_owned());
    let settings_url = mailer.link("/account#notifications");
    paragraphs.push(opt_out(&settings_url));
    let mut links: Vec<_> = listed
        .iter()
        .map(|(_, href, label)| EmailLink { href, label })
        .collect();
    links.push(settings_link(&settings_url));
    mailer
        .deliver(to, &title, &title, &paragraphs.join("\n\n"), &links, false)
        .await
}

fn opt_out(settings_url: &str) -> String {
    format!("To stop these emails, turn them off in your notification settings:\n{settings_url}")
}

fn settings_link(href: &str) -> EmailLink<'_> {
    EmailLink {
        href,
        label: "Manage email notifications",
    }
}

fn single_line(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn tag_title(tags: &[NewTag]) -> String {
    match tags {
        [first, rest @ ..] if rest.iter().all(|tag| tag.author_id == first.author_id) => {
            format!("{} tagged you on Betabook", single_line(&first.author_name))
        }
        _ => "Friends tagged you on Betabook".to_owned(),
    }
}

/// The sentence, path and button label for one tag.
fn describe_tag(tag: &NewTag) -> (String, String, &'static str) {
    let author = single_line(&tag.author_name);
    let profile = format!("/users/{}", encode_segment(&tag.author_id));
    match &tag.tagged_in {
        TaggedIn::Journal { date, entries } => {
            let what = if *entries == 1 {
                "a journal entry".to_owned()
            } else {
                format!("{entries} journal entries")
            };
            (
                format!("{author} tagged you in {what} from {}.", long_date(date)),
                format!("{profile}/journal?date={date}"),
                "View journal",
            )
        }
        TaggedIn::Trip { id, name } => (
            format!("{author} tagged you in a trip: {}.", single_line(name)),
            format!("{profile}/trips/{id}"),
            "View trip",
        ),
    }
}

/// `2026-12-28` as "December 28, 2026".
fn long_date(iso: &str) -> String {
    Date::parse(iso, &Iso8601::DATE).map_or_else(
        |_| iso.to_owned(),
        |date| format!("{} {}, {}", date.month(), date.day(), date.year()),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tag(author: &str, tagged_in: TaggedIn) -> NewTag {
        NewTag {
            author_id: author.to_lowercase(),
            author_name: author.to_owned(),
            tagged_in,
        }
    }

    #[test]
    fn tags_name_the_author_and_link_to_what_they_tagged() {
        let journal = |entries| TaggedIn::Journal {
            date: "2026-12-08".to_owned(),
            entries,
        };
        let one = tag("Robin", journal(1));
        assert_eq!(
            describe_tag(&one),
            (
                "Robin tagged you in a journal entry from December 8, 2026.".to_owned(),
                "/users/robin/journal?date=2026-12-08".to_owned(),
                "View journal"
            )
        );
        let trip = tag(
            "Sasha",
            TaggedIn::Trip {
                id: 7,
                name: "Long\nweekend".to_owned(),
            },
        );
        assert_eq!(
            describe_tag(&trip),
            (
                "Sasha tagged you in a trip: Long weekend.".to_owned(),
                "/users/sasha/trips/7".to_owned(),
                "View trip"
            )
        );
        assert!(
            describe_tag(&tag("Robin", journal(3)))
                .0
                .contains("3 journal entries")
        );
        assert_eq!(
            tag_title(std::slice::from_ref(&one)),
            "Robin tagged you on Betabook"
        );
        assert_eq!(tag_title(&[one, trip]), "Friends tagged you on Betabook");
    }
}
