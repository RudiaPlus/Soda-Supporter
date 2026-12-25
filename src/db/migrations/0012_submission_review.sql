ALTER TABLE `submissions` ADD `review_status` text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE `submissions` ADD `reviewed_by` text;--> statement-breakpoint
ALTER TABLE `submissions` ADD `reviewed_at` integer;--> statement-breakpoint
ALTER TABLE `submissions` ADD `review_note` text;