use super::{member_pages::ProfileHeaderData, profile_payloads::SharedOwner};
use betabook_db::{
    climb_lists::{ListItem, ListSummary, ShareLink as ListShare},
    trips::{DayRows, MemberTripSummary, ShareLink as TripShare, TripAnalytics, TripSummary},
};
use betabook_domain::public_catalog::AreaBreadcrumbItem;
use serde::Serialize;
use std::collections::BTreeMap;

type Breadcrumbs = BTreeMap<i64, Vec<AreaBreadcrumbItem>>;

#[derive(Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct ListItems {
    pub items: Vec<ListItem>,
    #[cfg_attr(
        feature = "api-spec",
        schemars(with = "BTreeMap<String, Vec<AreaBreadcrumbItem>>")
    )]
    pub area_breadcrumbs: Breadcrumbs,
}

#[derive(Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "lowercase")]
pub(crate) enum ListAudience {
    Private,
    Friends,
    Public,
}

#[derive(Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(
    tag = "mode",
    rename_all = "lowercase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum MemberListIndex {
    Index {
        header: ProfileHeaderData,
        lists: Vec<ListSummary>,
        audience: Option<ListAudience>,
    },
}

#[derive(Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(
    tag = "mode",
    rename_all = "lowercase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum MemberListDetail<'a> {
    Detail {
        header: ProfileHeaderData,
        list: ListSummary,
        share: Option<ListShare>,
        share_origin: &'a str,
        page: ListItems,
    },
}

#[derive(Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct SharedListSummary {
    pub title: String,
    pub description: Option<String>,
    pub climb_count: i64,
}

#[derive(Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(
    tag = "mode",
    rename_all = "lowercase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum SharedListPage {
    Shared {
        viewer_id: Option<String>,
        owner: SharedOwner,
        list: SharedListSummary,
        page: ListItems,
    },
    Expired,
    Owner {
        owner_id: String,
        list_id: i64,
    },
}

#[derive(Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
pub(crate) struct TripIndex {
    pub header: ProfileHeaderData,
    pub trips: Vec<MemberTripSummary>,
    pub timezone: Option<String>,
}

#[derive(Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
pub(crate) struct DailyTripView {
    pub rows: DayRows,
    #[cfg_attr(
        feature = "api-spec",
        schemars(with = "BTreeMap<String, Vec<AreaBreadcrumbItem>>")
    )]
    pub breadcrumbs: Breadcrumbs,
}

#[derive(Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
pub(crate) struct TripAnalyticsView {
    pub analytics: TripAnalytics,
}

#[derive(Serialize)]
#[serde(untagged)]
pub(crate) enum TripView {
    Daily(DailyTripView),
    Analytics(TripAnalyticsView),
}

#[derive(Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct MemberTripPage<V> {
    pub header: ProfileHeaderData,
    pub trip: MemberTripSummary,
    pub notes: Option<String>,
    pub notes_html: Option<String>,
    pub share: Option<TripShare>,
    pub view: V,
    pub timezone: Option<String>,
}

#[derive(Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct SharedTripPage<V> {
    pub owner: SharedOwner,
    pub trip: Box<TripSummary>,
    pub notes: Option<String>,
    pub notes_html: Option<String>,
    pub view: V,
    pub timezone: Option<String>,
}

#[derive(Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
pub(crate) struct ClimbListChoices {
    pub lists: Vec<betabook_db::member_catalog::ClimbListChoice>,
}

#[derive(Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
pub(crate) struct GoalContributions {
    pub items: Vec<betabook_db::goals::GoalItem>,
}

#[derive(Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
pub(crate) struct ExpiredTrip {
    #[cfg_attr(feature="api-spec",schemars(extend("const" = true)))]
    pub expired: bool,
}

#[derive(Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct TripRedirect {
    pub redirect_to: String,
}
