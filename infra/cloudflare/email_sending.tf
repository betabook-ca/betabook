# Outbound mail from noreply@betabook.ca. Unlike Email Routing, sending is
# managed here. Its cf-bounce MX, SPF and DKIM records belong in dns.tf once
# the subdomain exists and its DKIM key can be read from the dashboard.
#
# Cloudflare turns Email preview on for new sending domains, which keeps sent
# messages, including verification and reset links, readable in the dashboard
# for about seven days. Keep it off. The provider may not apply this value on
# create (cloudflare/terraform-provider-cloudflare#7490), so run a second apply
# and confirm in the dashboard.
resource "cloudflare_email_sending_subdomain" "betabook" {
  zone_id         = cloudflare_zone.betabook.id
  name            = "betabook.ca"
  preview_enabled = false
}
