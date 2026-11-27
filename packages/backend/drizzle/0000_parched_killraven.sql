CREATE TABLE `patients` (
	`id` text PRIMARY KEY NOT NULL,
	`personality_traits` text NOT NULL,
	`pre_existing_conditions` text NOT NULL,
	`sex` text NOT NULL,
	`medication` text NOT NULL,
	`problem` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
