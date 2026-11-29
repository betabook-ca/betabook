/** Stable application binding contract. `wrangler types` remains useful for
 * auditing the complete platform surface, but builds and tests must not
 * depend on a gitignored, machine-local generated file. */
interface CloudflareEnv {
  DB: D1Database;
  CATALOG_EXPORTS: R2Bucket;
  PROFILE_PHOTOS: R2Bucket;
  JOURNAL_PHOTOS: R2Bucket;
  IMAGES: ImagesBinding;
  CONTACT_RATE_LIMITER: RateLimit;
  JOURNAL_RATE_LIMITER: RateLimit;
  FRIENDSHIP_RATE_LIMITER: RateLimit;
  PROFILE_PHOTO_RATE_LIMITER: RateLimit;
  JOURNAL_PHOTO_RATE_LIMITER: RateLimit;
  CLIMB_LIST_RATE_LIMITER: RateLimit;
  CLIENT_ERROR_RATE_LIMITER: RateLimit;
  BETTER_AUTH_URL: string;
  BETTER_AUTH_SECRET: string;
  RESEND_API_KEY: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  CLOUDFLARE_USAGE_ACCOUNT_ID?: string;
  CLOUDFLARE_USAGE_API_TOKEN?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  R2_ACCOUNT_ID: string;
  R2_PHOTO_ACCESS_KEY_ID?: string;
  R2_PHOTO_SECRET_ACCESS_KEY?: string;
  /** "true" promotes the year in review every day, for local testing. */
  YEAR_REVIEW_ALWAYS_OPEN?: string;
}

declare namespace Cloudflare {
  interface Env {
    DB: CloudflareEnv["DB"];
    CATALOG_EXPORTS: CloudflareEnv["CATALOG_EXPORTS"];
    PROFILE_PHOTOS: CloudflareEnv["PROFILE_PHOTOS"];
    JOURNAL_PHOTOS: CloudflareEnv["JOURNAL_PHOTOS"];
    IMAGES: CloudflareEnv["IMAGES"];
    CONTACT_RATE_LIMITER: CloudflareEnv["CONTACT_RATE_LIMITER"];
    JOURNAL_RATE_LIMITER: CloudflareEnv["JOURNAL_RATE_LIMITER"];
    FRIENDSHIP_RATE_LIMITER: CloudflareEnv["FRIENDSHIP_RATE_LIMITER"];
    PROFILE_PHOTO_RATE_LIMITER: CloudflareEnv["PROFILE_PHOTO_RATE_LIMITER"];
    JOURNAL_PHOTO_RATE_LIMITER: CloudflareEnv["JOURNAL_PHOTO_RATE_LIMITER"];
    CLIMB_LIST_RATE_LIMITER: CloudflareEnv["CLIMB_LIST_RATE_LIMITER"];
    CLIENT_ERROR_RATE_LIMITER: CloudflareEnv["CLIENT_ERROR_RATE_LIMITER"];
    BETTER_AUTH_URL: CloudflareEnv["BETTER_AUTH_URL"];
    BETTER_AUTH_SECRET: CloudflareEnv["BETTER_AUTH_SECRET"];
    RESEND_API_KEY: CloudflareEnv["RESEND_API_KEY"];
    GOOGLE_CLIENT_ID?: CloudflareEnv["GOOGLE_CLIENT_ID"];
    GOOGLE_CLIENT_SECRET?: CloudflareEnv["GOOGLE_CLIENT_SECRET"];
    TURNSTILE_SITE_KEY?: CloudflareEnv["TURNSTILE_SITE_KEY"];
    TURNSTILE_SECRET_KEY?: CloudflareEnv["TURNSTILE_SECRET_KEY"];
    CLOUDFLARE_USAGE_ACCOUNT_ID?: CloudflareEnv["CLOUDFLARE_USAGE_ACCOUNT_ID"];
    CLOUDFLARE_USAGE_API_TOKEN?: CloudflareEnv["CLOUDFLARE_USAGE_API_TOKEN"];
    VAPID_PRIVATE_KEY?: CloudflareEnv["VAPID_PRIVATE_KEY"];
    VAPID_SUBJECT?: CloudflareEnv["VAPID_SUBJECT"];
    R2_ACCOUNT_ID: CloudflareEnv["R2_ACCOUNT_ID"];
    R2_PHOTO_ACCESS_KEY_ID?: CloudflareEnv["R2_PHOTO_ACCESS_KEY_ID"];
    R2_PHOTO_SECRET_ACCESS_KEY?: CloudflareEnv["R2_PHOTO_SECRET_ACCESS_KEY"];
    YEAR_REVIEW_ALWAYS_OPEN?: CloudflareEnv["YEAR_REVIEW_ALWAYS_OPEN"];
  }
}
