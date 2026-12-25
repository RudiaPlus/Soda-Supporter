CREATE TABLE `member_digests` (
	`user_id` text PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`hour` integer NOT NULL,
	`time_zone` text NOT NULL,
	`locale` text,
	`next_at` integer,
	`dm_failed` integer DEFAULT false NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `member_digests_due_idx` ON `member_digests` (`enabled`,`next_at`);