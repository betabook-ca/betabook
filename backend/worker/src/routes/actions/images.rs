use super::{action_err, action_ok, allow_rate_limit};
use crate::state::{ApiError, AppState};
use axum::response::Response;
use betabook_db::auth::AuthSession;
use betabook_db::social::{get_user_profile, replace_user_image};
use betabook_domain::profile_photo::{
    ACCEPTED_PROFILE_PHOTO_TYPES, MAX_PROFILE_PHOTO_BYTES, PROFILE_PHOTO_CACHE_CONTROL,
    PROFILE_PHOTO_CONTENT_TYPE, PROFILE_PHOTO_PIXELS, PROFILE_PHOTO_QUALITY, profile_photo_key,
    profile_photo_key_owned_by, profile_photo_path, sniff_image_type,
};
use sha2::{Digest, Sha256};
use worker::HttpMetadata;
use worker::js_sys::{self, Array, Function, Object, Promise, Reflect, Uint8Array};
use worker::wasm_bindgen::{JsCast, JsValue};
use worker::wasm_bindgen_futures::JsFuture;

pub(super) struct UploadedPart {
    pub(super) content_type: Option<String>,
    pub(super) data: Vec<u8>,
}

fn find_bytes(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack
        .windows(needle.len())
        .position(|window| window == needle)
}

pub(super) fn extract_multipart_field(
    body: &[u8],
    content_type: &str,
    field_name: &str,
) -> Option<UploadedPart> {
    let boundary = content_type.split(';').find_map(|part| {
        let trimmed = part.trim();
        trimmed
            .strip_prefix("boundary=")
            .map(|b| b.trim_matches('"').to_string())
    })?;
    let delimiter = format!("--{boundary}");
    let delim_bytes = delimiter.as_bytes();
    let mut pos = find_bytes(body, delim_bytes)?;
    pos += delim_bytes.len();

    while pos < body.len() {
        if body[pos..].starts_with(b"--") {
            break;
        }
        if body[pos..].starts_with(b"\r\n") {
            pos += 2;
        } else if body[pos..].starts_with(b"\n") {
            pos += 1;
        }

        let next_delim_rel = find_bytes(&body[pos..], delim_bytes)?;
        let part = &body[pos..pos + next_delim_rel];
        let (header_end, sep_len) = if let Some(idx) = find_bytes(part, b"\r\n\r\n") {
            (idx, 4)
        } else if let Some(idx) = find_bytes(part, b"\n\n") {
            (idx, 2)
        } else {
            pos += next_delim_rel + delim_bytes.len();
            continue;
        };

        let header_str = String::from_utf8_lossy(&part[..header_end]);
        let mut matches_name = false;
        let mut part_content_type = None;
        for line in header_str.lines() {
            let lower = line.to_ascii_lowercase();
            if lower.starts_with("content-disposition:")
                && line.contains(&format!("name=\"{field_name}\""))
            {
                matches_name = true;
            }
            if lower.starts_with("content-type:") {
                let raw_ct = line.split_once(':').map(|(_, val)| val.trim().to_string());
                part_content_type = raw_ct;
            }
        }
        if matches_name {
            let mut data = &part[header_end + sep_len..];
            if data.ends_with(b"\r\n") {
                data = &data[..data.len() - 2];
            } else if data.ends_with(b"\n") {
                data = &data[..data.len() - 1];
            }
            return Some(UploadedPart {
                content_type: part_content_type,
                data: data.to_vec(),
            });
        }
        pos += next_delim_rel + delim_bytes.len();
    }
    None
}

pub(crate) struct ImageTransform {
    pub width: u32,
    pub height: u32,
    pub fit: &'static str,
    pub quality: u8,
}

