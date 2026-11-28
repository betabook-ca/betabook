-- See docs/features/journal-photos.md. entry_id is null from upload until the
-- entry's save attaches the photo. The composite key keeps a photo's author
-- the same as its entry's. Every delete queues the R2 object in
-- r2_pending_deletes, so no write path has to know about storage.
CREATE UNIQUE INDEX `journal_entries_id_user_idx` ON `journal_entries` (`id`,`user_id`);--> statement-breakpoint
CREATE TABLE `journal_photos` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`entry_id` integer,
	`object_key` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`bytes` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`entry_id`,`user_id`) REFERENCES `journal_entries`(`id`,`user_id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "journal_photos_dimensions" CHECK("journal_photos"."width" BETWEEN 1 AND 1600 AND "journal_photos"."height" BETWEEN 1 AND 1600),
	CONSTRAINT "journal_photos_bytes" CHECK("journal_photos"."bytes" > 0),
	CONSTRAINT "journal_photos_position" CHECK("journal_photos"."position" BETWEEN 0 AND 3)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `journal_photos_object_key_idx` ON `journal_photos` (`object_key`);--> statement-breakpoint
CREATE INDEX `journal_photos_entry_idx` ON `journal_photos` (`entry_id`,`position`);--> statement-breakpoint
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
CREATE TABLE `r2_pending_deletes` (
	`bucket` text NOT NULL,
	`object_key` text NOT NULL,
	`queued_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	PRIMARY KEY(`bucket`, `object_key`)
);
--> statement-breakpoint
ALTER TABLE `user` ADD `photo_uploads_blocked` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE TRIGGER journal_photos_queue_delete AFTER DELETE ON journal_photos
BEGIN
  INSERT OR IGNORE INTO r2_pending_deletes (bucket, object_key) VALUES ('JOURNAL_PHOTOS', OLD.object_key);
END;
--> statement-breakpoint
-- Attaching re-checks the per-entry cap inside the write, so two saves racing
-- for the same entry cannot both add photos past it.
CREATE TRIGGER journal_photos_entry_cap BEFORE UPDATE OF entry_id ON journal_photos
WHEN NEW.entry_id IS NOT NULL AND NEW.entry_id IS NOT OLD.entry_id
  AND (SELECT count(*) FROM journal_photos WHERE entry_id = NEW.entry_id) >= 4
BEGIN
  SELECT RAISE(ABORT, 'journal photo: entry is full');
END;
