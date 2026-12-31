//! Companion tags waiting for the tagged friend's daily email.
use crate::content_access::{joined_audience, reader_joins};
use crate::{DbError, DbExecutor, DbParam};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TaggedIn {
    /// The author's journal on one day, however many entries carry the tag.
    Journal {
        date: String,
        entries: usize,
    },
    Trip {
        id: i64,
        name: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewTag {
    pub author_id: String,
    pub author_name: String,
    pub tagged_in: TaggedIn,
}

/// One recipient's waiting tags. `tags` holds what they may be told about and
/// is empty when nothing qualifies. The ids cover every waiting row, so
/// settling the digest also drops tags the recipient can't open or has muted.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TagDigest {
    pub recipient_id: String,
    pub email: String,
    pub tags: Vec<NewTag>,
    entry_ids: Vec<i64>,
    trip_ids: Vec<i64>,
}

/// Every condition is read at send time: the setting, the friendship, the tag
/// itself and whether the recipient can still open what they were tagged in.
/// A trip shows its tags only to readers of the owner's journal.
pub async fn pending_tag_digests<D: DbExecutor>(db: &D) -> Result<Vec<TagDigest>, DbError> {
    let journal = joined_audience("content_owner.journal_visibility", "tag.user_id");
    let trips = joined_audience("content_owner.trip_visibility", "tag.user_id");
    let entry_joins = reader_joins("j.user_id", "tag.user_id");
    let trip_joins = reader_joins("t.user_id", "tag.user_id");
    let notify = "tag.suppressed=0 AND recipient.email_companion_tags=1 AND reader_friend.user_id IS NOT NULL";
    let sql = format!(
        "SELECT recipient.id AS recipient, recipient.email, content_owner.id AS author, content_owner.name AS authorName,
                j.id AS item, j.entry_date AS day, NULL AS trip, ({notify} AND {journal}) AS notify
         FROM journal_companions tag
         JOIN user recipient ON recipient.id=tag.user_id
         JOIN journal_entries j ON j.id=tag.entry_id {entry_joins}
         WHERE tag.emailed_at IS NULL
         UNION ALL
         SELECT recipient.id, recipient.email, content_owner.id, content_owner.name,
                t.id, t.start_date, t.name, ({notify} AND {journal} AND {trips})
         FROM trip_companions tag
         JOIN user recipient ON recipient.id=tag.user_id
         JOIN trips t ON t.id=tag.trip_id {trip_joins}
         WHERE tag.emailed_at IS NULL
         ORDER BY recipient, day DESC, author, item"
    );
    let mut digests: Vec<TagDigest> = Vec::new();
    for row in db.query_all(&sql, &[]).await? {
        let recipient_id = row.get_string("recipient")?;
        if digests
            .last()
            .is_none_or(|digest| digest.recipient_id != recipient_id)
        {
            digests.push(TagDigest {
                recipient_id,
                email: row.get_string("email")?,
                tags: Vec::new(),
                entry_ids: Vec::new(),
                trip_ids: Vec::new(),
            });
        }
        let Some(digest) = digests.last_mut() else {
            continue;
        };
        let item = row.get_i64("item")?;
        let trip = row.get_opt_string("trip")?;
        if trip.is_some() {
            digest.trip_ids.push(item);
        } else {
            digest.entry_ids.push(item);
        }
        if !row.get_bool("notify")? {
            continue;
        }
        let author_id = row.get_string("author")?;
        let tagged_in = if let Some(name) = trip {
            TaggedIn::Trip { id: item, name }
        } else {
            let day = row.get_string("day")?;
            let same_day = digest
                .tags
                .iter_mut()
                .find_map(|tag| match &mut tag.tagged_in {
                    TaggedIn::Journal { date, entries }
                        if tag.author_id == author_id && *date == day =>
                    {
                        Some(entries)
                    }
                    _ => None,
                });
            if let Some(entries) = same_day {
                *entries += 1;
                continue;
            }
            TaggedIn::Journal {
                date: day,
                entries: 1,
            }
        };
        digest.tags.push(NewTag {
            author_id,
            author_name: row.get_string("authorName")?,
            tagged_in,
        });
    }
    Ok(digests)
}

/// Settles exactly the tags `digest` was built from. One added since then
/// waits for the next email.
pub async fn settle_tag_digest<D: DbExecutor>(
    db: &D,
    digest: &TagDigest,
    now_ms: i64,
) -> Result<(), DbError> {
    let settle = |table: &str, id: &str, ids: &[i64]| -> Result<(String, Vec<DbParam>), DbError> {
        Ok((
            format!(
                "UPDATE {table} SET emailed_at=? WHERE user_id=? AND emailed_at IS NULL
                 AND {id} IN (SELECT value FROM json_each(?))"
            ),
            vec![
                now_ms.into(),
                digest.recipient_id.as_str().into(),
                serde_json::to_string(ids)?.into(),
            ],
        ))
    };
    db.batch(vec![
        settle("journal_companions", "entry_id", &digest.entry_ids)?,
        settle("trip_companions", "trip_id", &digest.trip_ids)?,
    ])
    .await
}
