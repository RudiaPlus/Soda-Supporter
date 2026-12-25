CREATE TABLE `pomodoros` (
	`user_id` text PRIMARY KEY NOT NULL,
	`work_minutes` integer NOT NULL,
	`break_minutes` integer NOT NULL,
	`phase` text NOT NULL,
	`round` integer NOT NULL,
	`status` text NOT NULL,
	`phase_ends_at` integer,
	`paused_remaining_ms` integer,
	`version` integer DEFAULT 0 NOT NULL,
	`dm_channel_id` text,
	`dm_message_id` text,
	`dm_failed` integer DEFAULT false NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `pomodoros_due_idx` ON `pomodoros` (`status`,`phase_ends_at`);