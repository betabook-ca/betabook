-- Older Workers can keep inserting with created_at while the new Worker also
-- records the most recent registration when a browser refreshes its endpoint.
ALTER TABLE push_subscriptions ADD COLUMN last_registered_at INTEGER;

-- Keep the fifteen newest subscriptions of every existing account.
DELETE FROM push_subscriptions WHERE rowid IN (
  SELECT subscription_id FROM (
    SELECT rowid AS subscription_id,
      row_number() OVER (PARTITION BY user_id ORDER BY created_at DESC, rowid DESC) AS position
    FROM push_subscriptions
  ) WHERE position > 15
);

-- This also runs before an endpoint upsert. Keep that device and the fourteen
-- other most recently registered devices of its incoming owner.
CREATE TRIGGER push_subscriptions_limit BEFORE INSERT ON push_subscriptions
BEGIN
  DELETE FROM push_subscriptions WHERE rowid IN (
    SELECT rowid FROM push_subscriptions
    WHERE user_id = NEW.user_id AND endpoint <> NEW.endpoint
    ORDER BY coalesce(last_registered_at, created_at) DESC, rowid DESC LIMIT -1 OFFSET 14
  );
END;
