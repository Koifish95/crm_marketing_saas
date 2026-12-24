ALTER TABLE `environments` ADD `operator_stopped_at` text;--> statement-breakpoint
ALTER TABLE `environments` ADD `backup_failed_at` text;--> statement-breakpoint
CREATE TABLE `operator_alert_emails` (
	`id` text PRIMARY KEY NOT NULL,
	`sender` text NOT NULL,
	`recipient` text NOT NULL,
	`subject` text NOT NULL,
	`text` text NOT NULL,
	`problems` text NOT NULL,
	`created_at` text NOT NULL
);
