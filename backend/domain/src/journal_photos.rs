//! See docs/features/journal-photos.md.

use hmac::{Hmac, KeyInit, Mac};
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;
use time::OffsetDateTime;

pub const MAX_JOURNAL_PHOTOS_PER_ENTRY: usize = 4;
pub const MAX_JOURNAL_PHOTO_UPLOADS_PER_MONTH: i64 = 30;
pub const JOURNAL_PHOTO_UPLOADS_HINT_FROM: i64 = 25;
pub const MAX_JOURNAL_PHOTO_BYTES_PER_USER: i64 = 100 * 1024 * 1024;
pub const JOURNAL_PHOTO_STORAGE_CEILING_BYTES: i64 = 9 * 1024 * 1024 * 1024;
pub const JOURNAL_PHOTO_LONG_EDGE: u32 = 1600;
pub const JOURNAL_PHOTO_QUALITY: u8 = 80;
pub const MAX_JOURNAL_PHOTO_UPLOAD_BYTES: usize = 3 * 1024 * 1024;
pub const JOURNAL_PHOTO_CONTENT_TYPE: &str = "image/webp";
/// Browsers that can't encode WebP from a canvas, such as Safari, upload a
/// JPEG instead; the stored photo is always WebP.
pub const ACCEPTED_JOURNAL_PHOTO_TYPES: [&str; 3] = ["image/webp", "image/jpeg", "image/png"];
/// Longer than any form is plausibly left open, since a save can only attach
/// a photo that still exists.
pub const UNATTACHED_PHOTO_TTL_MS: i64 = 7 * 24 * 60 * 60 * 1000;

/// Every URL signed within one window is identical, so the browser cache
/// serves repeat views; each stays valid for one to two hours after signing.
pub const PHOTO_URL_WINDOW_SECONDS: i64 = 3600;
pub const PHOTO_URL_LIFETIME_SECONDS: i64 = 2 * PHOTO_URL_WINDOW_SECONDS;
pub const JOURNAL_PHOTO_CACHE_CONTROL: &str = "private, max-age=7200, immutable";

pub const JOURNAL_PHOTO_FALLBACK_PATH: &str = "/api/journal-photos/";

type HmacSha256 = Hmac<Sha256>;

pub fn journal_photo_key(user_id: &str, random: &[u8]) -> String {
    crate::profile_photo::profile_photo_key(user_id, random)
}

pub fn is_journal_photo_key(key: &str) -> bool {
    crate::profile_photo::is_profile_photo_key(key)
}

/// Local seed data stores `seed:` and a public placeholder image's URL in
/// place of an object key, since `pnpm seed` writes rows without uploading.
/// No upload produces one, and the Worker honours it only on a local origin.
pub const SEED_PHOTO_KEY_PREFIX: &str = "seed:";

pub fn seed_photo_url(key: &str) -> Option<&str> {
    key.strip_prefix(SEED_PHOTO_KEY_PREFIX)
        .filter(|url| url.starts_with("https://"))
}

/// The monthly upload allowance resets at the start of each UTC month.
pub fn upload_month(now_ms: i64) -> String {
    let date = OffsetDateTime::from_unix_timestamp(now_ms.div_euclid(1000))
        .unwrap_or(OffsetDateTime::UNIX_EPOCH);
    format!("{:04}-{:02}", date.year(), u8::from(date.month()))
}

pub fn webp_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.len() < 30 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WEBP" {
        return None;
    }
    let chunk = &bytes[12..16];
    let data = &bytes[20..];
    match chunk {
        b"VP8 " => {
            if data.len() < 10 || data[3..6] != [0x9d, 0x01, 0x2a] {
                return None;
            }
            let width = u32::from(u16::from_le_bytes([data[6], data[7]]) & 0x3fff);
            let height = u32::from(u16::from_le_bytes([data[8], data[9]]) & 0x3fff);
            Some((width, height))
        }
        b"VP8L" => {
            if data.len() < 5 || data[0] != 0x2f {
                return None;
            }
            let bits = u32::from_le_bytes([data[1], data[2], data[3], data[4]]);
            Some(((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1))
        }
        b"VP8X" => {
            if data.len() < 10 {
                return None;
            }
            let width = u32::from_le_bytes([data[4], data[5], data[6], 0]) + 1;
            let height = u32::from_le_bytes([data[7], data[8], data[9], 0]) + 1;
            Some((width, height))
        }
        _ => None,
    }
    .filter(|&(w, h)| w > 0 && h > 0)
}

