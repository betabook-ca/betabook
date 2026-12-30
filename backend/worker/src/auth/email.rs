use betabook_db::auth::{claim_welcome_email_once, get_referrer_for_user, insert_friend_request};
use betabook_db::social::friend_request_email_address;
use betabook_domain::email_template::{EmailLink, render_email};

use crate::mail::{Mail, send_mail};
use crate::state::{ApiError, AppState};

async fn deliver_email(
    state: &AppState,
    to: &str,
    subject: &str,
    title: &str,
    text: &str,
    links: &[EmailLink<'_>],
    show_link_urls: bool,
) -> Result<(), ApiError> {
    let rendered = render_email(&state.auth_url(), title, text, links, show_link_urls);
    send_mail(
        state,
        &Mail {
            to,
            subject,
            text: &rendered.text,
            html: Some(&rendered.html),
            reply_to: None,
        },
    )
    .await
}

pub async fn send_verification_email(
    state: &AppState,
    to: &str,
    url: &str,
) -> Result<(), ApiError> {
    let text = format!("Click the link below to verify your email address:\n\n{url}");
    let links = [EmailLink {
        href: url,
        label: "Verify email",
    }];
    deliver_email(
        state,
        to,
        "Verify your Betabook email",
        "Verify your email",
        &text,
        &links,
        true,
    )
    .await
}

pub async fn send_reset_password_email(
    state: &AppState,
    to: &str,
    url: &str,
) -> Result<(), ApiError> {
    let text = format!("Click the link below to reset your password:\n\n{url}");
    let links = [EmailLink {
        href: url,
        label: "Reset password",
    }];
    deliver_email(
        state,
        to,
        "Reset your Betabook password",
        "Reset your password",
        &text,
        &links,
        true,
    )
    .await
}

async fn send_welcome_email(state: &AppState, to: &str, name: &str) -> Result<(), ApiError> {
    let base = state.auth_url().trim_end_matches('/').to_string();
    let import_url = format!("{base}/account/import");
    let contact_url = format!("{base}/contact");
    let text = [
        format!("Hi {name},"),
        "Your email is verified — welcome to Betabook, a climbing logbook and crag database for keeping the routes you've climbed and the places you climbed them.".to_string(),
        "Somewhere to start:".to_string(),
        format!("Already logging sends somewhere else? Export a CSV and bring the whole history across.\n{import_url}"),
        format!("Search for a climb and log your first send.\n{base}"),
        format!("Betabook is free, ad-free, and source available. Questions or corrections? Get in touch:\n{contact_url}"),
    ]
    .join("\n\n");

    let links = [
        EmailLink {
            href: &import_url,
            label: "Import your sends",
        },
        EmailLink {
            href: &base,
            label: "Log your first send",
        },
        EmailLink {
            href: &contact_url,
            label: "Get in touch",
        },
    ];
    deliver_email(
        state,
        to,
        "Welcome to Betabook",
        "Welcome to Betabook",
        &text,
        &links,
        false,
    )
    .await
}

pub async fn send_friend_request_email(
    state: &AppState,
    to: &str,
    requester_name: &str,
) -> Result<(), ApiError> {
    let base = state.auth_url().trim_end_matches('/').to_string();
    let requests_url = format!("{base}/friends?view=requests");
    let settings_url = format!("{base}/account#notifications");
    let text = format!(
        "{requester_name} sent you a friend request on Betabook.\n\nAccept or decline the request:\n{requests_url}\n\nTo stop these emails, turn them off in your notification settings:\n{settings_url}"
    );
    let links = [
        EmailLink {
            href: &requests_url,
            label: "View friend requests",
        },
        EmailLink {
            href: &settings_url,
            label: "Manage email notifications",
        },
    ];
    deliver_email(
        state,
        to,
        "New friend request on Betabook",
        "New friend request",
        &text,
        &links,
        true,
    )
    .await
}

pub async fn welcome_new_account_once(state: &AppState, user_id: &str, email: &str, name: &str) {
    let now = state.now_ms();
    match claim_welcome_email_once(state.db(), user_id, now).await {
        Ok(true) => {}
        Ok(false) => return,
        Err(err) => {
            crate::observability::background_error("welcome_claim", err);
            return;
        }
    }

    if let Ok(Some(referrer)) = get_referrer_for_user(state.db(), user_id).await
        && matches!(
            insert_friend_request(state.db(), user_id, &referrer.id).await,
            Ok(true)
        )
    {
        crate::routes::push::friend_request(state, user_id, name, &referrer.id);
        if let Ok(Some(to)) = friend_request_email_address(state.db(), &referrer.id).await
            && let Err(err) = send_friend_request_email(state, &to, name).await
        {
            crate::observability::background_error("referral_email", err);
        }
    }

    if let Err(err) = send_welcome_email(state, email, name).await {
        crate::observability::background_error("welcome_email", err);
    }
}

pub async fn notify_moderation_decision(
    state: &AppState,
    message: &betabook_db::moderation::DecisionEmail,
) -> Result<(), ApiError> {
    let decision = if message.approved {
        "approved"
    } else {
        "rejected"
    };
    let subject = format!("Your change request was {decision}");
    let mut text = format!(
        "Hi {},\n\nAn admin has {decision} your request: {}",
        message.name, message.summary
    );
    for detail in &message.details {
        text.push_str(&format!("\n- {detail}"));
    }
    if let Some(note) = &message.note {
        text.push_str(&format!("\n\nNote from the admin: {note}"));
    }
    let href = format!("{}{}", state.auth_url().trim_end_matches('/'), message.href);
    text.push_str(&format!("\n\n{href}"));
    deliver_email(
        state,
        &message.email,
        &subject,
        &subject,
        &text,
        &[EmailLink {
            href: &href,
            label: "View in Betabook",
        }],
        false,
    )
    .await
}
