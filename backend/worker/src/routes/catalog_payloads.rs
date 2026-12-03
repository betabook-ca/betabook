use betabook_db::{
    journal::JournalEntry,
    member_catalog::{AreaWithSubtreeSize, ClimbRecord, GradeHistogramRow},
    sends::{ClimbSendSummary, ClimbSendsPage, EditableSend},
    social::{ClimbSendStats, ClimbVideos},
};
use betabook_domain::public_catalog::{
    AreaBreadcrumbItem, PublicArea, PublicAreaDetails, PublicAreaResult, PublicClimb,
    PublicClimbSend,
};
use std::collections::BTreeMap;
type Breadcrumbs = BTreeMap<i64, Vec<AreaBreadcrumbItem>>;

#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct PublicAreaPage<'a> {
    pub area: PublicAreaDetails,
    pub ancestors: &'a [PublicAreaDetails],
    pub trail: &'a [PublicAreaDetails],
    pub subareas: Vec<PublicArea>,
}

#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct PublicClimbPage<'a> {
    pub climb: PublicClimb,
    pub area: Option<PublicAreaDetails>,
    pub ancestors: &'a [PublicAreaDetails],
    pub trail: &'a [PublicAreaDetails],
    pub public_sends: Vec<PublicClimbSend>,
    pub videos: ClimbVideos,
}

#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct MemberClimbs {
    pub climbs: Vec<PublicClimb>,
    pub has_next_page: bool,
    pub send_stats: BTreeMap<i64, ClimbSendStats>,
    pub area_breadcrumbs: Breadcrumbs,
    pub sent_climb_ids: Vec<i64>,
}

#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct MemberAreas {
    pub areas: Vec<PublicAreaResult>,
    pub has_next_page: bool,
    pub area_breadcrumbs: Breadcrumbs,
}

#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct MemberAreaPage<'a> {
    pub area: AreaWithSubtreeSize,
    pub ancestors: &'a [PublicAreaDetails],
    pub subareas: Vec<PublicArea>,
    pub grade_histogram_rows: Vec<GradeHistogramRow>,
    pub climbs_page: MemberClimbs,
}

#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct MemberClimbPage<'a> {
    pub climb: ClimbRecord,
    pub area: Option<PublicAreaDetails>,
    pub ancestors: &'a [PublicAreaDetails],
    pub user_send: Option<EditableSend>,
    pub summary: ClimbSendSummary,
    pub journal_entries: Vec<JournalEntry>,
    pub videos: ClimbVideos,
    pub sends_page: ClimbSendsPage,
}

#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct AreaChoice {
    pub id: i64,
    pub name: String,
    pub ancestor_path: String,
}

#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct NewClimbPage {
    pub selected_area: Option<AreaChoice>,
}
