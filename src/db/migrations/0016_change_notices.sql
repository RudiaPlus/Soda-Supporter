CREATE TABLE `change_notices` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` integer NOT NULL,
	`guild_id` text NOT NULL,
	`team_id` integer,
	`subject` text NOT NULL,
	`subject_id` integer NOT NULL,
	`before` text,
	`changed_by` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `change_notices_subject_uq` ON `change_notices` (`subject`,`subject_id`);