/// Re-encodes an upload to WebP through the Images binding, spending one
/// transformation of the monthly allowance.
pub(crate) async fn transform_image(
    state: &AppState,
    raw_bytes: &[u8],
    spec: ImageTransform,
) -> Result<Vec<u8>, String> {
    let images_val = Reflect::get(state.env(), &JsValue::from_str("IMAGES")).map_err(|_| {
        "Photo uploads are unavailable right now. Please try again later.".to_string()
    })?;
    if images_val.is_undefined() || images_val.is_null() {
        return Err("Photo uploads are unavailable right now. Please try again later.".to_string());
    }

    let u8_arr = Uint8Array::from(raw_bytes);
    let resp_ctor =
        Reflect::get(&js_sys::global(), &JsValue::from_str("Response")).map_err(|_| {
            "Couldn't prepare that photo. Try a different one, or a JPEG or PNG.".to_string()
        })?;
    let resp_fn: Function = resp_ctor.dyn_into().map_err(|_| {
        "Couldn't prepare that photo. Try a different one, or a JPEG or PNG.".to_string()
    })?;
    let source_resp = Reflect::construct(&resp_fn, &Array::of1(&u8_arr)).map_err(|_| {
        "Couldn't prepare that photo. Try a different one, or a JPEG or PNG.".to_string()
    })?;
    let stream = Reflect::get(&source_resp, &JsValue::from_str("body")).map_err(|_| {
        "Couldn't prepare that photo. Try a different one, or a JPEG or PNG.".to_string()
    })?;

    let input_fn: Function = Reflect::get(&images_val, &JsValue::from_str("input"))
        .and_then(|v| v.dyn_into())
        .map_err(|_| {
            "Photo uploads are unavailable right now. Please try again later.".to_string()
        })?;
    let mut pipeline = input_fn.call1(&images_val, &stream).map_err(|_| {
        "Couldn't prepare that photo. Try a different one, or a JPEG or PNG.".to_string()
    })?;

    let transform_opts = Object::new();
    let _ = Reflect::set(
        &transform_opts,
        &JsValue::from_str("width"),
        &JsValue::from_f64(f64::from(spec.width)),
    );
    let _ = Reflect::set(
        &transform_opts,
        &JsValue::from_str("height"),
        &JsValue::from_f64(f64::from(spec.height)),
    );
    let _ = Reflect::set(
        &transform_opts,
        &JsValue::from_str("fit"),
        &JsValue::from_str(spec.fit),
    );
    let transform_fn: Function = Reflect::get(&pipeline, &JsValue::from_str("transform"))
        .and_then(|v| v.dyn_into())
        .map_err(|_| {
            "Couldn't prepare that photo. Try a different one, or a JPEG or PNG.".to_string()
        })?;
    pipeline = transform_fn
        .call1(&pipeline, &transform_opts)
        .map_err(|_| {
            "Couldn't prepare that photo. Try a different one, or a JPEG or PNG.".to_string()
        })?;

    let output_opts = Object::new();
    let _ = Reflect::set(
        &output_opts,
        &JsValue::from_str("format"),
        &JsValue::from_str(PROFILE_PHOTO_CONTENT_TYPE),
    );
    let _ = Reflect::set(
        &output_opts,
        &JsValue::from_str("quality"),
        &JsValue::from_f64(f64::from(spec.quality)),
    );
    let output_fn: Function = Reflect::get(&pipeline, &JsValue::from_str("output"))
        .and_then(|v| v.dyn_into())
        .map_err(|_| {
            "Couldn't prepare that photo. Try a different one, or a JPEG or PNG.".to_string()
        })?;
    let out_promise_val = output_fn.call1(&pipeline, &output_opts).map_err(|_| {
        "Couldn't prepare that photo. Try a different one, or a JPEG or PNG.".to_string()
    })?;
    let out_promise: Promise = out_promise_val.dyn_into().map_err(|_| {
        "Couldn't prepare that photo. Try a different one, or a JPEG or PNG.".to_string()
    })?;
    let result_val = JsFuture::from(out_promise).await.map_err(|_| {
        "Couldn't prepare that photo. Try a different one, or a JPEG or PNG.".to_string()
    })?;

    let response_fn: Function = Reflect::get(&result_val, &JsValue::from_str("response"))
        .and_then(|v| v.dyn_into())
        .map_err(|_| {
            "Couldn't prepare that photo. Try a different one, or a JPEG or PNG.".to_string()
        })?;
    let out_resp = response_fn.call0(&result_val).map_err(|_| {
        "Couldn't prepare that photo. Try a different one, or a JPEG or PNG.".to_string()
    })?;
    let ab_fn: Function = Reflect::get(&out_resp, &JsValue::from_str("arrayBuffer"))
        .and_then(|v| v.dyn_into())
        .map_err(|_| {
            "Couldn't prepare that photo. Try a different one, or a JPEG or PNG.".to_string()
        })?;
    let ab_promise: Promise = ab_fn
        .call0(&out_resp)
        .and_then(|v| v.dyn_into())
        .map_err(|_| {
            "Couldn't prepare that photo. Try a different one, or a JPEG or PNG.".to_string()
        })?;
    let buf = JsFuture::from(ab_promise).await.map_err(|_| {
        "Couldn't prepare that photo. Try a different one, or a JPEG or PNG.".to_string()
    })?;
    Ok(Uint8Array::new(&buf).to_vec())
}

