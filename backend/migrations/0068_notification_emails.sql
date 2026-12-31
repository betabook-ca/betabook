-- Settings and delivery state for the daily notification emails. Every column
-- has a default, so the previously deployed worker keeps inserting rows
-- without them.
ALTER TABLE `user` ADD `email_companion_tags` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `user` ADD `email_change_requests` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
-- NULL means the tag is waiting for the tagged friend's next daily email. The
-- default of 0 settles every tag that already exists, and any the previous
-- worker adds during the rollout, so none of them is emailed.
ALTER TABLE `journal_companions` ADD `emailed_at` integer DEFAULT 0;--> statement-breakpoint
ALTER TABLE `trip_companions` ADD `emailed_at` integer DEFAULT 0;--> statement-breakpoint
CREATE INDEX `journal_companions_unemailed_idx` ON `journal_companions` (`user_id`,`entry_id`) WHERE `emailed_at` IS NULL;--> statement-breakpoint
CREATE INDEX `trip_companions_unemailed_idx` ON `trip_companions` (`user_id`,`trip_id`) WHERE `emailed_at` IS NULL;
