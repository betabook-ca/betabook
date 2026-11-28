#![expect(
    clippy::expect_used,
    reason = "fixture helpers fail the test that calls them"
)]

use super::{migrated_db, run_async};
use betabook_db::DbExecutor;
use betabook_db::feed::{FEED_PAGE_SIZE, get_feed_page};
use betabook_db::journal::{
    JournalFilter, create_journal_entry_with_sync, delete_journal_entry_with_sync,
    get_journal_page, update_journal_entry_with_sync,
};
use betabook_db::journal_photos::{
    NewPhoto, UploadRefusal, insert_unattached, read_photo_selection, reserve_upload,
    sweep_unattached,
};
use betabook_db::sends::MutationError;
use betabook_db::sqlite::SqliteDb;
use betabook_domain::grades::{ClimbType, GradePreferences};
use betabook_domain::journal_photos::MAX_JOURNAL_PHOTO_UPLOADS_PER_MONTH;
use betabook_domain::sends::{validate_journal_input, validate_send_input};

async fn seed(db: &SqliteDb) {
    for sql in [
        "INSERT INTO areas (id,name) VALUES (1,'Area')",
        "INSERT INTO climbs (id,area_id,name,type,grade) VALUES (1,1,'Project','boulder',5),(2,1,'Other','boulder',5)",
        "INSERT INTO user (id,name,email,email_verified,journal_visibility) VALUES
         ('owner','Owner','o@example.test',1,'friends'),
         ('friend','Friend','f@example.test',1,'friends'),
         ('stranger','Stranger','s@example.test',1,'friends'),
         ('unverified','Unverified','u@example.test',0,'friends')",
        "INSERT INTO friendships (user_id,friend_id,status,requested_by) VALUES ('friend','owner','accepted','owner')",
    ] {
        db.execute(sql, &[]).await.expect("seed");
    }
}

async fn upload(
    db: &SqliteDb,
    user: &str,
    key: &str,
    bytes: i64,
    now: i64,
) -> Result<i64, UploadRefusal> {
    insert_unattached(
        db,
        &NewPhoto {
            user_id: user,
            key,
            width: 1600,
            height: 1200,
            bytes,
            now_ms: now,
        },
    )
    .await
    .expect("insert query")
}

async fn session(
    db: &SqliteDb,
    user: &str,
    date: &str,
    photos: Option<&[i64]>,
) -> Result<(), MutationError> {
    let input = validate_journal_input(
        Some("session"),
        Some("1"),
        None,
        Some(date),
        Some("Worked the crux"),
        &[],
        "2026-11-26",
    )
    .expect("valid session");
    create_journal_entry_with_sync(db, user, &input, None, false, None, photos, 1).await
}

async fn page(db: &SqliteDb, owner: &str, viewer: &str) -> Vec<betabook_db::journal::JournalEntry> {
    get_journal_page(db, owner, Some(viewer), &JournalFilter::default(), None, 20)
        .await
        .expect("journal page")
        .entries
}

async fn queued(db: &SqliteDb) -> Vec<String> {
    db.query_all(
        "SELECT object_key AS k FROM r2_pending_deletes ORDER BY object_key",
        &[],
    )
    .await
    .expect("queue")
    .iter()
    .map(|r| r.get_string("k").expect("key"))
    .collect()
}

fn validation(result: Result<(), MutationError>) -> String {
    match result {
        Err(MutationError::Validation(message)) => message,
        Err(MutationError::Db(err)) => panic!("expected a validation error, got {err}"),
        Ok(()) => panic!("expected the save to be refused"),
    }
}

