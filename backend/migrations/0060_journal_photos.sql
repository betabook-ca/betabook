-- See docs/features/journal-photos.md. entry_id is null from upload until the
-- entry's save attaches the photo. Every delete queues the R2 object in
-- journal_photo_deletes, so no write path has to know about storage.
CREATE TABLE `journal_photos` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`entry_id` integer,
	`object_key` text NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`bytes` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`entry_id`) REFERENCES `journal_entries`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `journal_photos_object_key_idx` ON `journal_photos` (`object_key`);--> statement-breakpoint
CREATE INDEX `journal_photos_entry_idx` ON `journal_photos` (`entry_id`);--> statement-breakpoint
CREATE INDEX `journal_photos_user_idx` ON `journal_photos` (`user_id`);--> statement-breakpoint
CREATE INDEX `journal_photos_unattached_idx` ON `journal_photos` (`created_at`) WHERE `entry_id` IS NULL;--> statement-breakpoint
-- Counts uploads rather than stored photos, so deleting and re-uploading
-- cannot reset a month's allowance of image transformations.
CREATE TABLE `journal_photo_uploads` (
	`user_id` text NOT NULL,
	`month` text NOT NULL,
	`count` integer NOT NULL,
	PRIMARY KEY(`user_id`, `month`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `journal_photo_deletes` (
	`object_key` text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TRIGGER journal_photos_queue_delete AFTER DELETE ON journal_photos
BEGIN
  INSERT OR IGNORE INTO journal_photo_deletes (object_key) VALUES (OLD.object_key);
END;