pub fn upload_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    webp_dimensions(bytes)
        .or_else(|| png_dimensions(bytes))
        .or_else(|| jpeg_dimensions(bytes))
}

fn png_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.len() < 24
        || !bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a])
        || &bytes[12..16] != b"IHDR"
    {
        return None;
    }
    let width = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
    let height = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
    (width > 0 && height > 0).then_some((width, height))
}

fn jpeg_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if !bytes.starts_with(&[0xff, 0xd8]) {
        return None;
    }
    let mut pos = 2;
    while pos + 4 <= bytes.len() {
        if bytes[pos] != 0xff {
            return None;
        }
        let marker = bytes[pos + 1];
        if marker == 0xff {
            pos += 1;
            continue;
        }
        if matches!(marker, 0x01 | 0xd0..=0xd7) {
            pos += 2;
            continue;
        }
        let length = usize::from(u16::from_be_bytes([bytes[pos + 2], bytes[pos + 3]]));
        let is_frame = matches!(marker, 0xc0..=0xcf) && !matches!(marker, 0xc4 | 0xc8 | 0xcc);
        if is_frame {
            let frame = bytes.get(pos + 5..pos + 9)?;
            let height = u32::from(u16::from_be_bytes([frame[0], frame[1]]));
            let width = u32::from(u16::from_be_bytes([frame[2], frame[3]]));
            return (width > 0 && height > 0).then_some((width, height));
        }
        if length < 2 {
            return None;
        }
        pos += 2 + length;
    }
    None
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PhotoUrlWindow {
    pub signed_at: i64,
    pub expires_at: i64,
}

impl PhotoUrlWindow {
    pub fn at(now_ms: i64) -> Self {
        let now = now_ms.div_euclid(1000);
        let signed_at = now - now.rem_euclid(PHOTO_URL_WINDOW_SECONDS);
        Self {
            signed_at,
            expires_at: signed_at + PHOTO_URL_LIFETIME_SECONDS,
        }
    }

    pub fn valid_until_ms(&self) -> i64 {
        self.expires_at * 1000
    }
}

/// Read-only credentials for R2's S3 endpoint. Presigned URLs work only on
/// `<account>.r2.cloudflarestorage.com`, never on a custom domain.
#[derive(Debug, Clone)]
pub struct R2ReadCredentials {
    pub account_id: String,
    pub bucket: String,
    pub access_key_id: String,
    pub secret_access_key: String,
}

impl R2ReadCredentials {
    pub fn presigned_get(&self, key: &str, window: PhotoUrlWindow) -> String {
        let host = format!("{}.r2.cloudflarestorage.com", self.account_id);
        let path = format!(
            "/{}/{}",
            uri_encode(&self.bucket, false),
            uri_encode(key, true)
        );
        presigned_get_url(&PresignRequest {
            host: &host,
            path: &path,
            region: "auto",
            access_key_id: &self.access_key_id,
            secret_access_key: &self.secret_access_key,
            signed_at: window.signed_at,
            expires_in: PHOTO_URL_LIFETIME_SECONDS,
        })
    }
}

struct PresignRequest<'a> {
    host: &'a str,
    path: &'a str,
    region: &'a str,
    access_key_id: &'a str,
    secret_access_key: &'a str,
    signed_at: i64,
    expires_in: i64,
}

#[expect(clippy::expect_used, reason = "HMAC-SHA256 accepts any key length")]
fn hmac(key: &[u8], message: &[u8]) -> Vec<u8> {
    let mut mac = HmacSha256::new_from_slice(key).expect("HMAC accepts keys of any length");
    mac.update(message);
    mac.finalize().into_bytes().to_vec()
}