#[test]
fn uploads_are_refused_past_each_account_limit() {
    let db = migrated_db();
    run_async(async {
        seed(&db).await;
        assert_eq!(
            upload(&db, "unverified", "unverified/a.webp", 10, 1).await,
            Err(UploadRefusal::Unverified)
        );
        assert!(upload(&db, "owner", "owner/a.webp", 10, 1).await.is_ok());

        db.execute(
            "UPDATE user SET photo_uploads_blocked=1 WHERE id='owner'",
            &[],
        )
        .await
        .expect("block");
        assert_eq!(
            upload(&db, "owner", "owner/b.webp", 10, 1).await,
            Err(UploadRefusal::Blocked)
        );
        db.execute(
            "UPDATE user SET photo_uploads_blocked=0 WHERE id='owner'",
            &[],
        )
        .await
        .expect("unblock");

        assert_eq!(
            upload(&db, "owner", "owner/big.webp", 100 * 1024 * 1024, 1).await,
            Err(UploadRefusal::AccountStorage)
        );
        assert!(
            upload(&db, "friend", "friend/a.webp", 99 * 1024 * 1024, 1)
                .await
                .is_ok()
        );
        db.execute(
            "INSERT INTO journal_photos (user_id,object_key,width,height,bytes) VALUES ('stranger','stranger/fill.webp',1,1,9663676416)",
            &[],
        )
        .await
        .expect("fill the bucket");
        assert_eq!(
            upload(&db, "owner", "owner/c.webp", 10, 1).await,
            Err(UploadRefusal::StoragePaused)
        );
        let stored: i64 = db
            .query_one(
                "SELECT count(*) AS n FROM journal_photos WHERE user_id='owner'",
                &[],
            )
            .await
            .expect("count")
            .expect("row")
            .get_i64("n")
            .expect("n");
        assert_eq!(stored, 1, "refused uploads store nothing");

        for used in 1..=MAX_JOURNAL_PHOTO_UPLOADS_PER_MONTH {
            assert_eq!(
                reserve_upload(&db, "owner", "2026-11")
                    .await
                    .expect("reserve"),
                Some(used)
            );
        }
        assert_eq!(
            reserve_upload(&db, "owner", "2026-11")
                .await
                .expect("spent"),
            None
        );
        assert_eq!(
            reserve_upload(&db, "owner", "2026-12")
                .await
                .expect("new month"),
            Some(1)
        );
    });
}

#[test]
fn a_save_attaches_its_own_photos_in_order_and_nothing_else() {
    let db = migrated_db();
    run_async(async {
        seed(&db).await;
        let a = upload(&db, "owner", "owner/a.webp", 10, 1)
            .await
            .expect("a");
        let b = upload(&db, "owner", "owner/b.webp", 10, 1)
            .await
            .expect("b");
        let theirs = upload(&db, "friend", "friend/x.webp", 10, 1)
            .await
            .expect("x");

        assert_eq!(
            validation(session(&db, "owner", "2026-11-01", Some(&[a, theirs])).await),
            "A photo is no longer available. Add it again, then save."
        );
        assert!(
            page(&db, "owner", "owner").await.is_empty(),
            "a refused save writes nothing"
        );

        session(&db, "owner", "2026-11-01", Some(&[b, a]))
            .await
            .expect("save");
        let entries = page(&db, "owner", "owner").await;
        let photo_ids: Vec<i64> = entries[0].photos.iter().map(|p| p.id).collect();
        assert_eq!(photo_ids, vec![b, a]);
        assert_eq!(entries[0].photos[0].key, "owner/b.webp");

        assert_eq!(
            validation(session(&db, "owner", "2026-11-02", Some(&[a])).await),
            "A photo is no longer available. Add it again, then save.",
            "a photo already on another entry can't move"
        );

        assert!(read_photo_selection(true, &["1", "2", "3", "4", "5"]).is_err());
        assert!(read_photo_selection(true, &["1", "1"]).is_err());
        assert_eq!(read_photo_selection(false, &["1"]), Ok(None));

        let entry_id = entries[0].id;
        let extra: Vec<i64> = {
            let mut ids = Vec::new();
            for key in ["owner/c.webp", "owner/d.webp", "owner/e.webp"] {
                ids.push(upload(&db, "owner", key, 10, 1).await.expect("extra"));
            }
            ids
        };
        let full = db
            .execute(
                "UPDATE journal_photos SET entry_id=? WHERE id IN (?,?,?)",
                &[
                    entry_id.into(),
                    extra[0].into(),
                    extra[1].into(),
                    extra[2].into(),
                ],
            )
            .await;
        assert!(
            full.is_err_and(|e| e.to_string().contains("journal photo: entry is full")),
            "the trigger caps an entry at four photos"
        );
    });
}

