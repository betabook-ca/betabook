use super::{migrated_db, run_async};
use betabook_db::{
    DbError, DbExecutor,
    send_alerts::{
        PushSummary, PushTarget, alerts_for_day, delete_push_subscription, fan_out,
        forget_push_endpoint, friend_request_push_targets, mark_read, push_summary,
        save_push_subscription, send_push_targets, unread_count, update_push_choices,
    },
    social::{
        EmailChoices, friend_request_email_address, get_account_user, update_notification_emails,
    },
    sqlite::SqliteDb,
};

fn device(endpoint: &str) -> PushTarget {
    PushTarget {
        endpoint: endpoint.to_owned(),
        p256dh: "B".repeat(87),
        auth: "a".repeat(22),
    }
}

#[test]
fn push_starts_off_while_emails_start_on() -> Result<(), DbError> {
    let db = migrated_db();
    run_async(async {
        fixture(&db).await?;
        let account = get_account_user(&db, "stranger")
            .await?
            .ok_or(DbError::Query("missing account".into()))?;
        assert!(!account.push_friend_requests);
        assert!(!account.push_friend_sends);
        assert!(account.email_friend_requests);

        save_push_subscription(&db, "stranger", &device("https://push.example/phone"), None)
            .await?;
        assert!(
            friend_request_push_targets(&db, "stranger")
                .await?
                .is_empty()
        );
        Ok(())
    })
}

#[test]
fn devices_follow_their_latest_account_and_only_owners_unsubscribe() -> Result<(), DbError> {
    let db = migrated_db();
    run_async(async {
        fixture(&db).await?;
        let phone = device("https://push.example/phone");
        save_push_subscription(&db, "friend", &phone, Some((true, true))).await?;
        save_push_subscription(
            &db,
            "quiet",
            &device("https://push.example/laptop"),
            Some((true, false)),
        )
        .await?;
        assert_eq!(
            friend_request_push_targets(&db, "friend").await?,
            std::slice::from_ref(&phone)
        );

        save_push_subscription(&db, "quiet", &phone, Some((true, true))).await?;
        assert!(friend_request_push_targets(&db, "friend").await?.is_empty());
        delete_push_subscription(&db, "friend", &phone.endpoint).await?;
        assert_eq!(friend_request_push_targets(&db, "quiet").await?.len(), 2);
        delete_push_subscription(&db, "quiet", &phone.endpoint).await?;
        forget_push_endpoint(&db, "https://push.example/laptop").await?;
        assert!(friend_request_push_targets(&db, "quiet").await?.is_empty());

        assert!(
            save_push_subscription(&db, "friend", &device("http://push.example/plain"), None)
                .await
                .is_err()
        );
        Ok(())
    })
}

#[test]
fn friend_request_pushes_follow_the_recipient_setting() -> Result<(), DbError> {
    let db = migrated_db();
    run_async(async {
        fixture(&db).await?;
        let phone = device("https://push.example/phone");
        save_push_subscription(&db, "friend", &phone, Some((true, true))).await?;
        assert_eq!(
            friend_request_push_targets(&db, "friend").await?,
            std::slice::from_ref(&phone)
        );
        assert!(friend_request_push_targets(&db, "quiet").await?.is_empty());

        assert!(update_push_choices(&db, "friend", &phone.endpoint, false, true).await?);
        assert!(friend_request_push_targets(&db, "friend").await?.is_empty());
        assert_eq!(send_push_targets(&db, "climber", DAY).await?.len(), 1);
        let account = get_account_user(&db, "friend")
            .await?
            .ok_or(DbError::Query("missing account".into()))?;
        assert!(account.email_friend_requests);
        Ok(())
    })
}