/// AWS Signature Version 4 in the query string, signing only `host`.
fn presigned_get_url(req: &PresignRequest<'_>) -> String {
    let when =
        OffsetDateTime::from_unix_timestamp(req.signed_at).unwrap_or(OffsetDateTime::UNIX_EPOCH);
    let amz_date = format!(
        "{:04}{:02}{:02}T{:02}{:02}{:02}Z",
        when.year(),
        u8::from(when.month()),
        when.day(),
        when.hour(),
        when.minute(),
        when.second()
    );
    let date = &amz_date[..8];
    let scope = format!("{date}/{}/s3/aws4_request", req.region);
    let credential = format!("{}/{scope}", req.access_key_id);
    let query = format!(
        "X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential={}&X-Amz-Date={amz_date}&X-Amz-Expires={}&X-Amz-SignedHeaders=host",
        uri_encode(&credential, false),
        req.expires_in
    );
    let canonical = format!(
        "GET\n{}\n{query}\nhost:{}\n\nhost\nUNSIGNED-PAYLOAD",
        req.path, req.host
    );
    let string_to_sign = format!(
        "AWS4-HMAC-SHA256\n{amz_date}\n{scope}\n{}",
        hex::encode(Sha256::digest(canonical.as_bytes()))
    );
    let mut key = hmac(
        format!("AWS4{}", req.secret_access_key).as_bytes(),
        date.as_bytes(),
    );
    for part in [req.region, "s3", "aws4_request"] {
        key = hmac(&key, part.as_bytes());
    }
    let signature = hex::encode(hmac(&key, string_to_sign.as_bytes()));
    format!(
        "https://{}{}?{query}&X-Amz-Signature={signature}",
        req.host, req.path
    )
}

fn uri_encode(value: &str, keep_slash: bool) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                out.push(char::from(byte));
            }
            b'/' if keep_slash => out.push('/'),
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

/// Without R2 credentials (local development, workerd tests, or before the
/// token is provisioned) the Worker serves photos itself behind a URL carrying
/// the same expiry, signed with the session secret.
pub fn fallback_photo_url(key: &str, window: PhotoUrlWindow, secret: &str) -> String {
    let signature = fallback_signature(key, window.expires_at, secret);
    format!(
        "{JOURNAL_PHOTO_FALLBACK_PATH}{key}?expires={}&signature={signature}",
        window.expires_at
    )
}

pub fn verify_fallback_photo_url(
    key: &str,
    expires_at: i64,
    signature: &str,
    secret: &str,
    now_ms: i64,
) -> bool {
    if now_ms.div_euclid(1000) >= expires_at
        || expires_at - now_ms.div_euclid(1000) > PHOTO_URL_LIFETIME_SECONDS
    {
        return false;
    }
    let expected = fallback_signature(key, expires_at, secret);
    expected.as_bytes().ct_eq(signature.as_bytes()).into()
}

