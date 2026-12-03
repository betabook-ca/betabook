use super::{migrated_db, run_async};
use betabook_db::{DbExecutor, year_review::*};
use serde_json::json;

/// The recap year by the database clock: a year whose rollover is still ahead,
/// so a link capped at it is live. The Worker passes the request's.
#[expect(clippy::expect_used, reason = "fixture failures must fail the test")]
async fn recap_year(db: &impl DbExecutor) -> i32 {
    let row = db
        .query_one(
            "SELECT CAST(strftime('%Y','now') AS INTEGER) - (CAST(strftime('%m','now') AS INTEGER) < 3) year",
            &[],
        )
        .await
        .expect("year")
        .expect("row");
    row.get_i64("year").expect("year") as i32
}

#[expect(clippy::expect_used, reason = "fixture failures must fail the test")]
async fn seed(db: &impl DbExecutor, year: i32) {
    for sql in [
        "INSERT INTO areas (id,name) VALUES (1,'Canada')".to_owned(),
        "INSERT INTO areas (id,name,parent_id) VALUES (2,'BC',1),(3,'Squamish',2)".to_owned(),
        "INSERT INTO climbs (id,area_id,name,type,grade) VALUES (1,3,'Pop','boulder',5),(2,3,'Other','sport',12)".to_owned(),
        "INSERT INTO user (id,name,email) VALUES ('owner','Owner','o@example.test'),('other','Other','x@example.test')".to_owned(),
        format!("INSERT INTO sends(user_id,climb_id,ascent_style,suggested_grade,date_sent,comment) VALUES
          ('owner',1,'flash',5,'{year}-05-01','Fun'),('other',2,'redpoint',12,'{year}-05-01','secret'),
          ('owner',2,'redpoint',12,'{last}-06-01','old note')", last = year - 1),
        format!("INSERT INTO journal_entries(user_id,climb_id,kind,entry_date,body) VALUES
          ('owner',1,'session','{year}-04-30','first try'),('other',2,'session','{year}-05-01','hidden')"),
        format!("INSERT INTO trips(user_id,name,start_date,end_date,created_at,updated_at) VALUES
          ('owner','Squamish week','{year}-04-28','{year}-05-03',0,0),
          ('owner','Old trip','{last}-06-01','{last}-06-02',0,0),
          ('owner','Next spring','{next}-04-01','{next}-04-05',0,0)", last = year - 1, next = year + 1),
    ] {
        db.execute(&sql, &[]).await.expect("seed");
    }
}

#[test]
fn links_read_the_owners_recap_until_revoked_or_expired_even_when_private() {
    let db = migrated_db();
    run_async(async {
        let year = recap_year(&db).await;
        let today = format!("{year}-12-15");
        // Midnight on March 1 in Vancouver, as the Worker would pass it.
        let rollover = format!("{}-03-01 08:00:00", year + 1);
        seed(&db, year).await;

        // No link: the token reads nothing.
        let token = "0123456789abcdef0123456789abcdef";
        assert!(matches!(
            shared(&db, token, year).await.expect("none"),
            ShareAccess::Hidden
        ));
        let empty = json!(
            data(
                &db,
                "owner",
                &YearReader::Link {
                    token,
                    recap_year: year
                },
                year,
                &today
            )
            .await
            .expect("empty")
        );
        assert_eq!(empty["sends"], json!([]));
        assert_eq!(empty["areas"], json!([]));

        let link = share(&db, "owner", year, None, &rollover)
            .await
            .expect("share");
        assert_eq!(link.expires_at.as_deref(), Some(rollover.as_str()));
        let ShareAccess::Visible { owner, name, .. } =
            shared(&db, &link.token, year).await.expect("visible")
        else {
            panic!("link should be visible");
        };
        assert_eq!((owner.as_str(), name.as_str()), ("owner", "Owner"));

        let reader = YearReader::Link {
            token: &link.token,
            recap_year: year,
        };
        let read = json!(
            data(&db, "owner", &reader, year, &today)
                .await
                .expect("data")
        );
        // Last year's send sets the bar for new grades, without its note.
        assert_eq!(read["sends"].as_array().map(Vec::len), Some(2));
        assert_eq!(read["sends"][0]["comment"], json!(null));
        assert_eq!(read["sends"][1]["comment"], "Fun");
        // Last year's trip counts return visits unnamed; next year's isn't read.
        assert_eq!(read["trips"].as_array().map(Vec::len), Some(2));
        assert_eq!(read["trips"][0]["name"], "");
        assert_eq!(read["trips"][1]["name"], "Squamish week");
        for absent in ["secret", "hidden", "old note", "Old trip", "Next spring"] {
            assert!(!read.to_string().contains(absent), "{absent} leaked");
        }
        // A link gets positions, never database ids.
        assert_eq!(read["trips"][1]["id"], 1);
        assert_eq!(read["sessions"][0]["id"], 0);
        assert_eq!(
            read["areas"],
            json!([
                {"id":1,"name":"Canada","path":[1]},
                {"id":2,"name":"BC","path":[1,2]},
                {"id":3,"name":"Squamish","path":[1,2,3]}
            ])
        );
        let own = json!(
            data(&db, "owner", &YearReader::Owner, year, &today)
                .await
                .expect("owner")
        );
        assert_ne!(own["trips"][0]["id"], 0);

        // Renewing keeps the token, and a timed link stops by the rollover.
        let renewed = share(&db, "owner", year, Some("+7 days"), &rollover)
            .await
            .expect("renew");
        assert_eq!(renewed.token, link.token);
        assert!(renewed.expires_at.as_deref() <= Some(rollover.as_str()));
        assert_eq!(
            owner_share(&db, "owner", year)
                .await
                .expect("own")
                .map(|l| l.token),
            Some(link.token.clone())
        );

        // A lapsed link is expired, reads nothing, and sharing again makes a new token.
        db.execute(
            "UPDATE year_review_share_links SET expires_at='2000-01-01 00:00:00'",
            &[],
        )
        .await
        .expect("expire");
        assert!(matches!(
            shared(&db, &link.token, year).await.expect("expired"),
            ShareAccess::Expired { .. }
        ));
        assert_eq!(
            json!(
                data(&db, "owner", &reader, year, &today)
                    .await
                    .expect("lapsed")
            )["sends"],
            json!([])
        );
        assert!(
            owner_share(&db, "owner", year)
                .await
                .expect("lapsed own")
                .is_none()
        );
        let fresh = share(&db, "owner", year, None, &rollover)
            .await
            .expect("reshare");
        assert_ne!(fresh.token, link.token);

        // A link shares what its owner sees: going private keeps it working,
        // and a private profile can still share.
        db.execute("UPDATE user SET is_private=1 WHERE id='owner'", &[])
            .await
            .expect("private");
        assert!(matches!(
            shared(&db, &fresh.token, year).await.expect("private"),
            ShareAccess::Visible { .. }
        ));
        let private_reader = YearReader::Link {
            token: &fresh.token,
            recap_year: year,
        };
        assert_eq!(
            json!(
                data(&db, "owner", &private_reader, year, &today)
                    .await
                    .expect("private read")
            )["sends"]
                .as_array()
                .map(Vec::len),
            Some(2)
        );
        assert!(
            share(&db, "owner", year, Some("+7 days"), &rollover)
                .await
                .is_ok()
        );
    });
}

#[test]
fn a_link_stops_when_its_year_is_no_longer_the_recap_year() {
    let db = migrated_db();
    run_async(async {
        let year = recap_year(&db).await;
        seed(&db, year).await;
        let token = "fedcba9876543210fedcba9876543210";
        db.execute(
            "INSERT INTO year_review_share_links(token,user_id,year) VALUES (?,'owner',?)",
            &[token.into(), i64::from(year - 1).into()],
        )
        .await
        .expect("old link");
        assert!(matches!(
            shared(&db, token, year).await.expect("old"),
            ShareAccess::Expired { year: y, .. } if y == year - 1
        ));
        // The recap year is the reader's: somewhere it's still the old year
        // (late on Feb 28), the old year's link still reads.
        assert!(matches!(
            shared(&db, token, year - 1).await.expect("still old"),
            ShareAccess::Visible { year: y, .. } if y == year - 1
        ));
        // The owner's page asks for the recap year, which has no link.
        assert!(
            owner_share(&db, "owner", year)
                .await
                .expect("own")
                .is_none()
        );
        unshare(&db, "owner", year - 1).await.expect("revoke old");
        assert!(matches!(
            shared(&db, token, year).await.expect("gone"),
            ShareAccess::Hidden
        ));
    });
}

#[test]
fn status_counts_the_years_days_and_dated_sends() {
    let db = migrated_db();
    run_async(async {
        let year = recap_year(&db).await;
        seed(&db, year).await;
        let id = betabook_domain::year_review::banner_feature_id(year);
        let before = status(&db, "owner", year, &id).await.expect("status");
        assert_eq!(
            (before.days_out, before.sends, before.dismissed),
            (2, 1, false)
        );
        db.execute(
            "INSERT INTO feature_announcement_dismissals(user_id,feature_id) VALUES ('owner',?)",
            &[id.as_str().into()],
        )
        .await
        .expect("dismiss");
        assert!(
            status(&db, "owner", year, &id)
                .await
                .expect("after")
                .dismissed
        );
        let quiet = status(&db, "owner", year - 5, &id).await.expect("quiet");
        assert_eq!((quiet.days_out, quiet.sends), (0, 0));
    });
}
