/** Stable application binding contract. `wrangler types` remains useful for
 * auditing the complete platform surface, but builds and tests must not
 * depend on a gitignored, machine-local generated file. */
interface CloudflareEnv {
  ASSETS: Fetcher;
  DB: D1Database;
  CATALOG_EXPORTS: R2Bucket;
  PROFILE_PHOTOS: R2Bucket;
  JOURNAL_PHOTOS: R2Bucket;
  IMAGES: ImagesBinding;
  CATALOG_RATE_LIMITER: RateLimit;
  EMAIL: SendEmail;
  CONTACT_RATE_LIMITER: RateLimit;
  JOURNAL_RATE_LIMITER: RateLimit;
  FRIENDSHIP_RATE_LIMITER: RateLimit;
  VERIFICATION_RESEND_RATE_LIMITER: RateLimit;
  PROFILE_PHOTO_RATE_LIMITER: RateLimit;
  JOURNAL_PHOTO_RATE_LIMITER: RateLimit;
  CLIMB_LIST_RATE_LIMITER: RateLimit;
  PUSH_SUBSCRIPTION_RATE_LIMITER: RateLimit;
  CLIENT_ERROR_RATE_LIMITER: RateLimit;
  BETTER_AUTH_URL: string;
  BETTER_AUTH_SECRET: string;
  RESEND_API_KEY?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  CLOUDFLARE_USAGE_ACCOUNT_ID?: string;
  CLOUDFLARE_USAGE_API_TOKEN?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT: string;
  R2_ACCOUNT_ID: string;
  R2_PHOTO_ACCESS_KEY_ID?: string;
  R2_PHOTO_SECRET_ACCESS_KEY?: string;
  /** "true" promotes the year in review every day, for local testing. */
  YEAR_REVIEW_ALWAYS_OPEN?: string;
}

declare namespace Cloudflare {
  interface Env extends CloudflareEnv {}
}
