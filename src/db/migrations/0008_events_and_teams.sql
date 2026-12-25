CREATE TABLE `event_participants` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`display_name` text NOT NULL,
	`joined_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `events`(`project_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `event_participants_uq` ON `event_participants` (`project_id`,`user_id`);--> statement-breakpoint
CREATE TABLE `events` (
	`project_id` integer PRIMARY KEY NOT NULL,
	`guild_id` text NOT NULL,
	`organizer_role_id` text,
	`join_mode` text NOT NULL,
	`max_team_size` integer,
	`registration_open` integer DEFAULT true NOT NULL,
	`formation_locked` integer DEFAULT false NOT NULL,
	`category_ids` text DEFAULT '[]' NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `team_members` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`team_id` integer NOT NULL,
	`project_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`role_synced` integer DEFAULT false NOT NULL,
	`added_by` text NOT NULL,
	`joined_at` integer NOT NULL,
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `team_members_active_uq` ON `team_members` (`project_id`,`user_id`) WHERE "team_members"."status" = 'active';--> statement-breakpoint
CREATE INDEX `team_members_team_idx` ON `team_members` (`team_id`);--> statement-breakpoint
CREATE TABLE `teams` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` integer NOT NULL,
	`name` text NOT NULL,
	`capacity` integer,
	`recruiting` integer DEFAULT false NOT NULL,
	`role_id` text,
	`text_channel_id` text,
	`voice_channel_id` text,
	`board_message_id` text,
	`board_signature` text,
	`sync_state` text DEFAULT 'pending' NOT NULL,
	`sync_error` text,
	`sync_attempts` integer DEFAULT 0 NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `events`(`project_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `teams_name_uq` ON `teams` (`project_id`,`name`);--> statement-breakpoint
CREATE INDEX `teams_sync_idx` ON `teams` (`sync_state`);