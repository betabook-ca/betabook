-- Year-in-review share links: one row per climber and recap year. The token
-- is the whole URL (/year/{token}). backend/db/src/year_review.rs also
-- refuses an expired link and a year that is no longer the recap year. A
-- private profile keeps its links: a link shares what its owner sees.
CREATE TABLE `year_review_share_links` (
	`token` text PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`user_id` text NOT NULL,
	`year` integer NOT NULL,
	`expires_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "year_review_share_links_year" CHECK("year_review_share_links"."year" BETWEEN 1950 AND 9999),
	CONSTRAINT "year_review_share_links_expires_at_format" CHECK("year_review_share_links"."expires_at" IS NULL OR "year_review_share_links"."expires_at" = datetime("year_review_share_links"."expires_at"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `year_review_share_links_year_idx` ON `year_review_share_links` (`user_id`,`year`);