#[test]
fn send_pushes_follow_the_recipient_push_setting() -> Result<(), DbError> {
    let db = migrated_db();
    run_async(async {
        fixture(&db).await?;
        let phone = device("https://push.example/phone");
        let laptop = device("https://push.example/laptop");
        save_push_subscription(&db, "friend", &phone, Some((true, true))).await?;
        save_push_subscription(&db, "quiet", &laptop, None).await?;
        for other in ["pending", "stranger"] {
            save_push_subscription(
                &db,
                other,
                &device(&format!("https://push.example/{other}")),
                Some((true, true)),
            )
            .await?;
        }
        assert_eq!(
            send_push_targets(&db, "climber", DAY).await?,
            std::slice::from_ref(&phone)
        );

        update_push_choices(&db, "friend", &phone.endpoint, false, false).await?;
        update_push_choices(&db, "quiet", &laptop.endpoint, false, true).await?;
        assert_eq!(
            send_push_targets(&db, "climber", DAY).await?,
            std::slice::from_ref(&laptop)
        );

        assert!(send_push_targets(&db, "climber", TODAY).await?.is_empty());
        db.execute("UPDATE user SET is_private=1 WHERE id='climber'", &[])
            .await?;
        assert!(send_push_targets(&db, "climber", DAY).await?.is_empty());
        Ok(())
    })
}

#[test]
fn two_devices_receive_independent_event_types() -> Result<(), DbError> {
    let db = migrated_db();
    run_async(async {
        fixture(&db).await?;
        let phone = device("https://push.example/phone");
        let laptop = device("https://push.example/laptop");
        save_push_subscription(&db, "friend", &phone, Some((true, false))).await?;
        save_push_subscription(&db, "friend", &laptop, Some((false, true))).await?;
        assert!(!update_push_choices(&db, "quiet", &phone.endpoint, false, false).await?);
        assert_eq!(
            save_push_subscription(&db, "friend", &phone, None).await?,
            (true, false)
        );
        assert_eq!(
            friend_request_push_targets(&db, "friend").await?,
            vec![phone]
        );
        assert_eq!(send_push_targets(&db, "climber", DAY).await?, vec![laptop]);
        Ok(())
    })
}

#[test]
fn groups_eligible_sends_by_logging_day_across_climb_dates() -> Result<(), DbError> {
    let db = migrated_db();
    run_async(async {
        fixture(&db).await?;
        send(&db, 2, TODAY).await?;
        send(&db, 3, DAY).await?;
        for (climb, sent) in [(1, DAY), (2, TODAY), (3, DAY)] {
            betabook_db::send_alerts::record_alert_send(&db, "climber", climb, sent, TODAY).await?;
        }
        let page = betabook_db::feed::get_feed_page_with_anchor(
            &db,
            "friend",
            "sends",
            None,
            20,
            Default::default(),
            Some(2),
        )
        .await?;
        assert_eq!(
            page.days
                .iter()
                .map(|day| (day.date.as_str(), day.activities.len()))
                .collect::<Vec<_>>(),
            [(TODAY, 1), (DAY, 2)]
        );
        let summary = PushSummary {
            name: "Climber".to_owned(),
            sends: 3,
            latest_send_id: 2,
            latest_date: TODAY.into(),
            climbs: vec!["Hard".into(), "Mid".into(), "Easy".into()],
        };
        assert_eq!(push_summary(&db, "climber", TODAY).await?, Some(summary));
        assert_eq!(push_summary(&db, "climber", DAY).await?, None);
        Ok(())
    })
}

const DAY: &str = "2026-03-01";
const TODAY: &str = "2026-03-02";

async fn fixture(db: &SqliteDb) -> Result<(), DbError> {
    db.execute(
        "INSERT INTO user(id,name,email,is_private) VALUES
           ('climber','Climber','climber@example.test',0),
           ('friend','Friend','friend@example.test',0),
           ('quiet','Quiet','quiet@example.test',0),
           ('pending','Pending','pending@example.test',0),
           ('stranger','Stranger','stranger@example.test',0)",
        &[],
    )
    .await?;
    db.execute(
        "INSERT INTO friendships(user_id,friend_id,status,requested_by) VALUES
           ('climber','friend','accepted','climber'),
           ('climber','quiet','accepted','quiet'),
           ('climber','pending','pending','pending')",
        &[],
    )
    .await?;
    db.execute("INSERT INTO areas(id,name) VALUES(1,'Bishop')", &[])
        .await?;
    db.execute(
        "INSERT INTO climbs(id,area_id,name,type,grade) VALUES
           (1,1,'Easy','boulder',2),(2,1,'Hard','boulder',7),(3,1,'Mid','boulder',4),(4,1,'Old','boulder',5)",
        &[],
    )
    .await?;
    send(db, 1, DAY).await
}

