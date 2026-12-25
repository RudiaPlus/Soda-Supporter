CREATE TABLE `help_requests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` integer NOT NULL,
	`guild_id` text NOT NULL,
	`team_id` integer,
	`task_id` integer,
	`content` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`resolved_by` text,
	`resolved_at` integer,
	`channel_id` text,
	`message_id` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `help_requests_project_idx` ON `help_requests` (`project_id`,`team_id`,`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `help_requests_open_task_uq` ON `help_requests` (`task_id`) WHERE "help_requests"."status" = 'open' and "help_requests"."task_id" is not null;