ALTER TABLE `environments` ADD `first_sign_in` text NOT NULL DEFAULT 'shared';
--> statement-breakpoint
ALTER TABLE `environments` ADD `first_sign_in_handed_over_at` text;
