-- Migration number: 0062 	 2026-11-28T22:03:35.653Z
ALTER TABLE push_subscriptions ADD COLUMN push_friend_requests INTEGER NOT NULL DEFAULT 0;
ALTER TABLE push_subscriptions ADD COLUMN push_friend_sends INTEGER NOT NULL DEFAULT 0;

UPDATE push_subscriptions AS p
SET (push_friend_requests, push_friend_sends) = (
  SELECT u.push_friend_requests, u.push_friend_sends FROM user AS u WHERE u.id = p.user_id
);
