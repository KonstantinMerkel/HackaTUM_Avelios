-- SQLite cannot add a NOT NULL column to a populated table without a default,
-- so the column is added with a temporary default and backfilled from the old
-- expected duration: hard limit = ceil(expected * 1.5).
ALTER TABLE `records` ADD `hard_limit_minutes` integer NOT NULL DEFAULT 0;--> statement-breakpoint
UPDATE `records` SET `hard_limit_minutes` = (`expected_duration_minutes` * 3 + 1) / 2;
