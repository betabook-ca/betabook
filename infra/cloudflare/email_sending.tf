# Outbound mail from noreply@betabook.ca. Unlike Email Routing, sending is
# managed here. Its cf-bounce MX, SPF and DKIM records belong in dns.tf once
# the subdomain exists and its DKIM key can be read from the dashboard.
#
# The optional preferences stay unset: the provider drops values given at
# create until a second apply (cloudflare/terraform-provider-cloudflare#7490),
# and the defaults are wanted. Keep preview_enabled off: previews keep sent
# messages, including verification and reset links, readable for days.
resource "cloudflare_email_sending_subdomain" "betabook" {
  zone_id = cloudflare_zone.betabook.id
  name    = "betabook.ca"
}
