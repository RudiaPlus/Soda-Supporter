CREATE TABLE `guild_preferences` (
	`guild_id` text PRIMARY KEY NOT NULL,
	`locale` text,
	`time_zone` text,
	`left_at` integer,
	`updated_by` text,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `pomodoros` ADD `locale` text;--> statement-breakpoint
ALTER TABLE `reminders` ADD `locale` text;