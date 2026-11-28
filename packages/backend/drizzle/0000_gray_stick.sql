CREATE TABLE `feedback` (
	`session_id` text PRIMARY KEY NOT NULL,
	`payload` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `personas` (
	`id` text PRIMARY KEY NOT NULL,
	`content_hash` text NOT NULL,
	`personality_traits` text NOT NULL,
	`baseline_emotion` text NOT NULL,
	`talkativeness` text NOT NULL,
	`health_literacy` text NOT NULL,
	`speech_style` text NOT NULL,
	`concerns` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `personas_content_hash_unique` ON `personas` (`content_hash`);--> statement-breakpoint
CREATE TABLE `records` (
	`id` text PRIMARY KEY NOT NULL,
	`content_hash` text NOT NULL,
	`source` text NOT NULL,
	`age` integer NOT NULL,
	`sex` text NOT NULL,
	`chief_complaint` text NOT NULL,
	`history_of_present_illness` text NOT NULL,
	`pre_existing_conditions` text NOT NULL,
	`medication` text NOT NULL,
	`allergies` text NOT NULL,
	`family_history` text NOT NULL,
	`social_history` text NOT NULL,
	`diagnosis` text NOT NULL,
	`topics` text NOT NULL,
	`complexity` text NOT NULL,
	`expected_duration_minutes` integer NOT NULL,
	`briefing` text NOT NULL,
	`checklist` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `records_content_hash_unique` ON `records` (`content_hash`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`record_id` text NOT NULL,
	`persona_id` text NOT NULL,
	`patient_name` text NOT NULL,
	`voice` text NOT NULL,
	`concerns_attachment` text NOT NULL,
	`mode` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	`hard_limit_minutes` integer NOT NULL,
	`suspected_diagnosis` text,
	`end_reason` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`record_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`persona_id`) REFERENCES `personas`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_record_persona_unique` ON `sessions` (`record_id`,`persona_id`);--> statement-breakpoint
CREATE TABLE `student_profile` (
	`id` text PRIMARY KEY NOT NULL,
	`scheduler_state` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `utterances` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`speaker` text NOT NULL,
	`text` text NOT NULL,
	`start_ms` integer NOT NULL,
	`end_ms` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `utterances_session_id_index` ON `utterances` (`session_id`);