#[test]
fn removing_or_deleting_queues_objects_and_the_sweep_takes_strays() {
    let db = migrated_db();
    run_async(async {
        seed(&db).await;
        let a = upload(&db, "owner", "owner/a.webp", 10, 1)
            .await
            .expect("a");
        let b = upload(&db, "owner", "owner/b.webp", 10, 1)
            .await
            .expect("b");
        session(&db, "owner", "2026-11-01", Some(&[a, b]))
            .await
            .expect("save");
        let entry = page(&db, "owner", "owner").await.remove(0);

        let input = validate_journal_input(
            Some("session"),
            Some("1"),
            None,
            Some("2026-11-01"),
            Some("Edited"),
            &[],
            "2026-11-26",
        )
        .expect("valid edit");
        update_journal_entry_with_sync(&db, "owner", entry.id, &input, false, None, None, 2)
            .await
            .expect("edit without photosChanged");
        assert_eq!(page(&db, "owner", "owner").await[0].photos.len(), 2);

        update_journal_entry_with_sync(&db, "owner", entry.id, &input, false, None, Some(&[b]), 3)
            .await
            .expect("remove a");
        assert_eq!(queued(&db).await, vec!["owner/a.webp"]);
        assert_eq!(page(&db, "owner", "owner").await[0].photos[0].id, b);

        delete_journal_entry_with_sync(&db, "owner", entry.id)
            .await
            .expect("delete entry");
        assert_eq!(queued(&db).await, vec!["owner/a.webp", "owner/b.webp"]);

        upload(&db, "owner", "owner/old.webp", 10, 1_000)
            .await
            .expect("old");
        upload(&db, "owner", "owner/new.webp", 10, 90_000)
            .await
            .expect("new");
        assert_eq!(sweep_unattached(&db, 50_000).await.expect("sweep"), 1);
        assert!(queued(&db).await.contains(&"owner/old.webp".to_string()));

        db.execute("DELETE FROM user WHERE id='owner'", &[])
            .await
            .expect("delete account");
        assert!(queued(&db).await.contains(&"owner/new.webp".to_string()));
    });
}

#[test]
fn readers_see_photos_only_where_they_see_the_entry_text() {
    let db = migrated_db();
    run_async(async {
        seed(&db).await;
        let session_photo = upload(&db, "owner", "owner/s.webp", 10, 1)
            .await
            .expect("s");
        session(&db, "owner", "2026-11-01", Some(&[session_photo]))
            .await
            .expect("session");

        let ascent_photo = upload(&db, "owner", "owner/a.webp", 10, 1)
            .await
            .expect("a");
        let ascent = validate_journal_input(
            Some("session"),
            Some("2"),
            Some("true"),
            Some("2026-11-02"),
            Some("Sent it"),
            &[],
            "2026-11-26",
        )
        .expect("valid ascent");
        let send = validate_send_input(
            ClimbType::Boulder,
            Some("redpoint"),
            Some("2026-11-02"),
            Some("Sent it"),
            None,
            Some("5"),
            Some("solid"),
            None,
            "2026-11-26",
        )
        .expect("valid send");
        create_journal_entry_with_sync(
            &db,
            "owner",
            &ascent,
            Some(&send),
            true,
            None,
            Some(&[ascent_photo]),
            1,
        )
        .await
        .expect("ascent");

        let for_friend = page(&db, "owner", "friend").await;
        assert_eq!(for_friend.len(), 2);
        assert!(for_friend.iter().all(|e| e.photos.len() == 1));
        assert!(page(&db, "owner", "stranger").await.is_empty());

        let feed = get_feed_page(
            &db,
            "friend",
            "all",
            None,
            FEED_PAGE_SIZE,
            GradePreferences::default(),
        )
        .await
        .expect("feed");
        let photo_ids: Vec<i64> = feed
            .days
            .iter()
            .flat_map(|d| d.activities.iter())
            .flat_map(|a| a.photos.iter().map(|p| p.id))
            .collect();
        assert_eq!(photo_ids.len(), 2);
        assert!(photo_ids.contains(&session_photo) && photo_ids.contains(&ascent_photo));

        db.execute(
            "UPDATE user SET send_comment_visibility='private' WHERE id='owner'",
            &[],
        )
        .await
        .expect("narrow commentary");
        let narrowed = page(&db, "owner", "friend").await;
        let ascent_entry = narrowed
            .iter()
            .find(|e| e.is_ascent)
            .expect("ascent still listed");
        assert!(
            ascent_entry.photos.is_empty(),
            "an ascent's photos follow its commentary"
        );
        let other = narrowed.iter().find(|e| !e.is_ascent).expect("session");
        assert_eq!(other.photos.len(), 1);
        assert_eq!(
            page(&db, "owner", "owner")
                .await
                .iter()
                .map(|e| e.photos.len())
                .sum::<usize>(),
            2
        );

        let feed = get_feed_page(
            &db,
            "friend",
            "all",
            None,
            FEED_PAGE_SIZE,
            GradePreferences::default(),
        )
        .await
        .expect("narrowed feed");
        let photo_ids: Vec<i64> = feed
            .days
            .iter()
            .flat_map(|d| d.activities.iter())
            .flat_map(|a| a.photos.iter().map(|p| p.id))
            .collect();
        assert_eq!(photo_ids, vec![session_photo]);
        assert!(
            !serde_json::to_string(&feed)
                .expect("json")
                .contains("owner/"),
            "keys never serialize"
        );
    });
}
