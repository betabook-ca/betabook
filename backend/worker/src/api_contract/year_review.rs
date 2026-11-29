//! Year in review: the owner's recap rows, a shared recap and the banner
//! status.

use super::ApiSpec;
use betabook_db::year_review::{ShareLink, YearReviewData};
use serde_json::{Value, json};

fn object(properties: Value) -> Value {
    let required: Vec<_> = properties
        .as_object()
        .expect("object properties")
        .keys()
        .cloned()
        .collect();
    json!({"type":"object","properties":properties,"required":required})
}

pub fn register(api: &mut ApiSpec) {
    let data = api.schema::<YearReviewData>();
    let share = api.schema::<Option<ShareLink>>();
    let year = json!({"type":"integer"});
    let date = json!({"type":"string","format":"date"});
    api.get(
        "/api/pages/users/{id}/year",
        "getYearReview",
        object(json!({
            "year": year, "today": date, "ownerName": {"type":"string"},
            "isPrivate": {"type":"boolean"}, "share": share, "data": data
        })),
    );
    let owner = object(
        json!({"id":{"type":"string"},"name":{"type":"string"},"image":{"type":["string","null"]}}),
    );
    let visible = object(json!({"owner": owner, "year": year, "today": date, "data": data}));
    api.get(
        "/api/pages/year/{token}",
        "getSharedYearReview",
        json!({"oneOf":[visible,object(json!({"expired":{"const":true}})),object(json!({"redirectTo":{"type":"string"}}))]}),
    );
    let closed = object(json!({"userId":{"type":"string"},"year":{"type":"null"}}));
    let open = object(json!({
        "userId": {"type":"string"}, "year": year, "featureId": {"type":"string"},
        "active": {"type":"boolean"}, "daysOut": {"type":"integer"},
        "sends": {"type":"integer"}, "dismissed": {"type":"boolean"}
    }));
    api.get(
        "/api/year-review/status",
        "getYearReviewStatus",
        json!({"oneOf":[closed,open]}),
    );
}
