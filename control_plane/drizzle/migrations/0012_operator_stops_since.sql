ALTER TABLE `operator_alert_state` ADD `operator_stops_since` text;--> statement-breakpoint
INSERT INTO `operator_alert_state` (`id`, `operator_stops_since`) VALUES ('operator', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
	ON CONFLICT(`id`) DO UPDATE SET `operator_stops_since` = excluded.`operator_stops_since`;
