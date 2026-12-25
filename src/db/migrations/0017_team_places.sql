ALTER TABLE `teams` ADD `role_source` text DEFAULT 'created' NOT NULL;--> statement-breakpoint
ALTER TABLE `teams` ADD `text_source` text DEFAULT 'created' NOT NULL;--> statement-breakpoint
ALTER TABLE `teams` ADD `voice_source` text DEFAULT 'created' NOT NULL;--> statement-breakpoint
ALTER TABLE `teams` ADD `granted_channel_ids` text DEFAULT '[]' NOT NULL;