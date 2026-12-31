use betabook_db::{
    feed::FeedPage,
    social::{FriendsPage, SuggestedClimberRow},
};
use betabook_domain::grades::GradePreferences;
#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "lowercase")]
pub(crate) enum FriendsView {
    Friends,
    Requests,
}
#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "lowercase")]
pub(crate) enum FeedView {
    All,
    Sends,
}
#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct AccountIdentity {
    pub id: String,
    pub name: String,
    pub email: String,
    pub image: Option<String>,
}

#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct CatalogExportInfo {
    pub generated_at: String,
    pub area_count: u64,
    pub climb_count: u64,
    pub size: u64,
}

#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct NotificationPreferences {
    pub friend_request_emails: bool,
    pub companion_tag_emails: bool,
    pub change_request_emails: bool,
    pub friend_request_push: bool,
    pub friend_send_push: bool,
}

#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct AccountPage<'a> {
    pub user: AccountIdentity,
    pub is_private: bool,
    #[cfg_attr(
        feature = "api-spec",
        schemars(with = "betabook_domain::wire::SharingAudience")
    )]
    pub journal_visibility: &'a str,
    #[cfg_attr(
        feature = "api-spec",
        schemars(with = "betabook_domain::wire::CommentAudience")
    )]
    pub send_comment_visibility: &'a str,
    #[cfg_attr(
        feature = "api-spec",
        schemars(with = "betabook_domain::wire::SharingAudience")
    )]
    pub trip_visibility: &'a str,
    #[cfg_attr(
        feature = "api-spec",
        schemars(with = "betabook_domain::wire::SharingAudience")
    )]
    pub climb_list_visibility: &'a str,
    pub grade_preferences: GradePreferences,
    pub notifications: NotificationPreferences,
    pub push_public_key: Option<String>,
    pub share_url: Option<String>,
    pub turnstile_site_key: Option<String>,
    pub catalog_export: Option<CatalogExportInfo>,
    pub is_admin: bool,
}

#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct MemberFriendsPage {
    pub view: FriendsView,
    pub page: FriendsPage,
    pub suggestions: Option<Vec<SuggestedClimberRow>>,
}

#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct MemberFeedPage {
    pub view: FeedView,
    pub page: FeedPage,
    pub has_friends: bool,
}
