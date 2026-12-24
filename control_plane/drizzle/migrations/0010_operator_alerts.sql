CREATE TABLE `operator_alert_problems` (
	`id` text PRIMARY KEY NOT NULL,
	`problem_key` text NOT NULL,
	`environment_id` text,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`detail` text NOT NULL,
	`started_at` text NOT NULL,
	`failed_checks` integer NOT NULL,
	`attempted_at` text,
	`announced_at` text,
	`last_email_at` text,
	`ended_at` text,
	`end_reason` text
);
--> statement-breakpoint
CREATE INDEX `operator_alert_problems_key_idx` ON `operator_alert_problems` (`problem_key`);--> statement-breakpoint
CREATE TABLE `operator_alert_state` (
	`id` text PRIMARY KEY NOT NULL,
	`last_check_at` text,
	`last_email_at` text,
	`last_send_error` text
);