pub(super) async fn handle_upload_profile_photo(
    state: &AppState,
    session: &AuthSession,
    content_type: &str,
    raw_body: &[u8],
) -> Result<Response, ApiError> {
    let Some(part) = extract_multipart_field(raw_body, content_type, "photo") else {
        return Ok(action_err("Choose a photo to upload."));
    };
    if part.data.is_empty() {
        return Ok(action_err(
            "That file doesn't look like an image we can read. Try a JPEG, PNG or WebP.",
        ));
    }
    if part.data.len() > MAX_PROFILE_PHOTO_BYTES {
        return Ok(action_err("That photo is too large — pick one under 3 MB."));
    }
    if !part
        .content_type
        .as_deref()
        .is_some_and(|ct| ACCEPTED_PROFILE_PHOTO_TYPES.contains(&ct))
    {
        return Ok(action_err(
            "Profile photos must be a JPEG, PNG or WebP image.",
        ));
    }
    if sniff_image_type(&part.data).is_none() {
        return Ok(action_err(
            "That file doesn't look like an image we can read. Try a JPEG, PNG or WebP.",
        ));
    }

    let Ok(bucket) = state.env().bucket("PROFILE_PHOTOS") else {
        return Ok(action_err(
            "Photo uploads are unavailable right now. Please try again later.",
        ));
    };

    if !allow_rate_limit(state, "PROFILE_PHOTO_RATE_LIMITER", &session.user.id).await {
        return Ok(action_err(
            "That's a lot of photos at once — try again in a minute.",
        ));
    }

    let encoded = match transform_image(
        state,
        &part.data,
        ImageTransform {
            width: PROFILE_PHOTO_PIXELS,
            height: PROFILE_PHOTO_PIXELS,
            fit: "cover",
            quality: PROFILE_PHOTO_QUALITY,
        },
    )
    .await
    {
        Ok(bytes) => bytes,
        Err(msg) => return Ok(action_err(msg)),
    };

    let digest = Sha256::digest(&encoded);
    let owner = &session.user.id;
    let content_key = profile_photo_key(owner, &digest);
    if let Some(current_key) = profile_photo_key_owned_by(session.user.image.as_deref(), owner)
        && let Some(stored) = bucket.head(current_key).await?
        && (current_key == content_key
            || stored.custom_metadata()?.get("contentKey") == Some(&content_key))
    {
        return Ok(action_ok());
    }

    // A retired key can have a delete in flight. Allocate a fresh immutable
    // generation even when restoring the bytes of a previously removed image.
    let generation = betabook_domain::password::random_bytes(16).map_err(ApiError::internal)?;
    let key = profile_photo_key(owner, &generation);
    bucket
        .put(&key, encoded)
        .custom_metadata(std::collections::HashMap::from([(
            "contentKey".into(),
            content_key,
        )]))
        .http_metadata(HttpMetadata {
            content_type: Some(PROFILE_PHOTO_CONTENT_TYPE.to_string()),
            cache_control: Some(PROFILE_PHOTO_CACHE_CONTROL.to_string()),
            content_language: None,
            content_disposition: None,
            content_encoding: None,
            cache_expiry: None,
        })
        .execute()
        .await?;

    let path = profile_photo_path(&key);
    let previous = match replace_user_image(state.db(), owner, Some(&path), state.now_ms()).await {
        Ok(previous) => previous,
        Err(err) => {
            // If the D1 response was lost, the new object may already be live.
            if let Ok(current) = get_user_profile(state.db(), owner).await
                && !current.is_some_and(|user| user.image.as_deref() == Some(&path))
            {
                crate::observability::report_failure(
                    "profile_photo_delete",
                    bucket.delete(&key).await,
                );
            }
            return Err(err.into());
        }
    };
    if let Some(old_key) = profile_photo_key_owned_by(previous.as_deref(), owner) {
        crate::observability::report_failure("profile_photo_delete", bucket.delete(old_key).await);
    }

    Ok(action_ok())
}
