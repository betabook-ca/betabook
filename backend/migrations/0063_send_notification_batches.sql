-- Only sends that generated a friend alert belong to a notification batch.
ALTER TABLE sends ADD COLUMN alert_logged_day TEXT;
CREATE INDEX sends_alert_batch ON sends(user_id, alert_logged_day, id)
WHERE alert_logged_day IS NOT NULL;
