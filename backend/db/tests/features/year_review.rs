use super::{migrated_db, run_async};
use betabook_db::{DbExecutor, year_review::*};
use serde_json::json;

/// The recap year by the database clock, as the share predicate reads it.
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
          ('owner',1,'flash',5,'{year}-05-01','Fun'),('other',2,'redpoint',12,'{year}-05-01','secret')"),
        format!("INSERT INTO journal_entries(user_id,climb_id,kind,entry_date,body) VALUES
          ('owner',1,'session','{year}-04-30','first try'),('other',2,'session','{year}-05-01','hidden')"),
        format!("INSERT INTO trips(user_id,name,start_date,end_date,created_at,updated_at) VALUES
          ('owner','Squamish week','{year}-04-28','{year}-05-03',0,0)"),
    ] {
        db.execute(&sql, &[]).await.expect("seed");
    }
}

#[test]
fn links_read_the_owners_rows_until_revoked_expired_or_private() {
    let db = migrated_db();
    run_async(async {
        let year = recap_year(&db).await;
        seed(&db, year).await;

        // No link: the token reads nothing.
        let token = "0123456789abcdef0123456789abcdef";
        assert!(matches!(
            shared(&db, token).await.expect("none"),
            ShareAccess::Hidden
        ));
        let empty = json!(
            data(&db, "owner", &YearReader::Link { token }, year)
                .await
                .expect("empty")
        );
        assert_eq!(empty["sends"], json!([]));
        assert_eq!(empty["areas"], json!([]));

        let link = share(&db, "owner", year, None).await.expect("share");
        assert_eq!(
            link.expires_at.as_deref(),
            Some(format!("{}-03-01 00:00:00", year + 1).as_str())
        );
        let ShareAccess::Visible { owner, name, .. } =
            shared(&db, &link.token).await.expect("visible")
        else {
            panic!("link should be visible");
        };
        assert_eq!((owner.as_str(), name.as_str()), ("owner", "Owner"));

        let reader = YearReader::Link { token: &link.token };
        let read = json!(data(&db, "owner", &reader, year).await.expect("data"));
        assert_eq!(read["sends"].as_array().map(Vec::len), Some(1));
        assert_eq!(read["sends"][0]["comment"], "Fun");
        assert!(!read.to_string().contains("secret"));
        assert!(!read.to_string().contains("hidden"));
        // A link gets positions, never database ids.
        assert_eq!(read["trips"][0]["id"], 0);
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
            data(&db, "owner", &YearReader::Owner, year)
                .await
                .expect("owner")
        );
        assert_ne!(own["trips"][0]["id"], 0);

        // Renewing keeps the token, and a timed link stops by the rollover.
        let renewed = share(&db, "owner", year, Some("+7 days"))
            .await
            .expect("renew");
        assert_eq!(renewed.token, link.token);
        assert!(
            renewed.expires_at.as_deref() <= Some(format!("{}-03-01 00:00:00", year + 1).as_str())
        );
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
            shared(&db, &link.token).await.expect("expired"),
            ShareAccess::Expired { .. }
        ));
        assert_eq!(
            json!(data(&db, "owner", &reader, year).await.expect("lapsed"))["sends"],
            json!([])
        );
        assert!(
            owner_share(&db, "owner", year)
                .await
                .expect("lapsed own")
                .is_none()
        );
        let fresh = share(&db, "owner", year, None).await.expect("reshare");
        assert_ne!(fresh.token, link.token);

        // Going private hides the link, deletes it, and blocks sharing.
        db.execute("UPDATE user SET is_private=1 WHERE id='owner'", &[])
            .await
            .expect("private");
        assert!(matches!(
            shared(&db, &fresh.token).await.expect("private"),
            ShareAccess::Hidden
        ));
        let left = db
            .query_one("SELECT COUNT(*) n FROM year_review_share_links", &[])
            .await
            .expect("count")
            .expect("row");
        assert_eq!(left.get_i64("n").expect("n"), 0);
        assert!(share(&db, "owner", year, None).await.is_err());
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
            shared(&db, token).await.expect("old"),
            ShareAccess::Expired { year: y, .. } if y == year - 1
        ));
        assert!(
            owner_share(&db, "owner", year - 1)
                .await
                .expect("old own")
                .is_none()
        );
        unshare(&db, "owner", year - 1).await.expect("revoke old");
        assert!(matches!(
            shared(&db, token).await.expect("gone"),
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
