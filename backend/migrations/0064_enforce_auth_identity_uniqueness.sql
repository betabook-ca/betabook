-- Check both duplicate-group counts before deploying. Each must be zero.
-- SELECT count(*) FROM (SELECT lower(email) FROM user GROUP BY lower(email) HAVING count(*) > 1);
-- SELECT count(*) FROM (SELECT provider_id, account_id FROM account GROUP BY provider_id, account_id HAVING count(*) > 1);
CREATE UNIQUE INDEX user_email_lower_unique ON user(lower(email));
CREATE UNIQUE INDEX account_provider_account_unique ON account(provider_id, account_id);
