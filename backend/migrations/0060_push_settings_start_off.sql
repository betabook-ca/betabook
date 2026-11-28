-- Turning a push setting on also turns push on for that device, so push
-- settings start off: an account that never chose push shows it off. Friends'
-- sends gain their own push setting, and their Feed badge has no setting at
-- all. Re-adding push_friend_requests resets it to off and changes its default;
-- no device had subscribed in production when this was written. Both columns
-- have defaults, so the previously deployed worker keeps inserting users
-- without them. receive_friend_send_alerts is no longer read; setting it on
-- keeps the previously deployed worker badging everyone until a later
-- migration drops it.
ALTER TABLE `user` DROP COLUMN `push_friend_requests`;--> statement-breakpoint
ALTER TABLE `user` ADD `push_friend_requests` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `user` ADD `push_friend_sends` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE `user` SET `receive_friend_send_alerts` = 1 WHERE `receive_friend_send_alerts` = 0;
