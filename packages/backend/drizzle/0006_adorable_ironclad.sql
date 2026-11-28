CREATE TABLE `session_investigations` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`test_id` text NOT NULL,
	`result` text NOT NULL,
	`cost_minutes` integer NOT NULL,
	`ordered_at_ms` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_investigations_session_test_unique` ON `session_investigations` (`session_id`,`test_id`);--> statement-breakpoint
ALTER TABLE `records` ADD `investigations` text DEFAULT '[]' NOT NULL;