CREATE TABLE `feature_settings` (
	`guild_id` text NOT NULL,
	`scope` text NOT NULL,
	`scope_id` text NOT NULL,
	`feature` text NOT NULL,
	`enabled` integer NOT NULL,
	`updated_by` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `feature_settings_uq` ON `feature_settings` (`scope_id`,`feature`);