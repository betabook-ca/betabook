# Deployment

`.github/workflows/deploy.yml` runs the checks and a production build on pull requests. Pushes to
`main`, or manual runs on `main`, also apply remote D1 migrations and deploy in the
`betabook-ca/betabook` repository.

A manual deployment mirrors the build–migrate–deploy order:

```bash
pnpm check
pnpm build
pnpm db:migrate:remote
pnpm exec wrangler deploy
```

- The release consists of `dist-spa/`, `backend/worker/build/index.js`, and its WASM module. The root `wrangler.jsonc` configures the production Worker, assets and bindings.
- CI downloads the release that passed workerd tests. `BETABOOK_PREBUILT=1` skips rebuilding when Wrangler consumes those artifacts. Local `pnpm deploy` builds from source. Apply remote migrations before a live deployment.
- Use `pnpm exec wrangler deploy --dry-run --config wrangler.jsonc` for packaging verification.

## Weekly catalog export

A cron (Mondays 06:00 UTC, `triggers.crons` in `wrangler.jsonc`) snapshots the public catalog —
areas and climbs, names, hierarchy, descriptions and grades only — into the `betabook-exports` R2
bucket, where members download it from `/account`. Only the cron writes it; there is no on-demand
trigger. Local servers never fire crons; to exercise it, run `pnpm dev` or `pnpm preview` and
request `/cdn-cgi/handler/scheduled?cron=0+6+*+*+1`.

## Secrets and infrastructure

- CI uses repository secrets `CLOUDFLARE_API_TOKEN` (also needs **Workers R2 Storage: Edit**) and
  `CLOUDFLARE_ACCOUNT_ID`.
- Worker secrets, set with `pnpm exec wrangler secret put <NAME>`: `BETTER_AUTH_SECRET`,
  `TURNSTILE_SECRET_KEY`, optional `RESEND_API_KEY`, optional Google OAuth credentials, and optional
  `CLOUDFLARE_USAGE_ACCOUNT_ID` / `CLOUDFLARE_USAGE_API_TOKEN` (Account Analytics Read only) for
  live usage on `/costs`.
- Email goes out through the `EMAIL` send_email binding, from `noreply@betabook.ca`. OpenTofu enables
  Email Sending for the domain (`infra/cloudflare/email_sending.tf`). While `RESEND_API_KEY` is set,
  Resend takes over when the binding is missing or the failure is on Cloudflare's side (a limit, an
  outage, or a domain or plan that cannot send yet), but never for a suppressed recipient. Delete the secret once Cloudflare sending is proven. If a deploy fails
  on the binding's permissions, add **Email Sending: Edit** to the CI token.
- Journal photos load straight from R2 through presigned URLs signed with a read-only token for the
  `betabook-journal-photos` bucket. OpenTofu creates the token (`infra/cloudflare/r2.tf`); after the
  Spacelift apply, copy its two outputs into Worker secrets, as with the VAPID key:
  `tofu output -raw journal_photos_r2_access_key_id | pnpm exec wrangler secret put R2_PHOTO_ACCESS_KEY_ID`
  and
  `tofu output -raw journal_photos_r2_secret_access_key | pnpm exec wrangler secret put R2_PHOTO_SECRET_ACCESS_KEY`.
  The account ID is the `R2_ACCOUNT_ID` var in `wrangler.jsonc`. Without the secrets uploads are
  refused and responses leave uploaded photos out.
- `wrangler.jsonc` configures hosting, D1, R2, rate-limit bindings, the cron schedule and the public
  auth URL. Forks should use their own Cloudflare resources.
- The zone, DNS, managed robots.txt, the `hello@betabook.ca` routing rule, the D1 database itself
  and the `betabook-exports`, `betabook-avatars` and `betabook-journal-photos` buckets are managed
  with OpenTofu in [the Cloudflare stack](../../../../infra/cloudflare/AGENTS.md) and applied by Spacelift. The Worker, its bindings and secrets, and D1 migrations stay
  with wrangler.
