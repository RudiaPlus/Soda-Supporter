CREATE TABLE `key_point_boards` (
	`channel_id` text PRIMARY KEY NOT NULL,
	`message_id` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `key_points` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`guild_id` text,
	`channel_id` text NOT NULL,
	`message_id` text NOT NULL,
	`message_url` text NOT NULL,
	`author_id` text NOT NULL,
	`added_by` text NOT NULL,
	`note` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `key_points_channel_idx` ON `key_points` (`channel_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `key_points_message_uq` ON `key_points` (`channel_id`,`message_id`);--> statement-breakpoint
CREATE TABLE `reminders` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`status` text NOT NULL,
	`guild_id` text,
	`channel_id` text NOT NULL,
	`user_id` text NOT NULL,
	`deliver` text NOT NULL,
	`content` text NOT NULL,
	`source_url` text,
	`due_at` integer,
	`attempts` integer DEFAULT 0 NOT NULL,
	`delivered_channel_id` text,
	`delivered_message_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `reminders_due_idx` ON `reminders` (`status`,`due_at`);--> statement-breakpoint
CREATE INDEX `reminders_user_idx` ON `reminders` (`user_id`,`status`);