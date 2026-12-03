use super::GoalRecord;
use std::collections::BTreeMap;
#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub struct RecurringGoalSummary {
    pub met: u32,
    pub total: u32,
    pub recent: Vec<GoalRecord>,
    pub has_more: bool,
    pub next_offset: usize,
    pub anchor_month: String,
}

#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub struct SummarizedGoal {
    #[serde(flatten)]
    pub record: GoalRecord,
    pub missed: bool,
    pub needs_action: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "api-spec", schemars(with = "RecurringGoalSummary"))]
    pub recurring: Option<RecurringGoalSummary>,
}
#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
pub struct GoalYearSummary {
    pub year: i64,
    pub achieved: usize,
}
#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
#[derive(Default)]
pub struct GoalPage {
    pub goals: Vec<SummarizedGoal>,
    pub has_more: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "api-spec", schemars(with = "usize"))]
    pub total: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "api-spec", schemars(with = "Vec<i64>"))]
    pub years: Option<Vec<i64>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "api-spec", schemars(with = "GoalYearSummary"))]
    pub summary: Option<GoalYearSummary>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "api-spec", schemars(with = "Vec<GoalRecord>"))]
    pub celebrations: Option<Vec<GoalRecord>>,
}
#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub struct GoalOverview {
    pub initial_active: GoalPage,
    pub initial_completed: GoalPage,
    pub timezone: String,
    pub today: String,
    pub next_grades: BTreeMap<String, i64>,
    pub available_tags: Vec<String>,
}
#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "lowercase")]
#[derive(Clone, Copy)]
pub enum ContributionKind {
    Climb,
    Area,
}
#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
pub struct GoalItem {
    pub id: i64,
    pub name: String,
    #[serde(rename = "type")]
    pub kind: ContributionKind,
}
#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
#[derive(Default)]
pub struct GoalHistoryPage {
    pub periods: Vec<GoalRecord>,
    pub has_more: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "api-spec", schemars(with = "usize"))]
    pub next_offset: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "api-spec", schemars(with = "String"))]
    pub anchor_month: Option<String>,
}
