//! Outbound email. Production sends through the Cloudflare `EMAIL` binding.
//! Resend stays as a fallback while `RESEND_API_KEY` is set, for a missing
//! binding or a failure on Cloudflare's side. Local origins keep the old behavior:
//! Resend when a key is set, otherwise the message is logged so the
//! verification link stays readable in the dev console.

use serde_json::{Value, json};
use url::Url;
use worker::Env;
use worker::email::{EmailAddress, SendEmailBuilder};

use crate::state::{ApiError, env_var, http_post_json};

const FROM_NAME: &str = "Betabook";
const FROM_ADDRESS: &str = "noreply@betabook.ca";
const BINDING: &str = "EMAIL";

pub struct Mail<'a> {
    pub to: &'a str,
    pub subject: &'a str,
    pub text: &'a str,
    pub html: Option<&'a str>,
    pub reply_to: Option<&'a str>,
}

#[derive(Debug)]
pub enum MailError {
    /// The address bounced or complained before, so retrying can't succeed.
    RecipientSuppressed,
    Failed(ApiError),
}

impl std::fmt::Display for MailError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::RecipientSuppressed => {
                f.write_str("Cloudflare rejected email: E_RECIPIENT_SUPPRESSED")
            }
            Self::Failed(error) => error.fmt(f),
        }
    }
}

impl From<ApiError> for MailError {
    fn from(error: ApiError) -> Self {
        Self::Failed(error)
    }
}

impl From<MailError> for ApiError {
    fn from(error: MailError) -> Self {
        match error {
            MailError::RecipientSuppressed => Self::internal(error),
            MailError::Failed(error) => error,
        }
    }
}

fn cloudflare_error(code: Option<&str>) -> MailError {
    match code {
        Some("E_RECIPIENT_SUPPRESSED") => MailError::RecipientSuppressed,
        code => MailError::Failed(ApiError::internal(format!(
            "Cloudflare rejected email: {}",
            code.unwrap_or("unknown")
        ))),
    }
}

#[derive(Debug, PartialEq, Eq)]
enum Transport {
    Cloudflare,
    Resend,
    DevLog,
    Unconfigured,
}

fn transport(is_local: bool, has_binding: bool, has_resend_key: bool) -> Transport {
    match (is_local, has_binding, has_resend_key) {
        (true, _, true) => Transport::Resend,
        (true, _, false) => Transport::DevLog,
        (false, true, _) => Transport::Cloudflare,
        (false, false, true) => Transport::Resend,
        (false, false, false) => Transport::Unconfigured,
    }
}

/// These failures are on Cloudflare's side: a limit, an outage, or a domain or
/// plan that cannot send yet. They say nothing about the recipient, so Resend
/// can take the message. After an outage error the first copy may still arrive,
/// and a duplicate beats a lost verification or reset link. A suppressed
/// recipient bounced or complained: sending it elsewhere would only hurt the
/// domain's reputation, as would working around a suspended account.
fn falls_back_to_resend(code: Option<&str>) -> bool {
    matches!(
        code,
        Some(
            "E_DAILY_LIMIT_EXCEEDED"
                | "E_RATE_LIMIT_EXCEEDED"
                | "E_INTERNAL_SERVER_ERROR"
                | "E_EMAIL_SENDING_NOT_READY"
                | "E_SENDER_DOMAIN_NOT_AVAILABLE"
                | "E_SENDER_DOMAIN_NOT_CONFIGURED"
                | "E_RECIPIENT_NOT_ALLOWED"
                | "E_RECIPIENT_PLAN_RESTRICTED"
        )
    )
}

fn is_local_origin(base_url: &str) -> Result<bool, ApiError> {
    let parsed = Url::parse(base_url).map_err(ApiError::internal)?;
    Ok(matches!(
        parsed.host_str(),
        Some("localhost" | "127.0.0.1" | "[::1]")
    ))
}

/// Dev servers opened from a phone use a plain http LAN address. Their binding
/// is Wrangler's simulation, which reports success without sending anything.
fn uses_binding(base_url: &str) -> Result<bool, ApiError> {
    Ok(base_url.starts_with("https://") && !is_local_origin(base_url)?)
}

fn resend_payload(mail: &Mail<'_>) -> Value {
    let mut payload = json!({
        "from": format!("{FROM_NAME} <{FROM_ADDRESS}>"),
        "to": [mail.to],
        "subject": mail.subject,
        "text": mail.text,
    });
    if let Some(html) = mail.html {
        payload["html"] = json!(html);
    }
    if let Some(reply_to) = mail.reply_to {
        payload["reply_to"] = json!(reply_to);
    }
    payload
}

pub async fn send_mail(env: &Env, base_url: &str, mail: &Mail<'_>) -> Result<(), MailError> {
    let is_local = is_local_origin(base_url)?;
    let resend_key = env_var(env, "RESEND_API_KEY");
    let binding = if uses_binding(base_url)? {
        env.send_email(BINDING).ok()
    } else {
        None
    };

    match transport(is_local, binding.is_some(), resend_key.is_some()) {
        Transport::Cloudflare => {
            let Some(binding) = binding else {
                return Err(ApiError::internal("Email binding is not configured").into());
            };
            match send_with_cloudflare(&binding, mail).await {
                Ok(()) => Ok(()),
                Err(code) => match resend_key {
                    Some(key) if falls_back_to_resend(code.as_deref()) => {
                        crate::observability::background_error(
                            "email_resend_fallback",
                            code.as_deref().unwrap_or("unknown"),
                        );
                        Ok(send_with_resend(&key, mail).await?)
                    }
                    _ => Err(cloudflare_error(code.as_deref())),
                },
            }
        }
        Transport::Resend => match resend_key {
            Some(key) => Ok(send_with_resend(&key, mail).await?),
            None => Err(ApiError::internal("Email delivery is not configured").into()),
        },
        Transport::DevLog => {
            let reply = mail
                .reply_to
                .map(|r| format!(", reply to {r}"))
                .unwrap_or_default();
            worker::console_log!(
                "[dev] {} to {}{reply}:\n{}",
                mail.subject,
                mail.to,
                mail.text
            );
            Ok(())
        }
        Transport::Unconfigured => {
            Err(ApiError::internal("Email delivery is not configured").into())
        }
    }
}

