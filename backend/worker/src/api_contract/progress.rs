//! Goals, projects, lists, trips and the profile analytics page.

use super::ApiSpec;
use crate::routes::progress_payloads::{
    ClimbListChoices, DailyTripView, ExpiredTrip, GoalContributions, MemberListDetail,
    MemberListIndex, MemberTripPage, SharedListPage, SharedTripPage, TripAnalyticsView, TripIndex,
    TripRedirect,
};
use betabook_db::{
    goals::{GoalHistoryPage, GoalOverview, GoalPage},
    projects,
};
use betabook_domain::{grades::ClimbType, trips::AlbumPhoto};
use serde_json::json;

fn goals(api: &mut ApiSpec) {
    let overview = api.schema::<GoalOverview>();
    api.get("/api/pages/users/{id}/goals", "getGoalOverview", overview);
    let path = "/api/users/{id}/goals";
    let page = api.schema::<GoalPage>();
    let history = api.schema::<GoalHistoryPage>();
    let items = api.schema::<GoalContributions>();
    api.get(path,"getGoals",json!({"oneOf":[page,history,items],"description":"historyId selects calendar-period history. goalId and periodStart select contributions. Otherwise returns a goals page."}));
    for (key, schema) in [
        (
            "view",
            json!({"enum":["active","completed"],"default":"active"}),
        ),
        ("offset", json!({"type":"integer","minimum":0})),
        ("year", json!({"type":"integer","minimum":1,"maximum":9999})),
        ("historyId", json!({"type":"integer","minimum":1})),
        ("goalId", json!({"type":"integer","minimum":1})),
        (
            "anchor",
            json!({"type":"string","pattern":r"^\d{4}-\d{2}$"}),
        ),
        ("periodStart", json!({"type":"string","format":"date"})),
        ("periodEnd", json!({"type":"string","format":"date"})),
    ] {
        api.query(path, "get", key, schema, false);
    }
}

fn lists(api: &mut ApiSpec) {
    let choices = api.schema::<ClimbListChoices>();
    api.get("/api/climbs/{id}/lists", "getClimbListChoices", choices);
    let index = api.schema::<MemberListIndex>();
    api.get("/api/pages/users/{id}/lists", "getClimbLists", index);
    let member = "/api/pages/users/{id}/lists/{list_id}";
    let detail = api.schema::<MemberListDetail>();
    api.get(member, "getClimbList", detail);
    let link = "/api/pages/lists/{token}";
    let shared = api.schema::<SharedListPage>();
    api.get(link, "getSharedClimbList", shared);
    let sorts: Vec<_> = ["position", "grade", "area", "name", "added"]
        .into_iter()
        .flat_map(|k| ["asc", "desc"].map(|dir| format!("{k}_{dir}")))
        .collect();
    for path in [member, link] {
        api.query(
            path,
            "get",
            "sort",
            json!({"enum":sorts,"default":"position_asc"}),
            false,
        );
        api.query(path, "get", "name", json!({"type":"string"}), false);
        let discipline = api.schema::<Vec<ClimbType>>();
        api.query(path, "get", "discipline", discipline, false);
        for key in ["boulderRange", "sportRange", "tradRange", "ratingRange"] {
            api.query(
                path,
                "get",
                key,
                json!({"type":"array","items":{"type":"integer"},"maxItems":2}),
                false,
            );
        }
        api.query(
            path,
            "get",
            "minAscents",
            json!({"type":"integer","minimum":0}),
            false,
        );
        api.query(
            path,
            "get",
            "excludeSent",
            json!({"enum":["1","true"]}),
            false,
        );
    }
}

fn trips(api: &mut ApiSpec) {
    let index = api.schema::<TripIndex>();
    api.get("/api/pages/users/{id}/trips", "getTrips", index);
    let daily = api.schema::<MemberTripPage<DailyTripView>>();
    api.get("/api/pages/users/{id}/trips/{trip}", "getTrip", daily);
    let chart = api.schema::<MemberTripPage<TripAnalyticsView>>();
    api.get(
        "/api/pages/users/{id}/trips/{trip}/analytics",
        "getTripAnalytics",
        chart,
    );
    let expired = api.schema::<ExpiredTrip>();
    let redirect = api.schema::<TripRedirect>();
    for (path, id, page) in [
        (
            "/api/pages/trips/{token}",
            "getSharedTrip",
            api.schema::<SharedTripPage<DailyTripView>>(),
        ),
        (
            "/api/pages/trips/{token}/analytics",
            "getSharedTripAnalytics",
            api.schema::<SharedTripPage<TripAnalyticsView>>(),
        ),
    ] {
        api.get(path, id, json!({"oneOf":[page,expired,redirect]}));
    }
    let photos = api.schema::<Vec<AlbumPhoto>>();
    api.get(
        "/api/pages/users/{id}/trips/{trip}/photos",
        "getTripPhotos",
        photos.clone(),
    );
    api.get(
        "/api/pages/trips/{token}/photos",
        "getSharedTripPhotos",
        photos,
    );
}

pub fn register(api: &mut ApiSpec) {
    goals(api);
    lists(api);
    trips(api);
    let board = api.schema::<projects::ProjectBoard>();
    let path = "/api/pages/users/{id}/projects";
    api.get(path, "getProjectBoard", board);
    api.query(
        path,
        "get",
        "sent",
        json!({"type":"boolean","default":false}),
        false,
    );
    let shared_project = api.schema::<projects::SharedAccess>();
    api.get(
        "/api/pages/projects/{token}",
        "getSharedProject",
        shared_project,
    );
    let analytics = api.schema::<crate::routes::profile_analytics::ProfileAnalyticsPage>();
    let path = "/api/pages/users/{id}/analytics";
    api.get(path, "getProfileAnalytics", analytics);
    api.query(
        path,
        "get",
        "tag",
        json!({"type":"array","items":{"type":"string"}}),
        false,
    );
}
