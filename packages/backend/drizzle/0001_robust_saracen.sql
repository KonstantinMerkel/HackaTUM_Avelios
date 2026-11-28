CREATE TABLE `embeddings` (
	`kind` text NOT NULL,
	`entity_id` text NOT NULL,
	`model` text NOT NULL,
	`text_hash` text NOT NULL,
	`vector` text NOT NULL,
	`map_x` real,
	`map_y` real,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`kind`, `entity_id`)
);
