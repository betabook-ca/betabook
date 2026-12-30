# Cloudflare infrastructure

OpenTofu stack for the `betabook.ca` zone, DNS records, managed robots.txt, the `hello@betabook.ca` and `support@betabook.ca` Email Routing rules, Email Sending for `noreply@betabook.ca`, the `betabook-db` D1 database, the `betabook-exports` R2 bucket that holds the weekly catalog snapshot, the `betabook-avatars` R2 bucket that holds uploaded profile photos, the `betabook-journal-photos` R2 bucket that holds journal photos with the read-only token the Worker signs their URLs with, and the Turnstile widget that guards the auth forms. Spacelift plans pull requests and applies merges to `main`.

Wrangler owns the Worker: code, bindings, observability, the custom domain and its apex records, secrets, and D1 migrations. `wrangler deploy` overwrites Worker settings, routes, and custom domains, so do not manage them here. Email Routing and its DNS records are configured in the dashboard. Email Sending is managed here instead: `email_sending.tf` enables it, and its `cf-bounce` MX, SPF and DKIM records go in `dns.tf`. The provider does not expose the DKIM key, so copy it from the domain's Email Sending page after the first apply. If the dashboard already created the records, adopt them with `import` blocks rather than adding duplicates. Email preview must stay off, because it keeps verification and reset links readable in the dashboard. The provider may ignore `preview_enabled` when it creates the domain, so after the first apply trigger a second Spacelift run and check that **Enable email preview** is off in the domain's Email Sending settings.

Store both Turnstile outputs as Worker secrets so they persist across Wrangler deployments. Copy the public `turnstile_sitekey` output to `TURNSTILE_SITE_KEY` and the sensitive `turnstile_secret` output to `TURNSTILE_SECRET_KEY` with `wrangler secret put`. Its `VAPID_PRIVATE_KEY` secret is the sensitive `vapid_private_key` output (a PKCS#8 PEM), set once with `tofu output -raw vapid_private_key | pnpm exec wrangler secret put VAPID_PRIVATE_KEY`. Every push subscription is bound to that key, so replacing it ends push on every subscribed device. The `journal_photos_r2_access_key_id` and sensitive `journal_photos_r2_secret_access_key` outputs, from the bucket-scoped read-only token in `r2.tf`, become the `R2_PHOTO_ACCESS_KEY_ID` and `R2_PHOTO_SECRET_ACCESS_KEY` secrets the same way. The provider has no standalone Worker secret resource: secrets are bindings of `cloudflare_workers_script`, which would take the Worker away from Wrangler, so outputs are copied rather than applied.

## Spacelift

- Project root `infra/cloudflare`, OpenTofu, Spacelift-managed state, protected from deletion
- Environment: `CLOUDFLARE_API_TOKEN` (secret), `TF_VAR_account_id`, `TF_VAR_hello_forward_to` (secret)
- Not a required status check, because it reports only on changes to this directory

## API token

| Scope   | Permission          | Level |
| ------- | ------------------- | ----- |
| Account | D1                  | Edit  |
| Account | Workers R2 Storage  | Edit  |
| Account | Turnstile           | Edit  |
| Account | Account API Tokens  | Edit  |
| Account | Email Sending       | Edit  |
| Zone    | Zone                | Edit  |
| Zone    | DNS                 | Edit  |
| Zone    | Bot Management      | Edit  |
| Zone    | Email Routing Rules | Edit  |

## Local checks

CI's **Validate infrastructure** job runs the same checks, with `fmt -check -recursive`, whenever `infra/` changes.

```bash
tofu -chdir=infra/cloudflare init -backend=false
tofu -chdir=infra/cloudflare validate
tofu -chdir=infra/cloudflare fmt -check
```

After changing the provider version:

```bash
tofu -chdir=infra/cloudflare providers lock -platform=linux_amd64 -platform=darwin_arm64
```