async fn send(db: &SqliteDb, climb: i64, day: &str) -> Result<(), DbError> {
    db.execute(
        &format!(
            "INSERT INTO sends(user_id,climb_id,ascent_style,suggested_grade,date_sent)
             VALUES('climber',{climb},'redpoint',2,'{day}')"
        ),
        &[],
    )
    .await?;
    Ok(())
}

#[test]
fn alerts_every_accepted_friend_and_batches_one_day() -> Result<(), DbError> {
    let db = migrated_db();
    run_async(async {
        fixture(&db).await?;
        db.execute(
            "UPDATE user SET receive_friend_send_alerts = 0 WHERE id = 'quiet'",
            &[],
        )
        .await?;
        let mut alerted = fan_out(&db, "climber", DAY, 10).await?;
        alerted.sort();
        assert_eq!(alerted, ["friend", "quiet"], "the badge has no setting");
        assert_eq!(unread_count(&db, "friend").await?, 1);
        assert_eq!(unread_count(&db, "quiet").await?, 1);
        for other in ["pending", "stranger", "climber"] {
            assert_eq!(unread_count(&db, other).await?, 0, "{other}");
        }

        mark_read(&db, "friend", 20).await?;
        assert_eq!(unread_count(&db, "friend").await?, 0);
        send(&db, 2, DAY).await?;
        assert!(
            fan_out(&db, "climber", DAY, 30)
                .await?
                .contains(&"friend".to_owned())
        );
        assert_eq!(
            unread_count(&db, "friend").await?,
            1,
            "a later send re-alerts"
        );
        send(&db, 3, DAY).await?;
        fan_out(&db, "climber", DAY, 40).await?;
        assert_eq!(unread_count(&db, "friend").await?, 1, "one alert per day");
        Ok(())
    })
}

#[test]
fn skips_old_sends_and_private_climbers() -> Result<(), DbError> {
    for (day, alerts) in [
        ("2026-02-23", true),
        ("2026-02-22", false),
        ("2026-03-03", true),
        ("2026-03-04", false),
        ("not-a-date", false),
    ] {
        assert_eq!(alerts_for_day(day, TODAY), alerts, "{day}");
    }
    let db = migrated_db();
    run_async(async {
        fixture(&db).await?;
        assert!(fan_out(&db, "climber", "2026-02-20", 1).await?.is_empty());

        db.execute("UPDATE user SET is_private=1 WHERE id='climber'", &[])
            .await?;
        assert!(fan_out(&db, "climber", DAY, 1).await?.is_empty());
        Ok(())
    })
}

#[test]
fn reads_hide_alerts_once_permissions_or_sends_change() -> Result<(), DbError> {
    let db = migrated_db();
    run_async(async {
        fixture(&db).await?;
        fan_out(&db, "climber", DAY, 10).await?;
        let visible = async || unread_count(&db, "friend").await;
        assert_eq!(visible().await?, 1);

        db.execute("UPDATE user SET is_private=1 WHERE id='climber'", &[])
            .await?;
        assert_eq!(visible().await?, 0);
        db.execute("UPDATE user SET is_private=0 WHERE id='climber'", &[])
            .await?;
        assert_eq!(visible().await?, 1);

        mark_read(&db, "climber", 6).await?;
        assert_eq!(visible().await?, 1);

        db.execute("DELETE FROM sends WHERE user_id='climber'", &[])
            .await?;
        assert_eq!(visible().await?, 0);
        send(&db, 1, DAY).await?;
        db.execute("DELETE FROM friendships WHERE friend_id='friend'", &[])
            .await?;
        assert_eq!(visible().await?, 0);
        Ok(())
    })
}

#[test]
fn friend_request_emails_follow_the_recipient_setting() -> Result<(), DbError> {
    let db = migrated_db();
    run_async(async {
        fixture(&db).await?;
        assert_eq!(
            friend_request_email_address(&db, "friend")
                .await?
                .as_deref(),
            Some("friend@example.test")
        );
        let choices = EmailChoices {
            friend_requests: Some(false),
            ..Default::default()
        };
        update_notification_emails(&db, "friend", choices, 2).await?;
        assert_eq!(friend_request_email_address(&db, "friend").await?, None);
        let account = get_account_user(&db, "friend")
            .await?
            .ok_or(DbError::Query("missing account".into()))?;
        assert!(!account.email_friend_requests);
        assert!(account.email_companion_tags && account.email_change_requests);
        assert_eq!(
            friend_request_email_address(&db, "stranger")
                .await?
                .as_deref(),
            Some("stranger@example.test")
        );
        Ok(())
    })
}

