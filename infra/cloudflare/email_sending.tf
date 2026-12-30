# Outbound mail from noreply@betabook.ca. Unlike Email Routing, sending is
# managed here. Cloudflare creates and locks its cf-bounce MX, SPF and DKIM
# records, so they do not belong in dns.tf.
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
