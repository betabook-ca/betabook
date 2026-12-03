#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct AuthBasicUser {
    pub id: String,
    pub email: String,
    pub name: String,
    pub email_verified: bool,
}

#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct AuthLoginUser {
    pub id: String,
    pub email: String,
    pub name: String,
    pub email_verified: bool,
    pub image: Option<String>,
    pub role: Option<String>,
}

#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct SignInResult {
    pub redirect: bool,
    pub token: String,
    pub user: AuthLoginUser,
}

#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct SignUpResult {
    pub token: (),
    pub user: AuthBasicUser,
}

#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct SocialRedirect {
    pub url: String,
    pub redirect: bool,
}

#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct AuthStatus {
    pub status: bool,
}

#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct AuthSuccess {
    pub success: bool,
}

#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct TermsAccepted {
    pub ok: bool,
}

#[derive(serde::Serialize)]
#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub(crate) struct TermsStatus {
    pub user_id: Option<String>,
    pub required: bool,
    pub version: String,
    pub version_label: String,
    pub previous_version: Option<String>,
}