fn fallback_signature(key: &str, expires_at: i64, secret: &str) -> String {
    hex::encode(hmac(
        secret.as_bytes(),
        format!("journal-photo\n{key}\n{expires_at}").as_bytes(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn presigned_url_matches_the_aws_cli() {
        let creds = R2ReadCredentials {
            account_id: "0123456789abcdef0123456789abcdef".into(),
            bucket: "betabook-journal-photos".into(),
            access_key_id: "AKIDEXAMPLE0000000000".into(),
            secret_access_key: "wJalrXUtnFEMIK7MDENGbPxRfiCYEXAMPLEKEY000".into(),
        };
        // `aws s3 presign --expires-in 7200` with path-style addressing at
        // 2026-11-28T17:46:05Z, against these credentials.
        let window = PhotoUrlWindow {
            signed_at: 1_795_887_965,
            expires_at: 1_795_887_965 + PHOTO_URL_LIFETIME_SECONDS,
        };
        assert_eq!(
            creds.presigned_get("user_1/0123456789abcdef0123456789abcdef.webp", window),
            "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/betabook-journal-photos/user_1/0123456789abcdef0123456789abcdef.webp?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIDEXAMPLE0000000000%2F20261128%2Fauto%2Fs3%2Faws4_request&X-Amz-Date=20261128T174605Z&X-Amz-Expires=7200&X-Amz-SignedHeaders=host&X-Amz-Signature=ee9c479b412dc34f3f411b098bda48d83053645d989180ee28bea85524efbcb1"
        );
    }

    #[test]
    fn urls_are_stable_within_an_hour_and_change_across_hours() {
        let start = 1_795_885_200_000;
        let a = PhotoUrlWindow::at(start);
        let b = PhotoUrlWindow::at(start + 3_599_999);
        let c = PhotoUrlWindow::at(start + 3_600_000);
        assert_eq!(a, b);
        assert_ne!(a, c);
        assert_eq!(a.expires_at - a.signed_at, 7200);
        assert_eq!(
            fallback_photo_url("u/k.webp", a, "s"),
            fallback_photo_url("u/k.webp", b, "s")
        );
    }

    #[test]
    fn fallback_signature_checks_key_expiry_and_secret() {
        let now = 1_795_885_200_000;
        let window = PhotoUrlWindow::at(now);
        let url = fallback_photo_url("u/k.webp", window, "secret");
        let signature = url.rsplit_once("signature=").map(|(_, s)| s).unwrap_or("");
        assert!(verify_fallback_photo_url(
            "u/k.webp",
            window.expires_at,
            signature,
            "secret",
            now
        ));
        assert!(!verify_fallback_photo_url(
            "u/other.webp",
            window.expires_at,
            signature,
            "secret",
            now
        ));
        assert!(!verify_fallback_photo_url(
            "u/k.webp",
            window.expires_at,
            signature,
            "other",
            now
        ));
        assert!(!verify_fallback_photo_url(
            "u/k.webp",
            window.expires_at,
            signature,
            "secret",
            window.expires_at * 1000
        ));
        assert!(!verify_fallback_photo_url(
            "u/k.webp",
            window.expires_at + 3600,
            signature,
            "secret",
            now
        ));
    }

    #[test]
    fn reads_webp_dimensions() {
        let mut lossy = b"RIFF\0\0\0\0WEBPVP8 \0\0\0\0".to_vec();
        lossy.extend_from_slice(&[0, 0, 0, 0x9d, 0x01, 0x2a]);
        lossy.extend_from_slice(&1600u16.to_le_bytes());
        lossy.extend_from_slice(&1200u16.to_le_bytes());
        assert_eq!(webp_dimensions(&lossy), Some((1600, 1200)));

        let mut lossless = b"RIFF\0\0\0\0WEBPVP8L\0\0\0\0".to_vec();
        let bits: u32 = (640 - 1) | ((480 - 1) << 14);
        lossless.push(0x2f);
        lossless.extend_from_slice(&bits.to_le_bytes());
        lossless.extend_from_slice(&[0; 5]);
        assert_eq!(webp_dimensions(&lossless), Some((640, 480)));

        let mut extended = b"RIFF\0\0\0\0WEBPVP8X\0\0\0\0".to_vec();
        extended.extend_from_slice(&[0, 0, 0, 0]);
        extended.extend_from_slice(&(1199u32.to_le_bytes()[..3]));
        extended.extend_from_slice(&(899u32.to_le_bytes()[..3]));
        assert_eq!(webp_dimensions(&extended), Some((1200, 900)));

        assert_eq!(
            webp_dimensions(b"RIFF\0\0\0\0WEBPJUNK\0\0\0\0\0\0\0\0\0\0\0\0\0\0"),
            None
        );
        assert_eq!(webp_dimensions(&[0xff, 0xd8, 0xff]), None);
    }

    #[test]
    fn reads_png_and_jpeg_dimensions() {
        let mut png = vec![0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13];
        png.extend_from_slice(b"IHDR");
        png.extend_from_slice(&2048u32.to_be_bytes());
        png.extend_from_slice(&1536u32.to_be_bytes());
        assert_eq!(upload_dimensions(&png), Some((2048, 1536)));

        let mut jpeg = vec![0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0, 0];
        jpeg.extend_from_slice(&[0xff, 0xc4, 0x00, 0x03, 0]);
        jpeg.extend_from_slice(&[0xff, 0xc2, 0x00, 0x11, 0x08]);
        jpeg.extend_from_slice(&1536u16.to_be_bytes());
        jpeg.extend_from_slice(&2048u16.to_be_bytes());
        assert_eq!(upload_dimensions(&jpeg), Some((2048, 1536)));

        assert_eq!(upload_dimensions(&[0xff, 0xd8, 0xff, 0xd9]), None);
        assert_eq!(upload_dimensions(b"GIF89a"), None);
    }

    #[test]
    fn upload_month_is_utc() {
        assert_eq!(upload_month(1_795_887_965_000), "2026-11");
        assert_eq!(upload_month(1_798_761_599_000), "2026-12");
        assert_eq!(upload_month(1_798_761_600_000), "2027-01");
    }
}
