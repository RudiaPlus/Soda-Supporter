ALTER TABLE `projects` ADD `ics_token` text;--> statement-breakpoint
CREATE UNIQUE INDEX `projects_ics_uq` ON `projects` (`ics_token`);