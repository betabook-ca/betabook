#![expect(
    clippy::expect_used,
    reason = "fixture helpers fail the test that calls them"
)]

use super::{migrated_db, run_async};
use betabook_db::DbExecutor;
use betabook_db::feed::{FEED_PAGE_SIZE, get_feed_page};
use betabook_db::journal::JournalEntryWrite;
use betabook_db::journal::{
    JournalFilter, create_journal_entry_with_sync, delete_journal_entry_with_sync,
    get_journal_page, update_journal_entry_with_sync,
};
use betabook_db::journal_photos::{
    NewPhoto, UploadRefusal, insert_unattached, read_photo_selection, reserve_upload,
    sweep_unattached,
};
use betabook_db::sends::{MutationError, get_sends_for_climb, get_sends_for_user_page};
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
    create_journal_entry_with_sync(
        db,
        None,
        JournalEntryWrite {
            user_id: user,
            input: &input,
            carries_send_fields: false,
            companions: None,
            photos,
            now_ms: 1,
        },
    )
    .await
}

async fn page(db: &SqliteDb, owner: &str, viewer: &str) -> Vec<betabook_db::journal::JournalEntry> {
    get_journal_page(db, owner, Some(viewer), &JournalFilter::default(), None, 20)
        .await
        .expect("journal page")
        .entries
}

