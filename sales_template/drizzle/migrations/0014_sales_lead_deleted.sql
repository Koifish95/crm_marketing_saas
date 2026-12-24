ALTER TABLE `sales_leads` ADD `deleted_at` integer;
--> statement-breakpoint
ALTER TABLE `sales_leads` ADD `deleted_by_user_id` integer REFERENCES `users`(`id`);
--> statement-breakpoint
CREATE INDEX `sales_leads_deleted_at_idx` ON `sales_leads` (`deleted_at`);
