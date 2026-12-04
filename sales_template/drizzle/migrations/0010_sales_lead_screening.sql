ALTER TABLE `sales_leads` ADD `screening` text DEFAULT 'real' NOT NULL;
--> statement-breakpoint
ALTER TABLE `sales_leads` ADD `screening_reasons` text;
--> statement-breakpoint
ALTER TABLE `sales_leads` ADD `screening_set_by_user_id` integer;
--> statement-breakpoint
ALTER TABLE `sales_leads` ADD `screened_at` integer;
--> statement-breakpoint
ALTER TABLE `sales_leads` ADD `digested_at` integer;
--> statement-breakpoint
CREATE INDEX `sales_leads_screening_idx` ON `sales_leads` (`screening`);
