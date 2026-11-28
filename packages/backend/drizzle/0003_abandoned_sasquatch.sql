CREATE TABLE `session_drafts` (
	`id` text PRIMARY KEY NOT NULL,
	`record_id` text NOT NULL,
	`persona_id` text NOT NULL,
	`patient_name` text NOT NULL,
	`voice` text NOT NULL,
	`concerns_attachment` text NOT NULL,
	`hard_limit_minutes` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`record_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`persona_id`) REFERENCES `personas`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `session_drafts_created_at_index` ON `session_drafts` (`created_at`);