#[test]
fn resolves_only_feed_visible_notification_targets_beyond_the_first_page() -> Result<(), DbError> {
    let db = migrated_db();
    run_async(async {
        fixture(&db).await?;
        send(&db, 2, TODAY).await?;
        db.execute(
            "INSERT INTO friendships(user_id,friend_id,status,requested_by) VALUES
                ('friend','quiet','accepted','quiet'), ('pending','quiet','accepted','quiet'),
                ('quiet','stranger','accepted','quiet')",
            &[],
        )
        .await?;
        db.execute(
            "INSERT INTO sends(user_id,climb_id,ascent_style,date_sent)
             VALUES('quiet',1,'redpoint',?),('quiet',2,'redpoint',?)",
            &[TODAY.into(), DAY.into()],
        )
        .await?;
        for (viewer, target, expected) in [
            ("friend", 1, Some((1, DAY))),
            ("friend", 99, None),
            ("pending", 1, None),
            ("stranger", 1, None),
        ] {
            let page = betabook_db::feed::get_feed_page_with_anchor(
                &db,
                viewer,
                "all",
                None,
                1,
                Default::default(),
                Some(target),
            )
            .await?;
            assert!(page.has_more);
            assert_eq!(page.days[0].date, TODAY);
            assert_eq!(
                page.focus_send.as_ref().map(|s| (s.id, s.date.as_str())),
                expected
            );
        }
        db.execute("UPDATE user SET is_private=1 WHERE id='climber'", &[])
            .await?;
        let page = betabook_db::feed::get_feed_page_with_anchor(
            &db,
            "friend",
            "all",
            None,
            1,
            Default::default(),
            Some(1),
        )
        .await?;
        assert!(page.has_more);
        assert!(page.focus_send.is_none());
        Ok(())
    })
}

#[test]
fn push_subscriptions_keep_the_recent_devices_and_current_account_choices() -> Result<(), DbError> {
    let db = migrated_db();
    run_async(async {
        fixture(&db).await?;
        let phones: Vec<_> = (0..16)
            .map(|i| device(&format!("https://push.example/phone-{i:02}")))
            .collect();
        for phone in &phones[..15] {
            save_push_subscription(&db, "friend", phone, Some((true, false))).await?;
        }
        db.execute("UPDATE push_subscriptions SET created_at=1", &[])
            .await?;
        save_push_subscription(&db, "friend", &phones[0], None).await?;
        save_push_subscription(&db, "quiet", &phones[15], Some((false, true))).await?;
        save_push_subscription(&db, "friend", &phones[15], Some((true, false))).await?;
        let targets = friend_request_push_targets(&db, "friend").await?;
        assert_eq!(targets.len(), 15);
        assert!(targets.contains(&phones[0]));
        assert!(!targets.contains(&phones[1]));
        assert!(targets.contains(&phones[15]));
        assert!(send_push_targets(&db, "climber", DAY).await?.is_empty());
        Ok(())
    })
}

#[test]
fn send_target_query_returns_only_the_delivery_budget_and_overflow_marker() -> Result<(), DbError> {
    use betabook_db::send_alerts::MAX_PUSH_DELIVERIES;

    let db = migrated_db();
    run_async(async {
        fixture(&db).await?;
        for i in 0..=(MAX_PUSH_DELIVERIES / 15) {
            let user = format!("recipient-{i:02}");
            db.execute(
                "INSERT INTO user(id,name,email) VALUES(?1,?1,?1 || '@example.test')",
                &[user.as_str().into()],
            )
            .await?;
            db.execute("INSERT INTO friendships(user_id,friend_id,status,requested_by) VALUES('climber',?,'accepted','climber')", &[user.as_str().into()]).await?;
            for j in 0..15 {
                let target = device(&format!("https://push.example/{user}/{j:02}"));
                save_push_subscription(&db, &user, &target, Some((false, true))).await?;
            }
        }
        let targets = send_push_targets(&db, "climber", DAY).await?;
        assert_eq!(targets.len(), MAX_PUSH_DELIVERIES + 1);
        Ok(())
    })
}