/// Returns the Cloudflare error code on failure. The error message can name
/// the recipient, so only the code leaves this function.
async fn send_with_cloudflare(
    binding: &worker::email::SendEmail,
    mail: &Mail<'_>,
) -> Result<(), Option<String>> {
    let from = EmailAddress::new(FROM_NAME, FROM_ADDRESS);
    let message = SendEmailBuilder::new_with_email_address_and_str(&from, mail.to, mail.subject);
    message.set_text(mail.text);
    if let Some(html) = mail.html {
        message.set_html(html);
    }
    if let Some(reply_to) = mail.reply_to {
        message.set_reply_to(reply_to);
    }
    binding
        .send_with_builder(&message)
        .await
        .map(|_| ())
        .map_err(|err| {
            worker::js_sys::Reflect::get(&err, &"code".into())
                .ok()
                .and_then(|code| code.as_string())
        })
}

async fn send_with_resend(api_key: &str, mail: &Mail<'_>) -> Result<(), ApiError> {
    let (status, _) = http_post_json(
        "https://api.resend.com/emails",
        Some(api_key),
        &resend_payload(mail),
    )
    .await?;
    if (200..300).contains(&status) {
        Ok(())
    } else {
        Err(ApiError::internal(format!(
            "Resend rejected email: {status}"
        )))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn production_prefers_the_binding_over_resend() {
        assert_eq!(transport(false, true, true), Transport::Cloudflare);
        assert_eq!(transport(false, true, false), Transport::Cloudflare);
        assert_eq!(transport(false, false, true), Transport::Resend);
        assert_eq!(transport(false, false, false), Transport::Unconfigured);
    }

    #[test]
    fn local_origins_never_use_the_simulated_binding() {
        assert_eq!(transport(true, true, false), Transport::DevLog);
        assert_eq!(transport(true, false, false), Transport::DevLog);
        assert_eq!(transport(true, true, true), Transport::Resend);
    }

    #[test]
    fn cloudflare_side_failures_fall_back_to_resend() {
        for code in [
            "E_DAILY_LIMIT_EXCEEDED",
            "E_RATE_LIMIT_EXCEEDED",
            "E_INTERNAL_SERVER_ERROR",
            "E_EMAIL_SENDING_NOT_READY",
            "E_SENDER_DOMAIN_NOT_AVAILABLE",
            "E_SENDER_DOMAIN_NOT_CONFIGURED",
            "E_RECIPIENT_NOT_ALLOWED",
            "E_RECIPIENT_PLAN_RESTRICTED",
        ] {
            assert!(falls_back_to_resend(Some(code)), "{code}");
        }
    }

    #[test]
    fn recipient_and_reputation_failures_do_not_fall_back() {
        for code in [
            "E_RECIPIENT_SUPPRESSED",
            "E_DELIVERY_FAILED",
            "E_ACCOUNT_SUSPENDED",
            "E_SENDER_NOT_VERIFIED",
            "E_VALIDATION_ERROR",
        ] {
            assert!(!falls_back_to_resend(Some(code)), "{code}");
        }
        assert!(!falls_back_to_resend(None));
    }

    #[test]
    fn only_a_suppressed_recipient_is_reported_as_unreachable() {
        assert!(matches!(
            cloudflare_error(Some("E_RECIPIENT_SUPPRESSED")),
            MailError::RecipientSuppressed
        ));
        for code in [Some("E_DELIVERY_FAILED"), Some("E_ACCOUNT_SUSPENDED"), None] {
            assert!(matches!(cloudflare_error(code), MailError::Failed(_)));
        }
    }

    #[test]
    fn only_deployed_https_origins_use_the_binding() {
        assert!(uses_binding("https://betabook.ca").unwrap());
        assert!(!uses_binding("http://192.168.1.20:3000").unwrap());
        assert!(!uses_binding("http://localhost:3000").unwrap());
        assert!(!uses_binding("https://localhost:3000").unwrap());
    }

    #[test]
    fn local_origins_are_recognized() {
        assert!(is_local_origin("http://localhost:3002").unwrap());
        assert!(is_local_origin("http://127.0.0.1").unwrap());
        assert!(is_local_origin("http://[::1]:8787").unwrap());
        assert!(!is_local_origin("https://betabook.ca").unwrap());
    }

    #[test]
    fn resend_payload_keeps_reply_to_and_omits_missing_html() {
        let mail = Mail {
            to: "hello@betabook.ca",
            subject: "Betabook contact: Sam",
            text: "Hi",
            html: None,
            reply_to: Some("sam@example.test"),
        };
        let payload = resend_payload(&mail);
        assert_eq!(payload["from"], "Betabook <noreply@betabook.ca>");
        assert_eq!(payload["to"], json!(["hello@betabook.ca"]));
        assert_eq!(payload["reply_to"], "sam@example.test");
        assert!(payload.get("html").is_none());
    }
}