async fn queued(db: &SqliteDb) -> Vec<String> {
    db.query_all(
        "SELECT object_key AS k FROM journal_photo_deletes ORDER BY object_key",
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

        assert_eq!(
            upload(&db, "owner", "owner/big.webp", 100 * 1024 * 1024, 1).await,
            Err(UploadRefusal::AccountStorage)
        );
        assert!(
            upload(&db, "friend", "friend/a.webp", 99 * 1024 * 1024, 1)
                .await
                .is_ok(),
            "one account's storage doesn't count against another's"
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
fn a_save_attaches_its_own_photos_and_nothing_else() {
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
        assert_eq!(photo_ids, vec![a, b], "photos show in upload order");
        assert_eq!(entries[0].photos[0].key, "owner/a.webp");

        assert_eq!(
            validation(session(&db, "owner", "2026-11-02", Some(&[a])).await),
            "A photo is no longer available. Add it again, then save.",
            "a photo already on another entry can't move"
        );

        assert!(read_photo_selection(true, &["1", "2", "3", "4", "5"]).is_err());
        assert!(read_photo_selection(true, &["1", "1"]).is_err());
        assert_eq!(read_photo_selection(false, &["1"]), Ok(None));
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
        update_journal_entry_with_sync(
            &db,
            entry.id,
            JournalEntryWrite {
                user_id: "owner",
                input: &input,
                carries_send_fields: false,
                companions: None,
                photos: None,
                now_ms: 2,
            },
        )
        .await
        .expect("edit without photosChanged");
        assert_eq!(page(&db, "owner", "owner").await[0].photos.len(), 2);

        update_journal_entry_with_sync(
            &db,
            entry.id,
            JournalEntryWrite {
                user_id: "owner",
                input: &input,
                carries_send_fields: false,
                companions: None,
                photos: Some(&[b]),
                now_ms: 3,
            },
        )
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
            Some(&send),
            JournalEntryWrite {
                user_id: "owner",
                input: &ascent,
                carries_send_fields: true,
                companions: None,
                photos: Some(&[ascent_photo]),
                now_ms: 1,
            },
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

async fn send_with_photo(db: &SqliteDb, user: &str, key: &str) -> i64 {
    let photo = upload(db, user, key, 10, 1).await.expect("upload");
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
        db,
        Some(&send),
        JournalEntryWrite {
            user_id: user,
            input: &ascent,
            carries_send_fields: true,
            companions: None,
            photos: Some(&[photo]),
            now_ms: 1,
        },
    )
    .await
    .expect("ascent");
    photo
}

async fn climb_send_photos(db: &SqliteDb, viewer: Option<&str>) -> Vec<(Option<String>, Vec<i64>)> {
    let mut rows: Vec<_> = get_sends_for_climb(db, 2, 0, 10, viewer)
        .await
        .expect("climb sends")
        .sends
        .into_iter()
        .map(|s| (s.user_id, s.photos.iter().map(|p| p.id).collect()))
        .collect();
    rows.sort();
    rows
}

async fn user_send_photos(db: &SqliteDb, viewer: Option<&str>) -> Vec<i64> {
    get_sends_for_user_page(db, "owner", &Default::default(), 0, 10, viewer)
        .await
        .expect("user sends")
        .sends
        .iter()
        .flat_map(|s| s.photos.iter().map(|p| p.id))
        .collect()
}

#[test]
fn send_lists_carry_each_ascent_photos_for_its_commentary_readers() {
    let db = migrated_db();
    run_async(async {
        seed(&db).await;
        let owners = send_with_photo(&db, "owner", "owner/a.webp").await;
        let friends = send_with_photo(&db, "friend", "friend/a.webp").await;
        let owner = || Some("owner".to_string());
        let friend = || Some("friend".to_string());

        assert_eq!(
            climb_send_photos(&db, Some("friend")).await,
            vec![(friend(), vec![friends]), (owner(), vec![owners])]
        );
        assert_eq!(user_send_photos(&db, Some("friend")).await, vec![owners]);

        db.execute(
            "UPDATE user SET send_comment_visibility='everyone' WHERE id='owner'",
            &[],
        )
        .await
        .expect("widen commentary");
        assert!(
            climb_send_photos(&db, None)
                .await
                .iter()
                .all(|(_, photos)| photos.is_empty()),
            "a signed-out read carries no photos"
        );
        assert!(
            user_send_photos(&db, None).await.is_empty(),
            "a share link's read carries no photos"
        );

        db.execute(
            "UPDATE user SET send_comment_visibility='private' WHERE id='owner'",
            &[],
        )
        .await
        .expect("narrow commentary");
        assert_eq!(
            climb_send_photos(&db, Some("friend")).await,
            vec![(friend(), vec![friends]), (owner(), vec![])]
        );
        assert!(user_send_photos(&db, Some("friend")).await.is_empty());
        assert_eq!(user_send_photos(&db, Some("owner")).await, vec![owners]);

        db.execute(
            "UPDATE user SET send_comment_visibility='public', is_private=1 WHERE id='owner'",
            &[],
        )
        .await
        .expect("private profile");
        assert_eq!(
            climb_send_photos(&db, Some("friend")).await,
            vec![(None, vec![]), (friend(), vec![friends])],
            "an anonymized row carries no photos"
        );
        assert_eq!(
            climb_send_photos(&db, Some("owner")).await,
            vec![(friend(), vec![friends]), (owner(), vec![owners])]
        );
    });
}

#[test]
fn photo_lookup_rechecks_entry_audience_before_returning_keys() {
    run_async(async {
        let db = migrated_db();
        seed(&db).await;
        let photo = upload(&db, "owner", "owner/session.webp", 10, 1)
            .await
            .expect("upload");
        session(&db, "owner", "2026-11-12", Some(&[photo]))
            .await
            .expect("session");
        let entry = page(&db, "owner", "owner").await[0].id;
        for (viewer, visible) in [
            (Some("owner"), true),
            (Some("friend"), true),
            (Some("stranger"), false),
            (None, false),
        ] {
            let photos = betabook_db::journal_photos::visible_photos(&db, viewer, &[entry], &[])
                .await
                .expect("photos");
            assert_eq!(
                photos.by_entry.contains_key(&entry),
                visible,
                "viewer {viewer:?}"
            );
        }
    });
}

#[test]
fn editable_sends_and_deletes_belong_to_the_owner() {
    use betabook_db::sends::{delete_user_send, get_user_send_by_id};
    run_async(async {
        let db = migrated_db();
        seed(&db).await;
        db.execute(
            "INSERT INTO sends(id,user_id,climb_id,ascent_style) VALUES(1,'owner',1,'redpoint')",
            &[],
        )
        .await
        .expect("send");
        assert!(
            get_user_send_by_id(&db, "stranger", 1)
                .await
                .expect("read")
                .is_none()
        );
        assert!(delete_user_send(&db, "stranger", 1).await.is_err());
        assert!(
            get_user_send_by_id(&db, "owner", 1)
                .await
                .expect("read")
                .is_some()
        );
        assert!(delete_user_send(&db, "owner", 1).await.expect("delete"));
        assert!(delete_user_send(&db, "owner", 1).await.is_err());
    });
}
