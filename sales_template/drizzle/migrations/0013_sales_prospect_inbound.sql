CREATE TABLE `sales_prospect_inbound` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`inbound_key` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sales_prospect_inbound_inbound_key_unique` ON `sales_prospect_inbound` (`inbound_key`);
