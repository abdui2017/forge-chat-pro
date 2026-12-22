CREATE TABLE `call_sessions` (
	`id` varchar(21) NOT NULL,
	`caller_id` varchar(255) NOT NULL,
	`callee_id` varchar(255) NOT NULL,
	`media_type` enum('audio','video') NOT NULL,
	`status` enum('ringing','accepted','declined','ended','missed') NOT NULL DEFAULT 'ringing',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `call_sessions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `call_signals` (
	`id` int AUTO_INCREMENT NOT NULL,
	`call_id` varchar(21) NOT NULL,
	`sender_id` varchar(255) NOT NULL,
	`kind` enum('offer','answer','candidate','hangup') NOT NULL,
	`payload` text,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `call_signals_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `push_keyring` (
	`id` int NOT NULL,
	`public_key` varchar(200) NOT NULL,
	`encrypted_private_key` text NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `push_keyring_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `push_subscriptions` (
	`id` varchar(21) NOT NULL,
	`user_id` varchar(255) NOT NULL,
	`endpoint` text NOT NULL,
	`endpoint_hash` varchar(64) NOT NULL,
	`p256dh` varchar(200) NOT NULL,
	`auth` varchar(100) NOT NULL,
	`user_agent` varchar(255),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `push_subscriptions_id` PRIMARY KEY(`id`),
	CONSTRAINT `push_subscriptions_endpoint_hash_uq` UNIQUE(`endpoint_hash`)
);
--> statement-breakpoint
ALTER TABLE `call_sessions` ADD CONSTRAINT `call_sessions_caller_id_auth_users_id_fk` FOREIGN KEY (`caller_id`) REFERENCES `auth_users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `call_sessions` ADD CONSTRAINT `call_sessions_callee_id_auth_users_id_fk` FOREIGN KEY (`callee_id`) REFERENCES `auth_users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `call_signals` ADD CONSTRAINT `call_signals_call_id_call_sessions_id_fk` FOREIGN KEY (`call_id`) REFERENCES `call_sessions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `call_signals` ADD CONSTRAINT `call_signals_sender_id_auth_users_id_fk` FOREIGN KEY (`sender_id`) REFERENCES `auth_users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `push_subscriptions` ADD CONSTRAINT `push_subscriptions_user_id_auth_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `auth_users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `call_sessions_callee_status_idx` ON `call_sessions` (`callee_id`,`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `call_sessions_caller_status_idx` ON `call_sessions` (`caller_id`,`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `call_signals_call_id_idx` ON `call_signals` (`call_id`,`id`);--> statement-breakpoint
CREATE INDEX `push_subscriptions_user_idx` ON `push_subscriptions` (`user_id`);