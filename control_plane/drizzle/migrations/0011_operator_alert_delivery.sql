ALTER TABLE `environments` ADD `operator_stopped_at` text;--> statement-breakpoint
ALTER TABLE `environments` ADD `backup_failed_at` text;--> statement-breakpoint
UPDATE `environments` SET `operator_stopped_at` = (
	SELECT max(stop.`created_at`) FROM `operator_events` stop
	WHERE ((stop.`action` = 'environment.stop' AND stop.`environment_id` = `environments`.`id`)
		OR (stop.`action` = 'product.deactivate' AND stop.`product_instance_id` = `environments`.`product_instance_id`))
	AND NOT EXISTS (
		SELECT 1 FROM `operator_events` run
		WHERE run.`environment_id` = `environments`.`id`
		AND run.`action` IN ('environment.start', 'environment.relaunch')
		AND run.`created_at` > stop.`created_at`
	)
);--> statement-breakpoint
CREATE TABLE `operator_alert_emails` (
	`id` text PRIMARY KEY NOT NULL,
	`sender` text NOT NULL,
	`recipient` text NOT NULL,
	`subject` text NOT NULL,
	`text` text NOT NULL,
	`problems` text NOT NULL,
	`created_at` text NOT NULL
);
