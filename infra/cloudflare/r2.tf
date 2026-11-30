# Holds the weekly public catalog snapshot written by the Worker cron
# (backend/worker/src/routes/catalog_export.rs). wrangler.jsonc binds the bucket by name, so the
# two must stay in sync, and this must be applied before the first deploy
# that carries the binding: wrangler validates bindings at deploy time.
resource "cloudflare_r2_bucket" "exports" {
  account_id = var.account_id
  name       = "betabook-exports"

  lifecycle {
    # A rename or relocation replaces the bucket and drops the snapshot.
    prevent_destroy = true
    ignore_changes  = [location, jurisdiction]
  }
}

# Holds one square WebP profile photo per climber, written by the upload
# action and read back through /api/avatars. Deliberately not the exports
# bucket: this one holds user data that has to leave with the account, while
# the snapshot is regenerable and may yet be published on a domain of its
# own — a boundary worth drawing at the bucket rather than at a key prefix.
resource "cloudflare_r2_bucket" "avatars" {
  account_id = var.account_id
  name       = "betabook-avatars"

  lifecycle {
    # A rename or relocation replaces the bucket and drops every photo.
    prevent_destroy = true
    ignore_changes  = [location, jurisdiction]
  }
}

# Holds journal photos, one WebP per upload under `{user_id}/`. The bucket
# stays private: browsers read objects through presigned URLs signed with a
# read-only R2 API token scoped to this bucket (the R2_PHOTO_* Worker
# secrets), so it needs no public access or custom domain.
resource "cloudflare_r2_bucket" "journal_photos" {
  account_id = var.account_id
  name       = "betabook-journal-photos"

  lifecycle {
    # A rename or relocation replaces the bucket and drops every photo.
    prevent_destroy = true
    ignore_changes  = [location, jurisdiction]
  }
}

data "cloudflare_account_api_token_permission_groups_list" "r2_bucket_item_read" {
  account_id = var.account_id
  name       = "Workers R2 Storage Bucket Item Read"
}

# The read-only token the Worker signs journal photo URLs with. R2's S3 API
# takes the token's id as the access key and the SHA-256 of its value as the
# secret. Replacing it breaks every photo URL until the Worker secrets are
# updated from the new outputs.
resource "cloudflare_account_token" "journal_photos_read" {
  account_id = var.account_id
  name       = "betabook-journal-photos-read"

  lifecycle {
    prevent_destroy = true
  }

  policies = [{
    effect = "allow"
    permission_groups = [{
      id = one([
        for group in data.cloudflare_account_api_token_permission_groups_list.r2_bucket_item_read.result :
        group.id if group.name == "Workers R2 Storage Bucket Item Read"
      ])
    }]
    resources = jsonencode({
      "com.cloudflare.edge.r2.bucket.${var.account_id}_default_${cloudflare_r2_bucket.journal_photos.name}" = "*"
    })
  }]
}

output "journal_photos_r2_access_key_id" {
  value = cloudflare_account_token.journal_photos_read.id
}

output "journal_photos_r2_secret_access_key" {
  value     = sha256(cloudflare_account_token.journal_photos_read.value)
  sensitive = true
}
