use super::{migrated_db, run_async};
use betabook_db::{
    DbError, DbExecutor,
    moderation::{ReviewDigest, review, review_digests, submit},
    social::{EmailChoices, update_notification_emails},
    sqlite::SqliteDb,
    tag_emails::{NewTag, TaggedIn, pending_tag_digests, settle_tag_digest},
    trips::save,
};
use betabook_domain::trips::TripInput;
use serde_json::json;

const DAY: &str = "2026-12-28";

async fn tag_fixture(db: &SqliteDb) -> Result<(), DbError> {
    db.execute("INSERT INTO user(id,name,email,journal_visibility,trip_visibility) VALUES
        ('author','Robin','robin@example.test','friends','friends'),('friend','Sasha','sasha@example.test','friends','friends')",&[]).await?;
    db.execute("INSERT INTO friendships(user_id,friend_id,status,requested_by) VALUES('author','friend','accepted','author')",&[]).await?;
    db.execute("INSERT INTO journal_entries(id,user_id,kind,entry_date) VALUES(1,'author','training','2026-12-28'),(2,'author','training','2026-12-28'),(3,'author','training','2026-12-27')",&[]).await?;
    Ok(())
}

async fn tag_entry(db: &SqliteDb, entry: i64) -> Result<(), DbError> {
    let (sql, params) = betabook_db::sends::build_companion_insert_stmt(
        "author",
        &["friend".to_owned()],
        "?",
        Some(entry.into()),
    )?;
    db.execute(&sql, &params).await?;
    Ok(())
}

fn trip() -> Result<TripInput, DbError> {
    Ok(serde_json::from_value(
        json!({"name":"Weekend","startDate":"2026-12-26","endDate":"2026-12-28","companions":["friend"]}),
    )?)
}

#[test]
fn new_tags_are_emailed_once_and_grouped_by_journal_day() -> Result<(), DbError> {
    let db = migrated_db();
    run_async(async {
        tag_fixture(&db).await?;
        // A tag from before the feature, or from the previous Worker, is settled.
        db.execute("INSERT INTO journal_companions(entry_id,user_id,friendship_user_id,friendship_friend_id) VALUES(3,'friend','author','friend')",&[]).await?;
        assert!(pending_tag_digests(&db).await?.is_empty());

        tag_entry(&db, 1).await?;
        tag_entry(&db, 2).await?;
        let trip_id = save(&db, "author", None, &trip()?, 1).await.expect("trip");
        let digests = pending_tag_digests(&db).await?;
        assert_eq!(digests.len(), 1);
        assert_eq!(digests[0].email, "sasha@example.test");
        let robin = |tagged_in| NewTag {
            author_id: "author".to_owned(),
            author_name: "Robin".to_owned(),
            tagged_in,
        };
        assert_eq!(
            digests[0].tags,
            [
                robin(TaggedIn::Journal {
                    date: DAY.to_owned(),
                    entries: 2
                }),
                robin(TaggedIn::Trip {
                    id: trip_id,
                    name: "Weekend".to_owned()
                }),
            ]
        );

        // A tag added while the email is on its way waits for the next one.
        db.execute("DELETE FROM journal_companions WHERE entry_id=3", &[])
            .await?;
        tag_entry(&db, 3).await?;
        settle_tag_digest(&db, &digests[0], 5).await?;
        let next = pending_tag_digests(&db).await?;
        assert_eq!(next[0].tags.len(), 1);
        settle_tag_digest(&db, &next[0], 6).await?;

        // Saving again with the same friends tags no one new.
        save(&db, "author", Some(trip_id), &trip()?, 7)
            .await
            .expect("resave");
        tag_entry(&db, 1).await?;
        assert!(pending_tag_digests(&db).await?.is_empty());
        Ok(())
    })
}

#[test]
fn tags_the_recipient_muted_removed_or_cannot_open_are_settled_unsent() -> Result<(), DbError> {
    for change in [
        "UPDATE user SET email_companion_tags=0 WHERE id='friend'",
        "UPDATE user SET journal_visibility='private' WHERE id='author'",
        "UPDATE user SET is_private=1 WHERE id='author'",
        "UPDATE journal_companions SET suppressed=1",
    ] {
        let db = migrated_db();
        run_async(async {
            tag_fixture(&db).await?;
            tag_entry(&db, 1).await?;
            assert_eq!(pending_tag_digests(&db).await?[0].tags.len(), 1);
            db.execute(change, &[]).await?;
            let digests = pending_tag_digests(&db).await?;
            assert!(digests[0].tags.is_empty(), "{change}");
            settle_tag_digest(&db, &digests[0], 5).await?;
            assert!(pending_tag_digests(&db).await?.is_empty(), "{change}");
            Ok::<_, DbError>(())
        })?;
    }
    // A trip also needs its own audience.
    let db = migrated_db();
    run_async(async {
        tag_fixture(&db).await?;
        save(&db, "author", None, &trip()?, 1).await.expect("trip");
        assert_eq!(pending_tag_digests(&db).await?[0].tags.len(), 1);
        db.execute(
            "UPDATE user SET trip_visibility='private' WHERE id='author'",
            &[],
        )
        .await?;
        assert!(pending_tag_digests(&db).await?[0].tags.is_empty());
        Ok(())
    })
}

#[test]
fn review_digests_count_only_requests_that_need_that_admin() -> Result<(), DbError> {
    let db = migrated_db();
    run_async(async {
        db.execute("INSERT INTO user(id,name,email,role) VALUES('a','Alice','a@example.test','admin'),('b','Bob','b@example.test','admin'),('c','Cam','c@example.test','admin'),('m','Meg','m@example.test','user')",&[]).await?;
        db.execute(
            "INSERT INTO areas(id,name) VALUES(1,'First'),(2,'Second')",
            &[],
        )
        .await?;
        db.execute(
            "INSERT INTO climbs(id,name,type,grade,area_id) VALUES(4,'Source','boulder',1,1)",
            &[],
        )
        .await?;
        db.execute(
            "INSERT INTO admin_area_scopes(user_id,area_id) VALUES('a',1),('b',2)",
            &[],
        )
        .await?;
        assert!(review_digests(&db).await?.is_empty());
        submit(&db, "m", "climb_move", 4, json!({"newAreaId":2}), DAY)
            .await
            .expect("move");
        submit(&db, "m", "climb_delete", 4, json!({}), DAY)
            .await
            .expect("delete");
        db.execute("UPDATE change_requests SET requested_at=id*100", &[])
            .await?;
        let digest = |who: &str, waiting, oldest_requested_at| ReviewDigest {
            email: format!("{who}@example.test"),
            waiting,
            oldest_requested_at,
        };
        assert_eq!(
            review_digests(&db).await?,
            [digest("a", 2, 100), digest("b", 1, 100)]
        );
        // Alice's vote leaves the move waiting on Bob alone.
        assert!(
            review(&db, "a", 1, true, None, DAY)
                .await
                .expect("vote")
                .awaiting
        );
        assert_eq!(
            review_digests(&db).await?,
            [digest("a", 1, 200), digest("b", 1, 100)]
        );
        let muted = EmailChoices {
            change_requests: Some(false),
            ..Default::default()
        };
        update_notification_emails(&db, "a", muted, 3).await?;
        assert_eq!(review_digests(&db).await?, [digest("b", 1, 100)]);
        Ok(())
    })
}
