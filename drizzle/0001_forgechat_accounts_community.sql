CREATE TABLE `app_setup` (
	`id` int NOT NULL,
	`admin_user_id` varchar(255),
	CONSTRAINT `app_setup_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `auth_accounts` (
	`id` varchar(255) NOT NULL,
	`account_id` varchar(255) NOT NULL,
	`provider_id` varchar(255) NOT NULL,
	`user_id` varchar(255) NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` timestamp,
	`refresh_token_expires_at` timestamp,
	`scope` text,
	`password` text,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `auth_accounts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `auth_sessions` (
	`id` varchar(255) NOT NULL,
	`expires_at` timestamp NOT NULL,
	`token` varchar(255) NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	`ip_address` varchar(255),
	`user_agent` text,
	`user_id` varchar(255) NOT NULL,
	CONSTRAINT `auth_sessions_id` PRIMARY KEY(`id`),
	CONSTRAINT `auth_sessions_token_unique` UNIQUE(`token`)
);
--> statement-breakpoint
CREATE TABLE `auth_users` (
	`id` varchar(255) NOT NULL,
	`name` varchar(120) NOT NULL,
	`username` varchar(32) NOT NULL,
	`email` varchar(320) NOT NULL,
	`email_verified` boolean NOT NULL DEFAULT false,
	`image` text,
	`role` enum('admin','member') NOT NULL DEFAULT 'member',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `auth_users_id` PRIMARY KEY(`id`),
	CONSTRAINT `auth_users_username_uq` UNIQUE(`username`),
	CONSTRAINT `auth_users_email_uq` UNIQUE(`email`)
);
--> statement-breakpoint
CREATE TABLE `auth_verifications` (
	`id` varchar(255) NOT NULL,
	`identifier` varchar(255) NOT NULL,
	`value` text NOT NULL,
	`expires_at` timestamp NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `auth_verifications_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `chat_messages` (
	`id` varchar(21) NOT NULL,
	`space_id` varchar(21) NOT NULL,
	`channel` varchar(40) NOT NULL DEFAULT 'general',
	`user_id` varchar(255) NOT NULL,
	`body` varchar(2000) NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `chat_messages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `chat_spaces` (
	`id` varchar(21) NOT NULL,
	`name` varchar(64) NOT NULL,
	`description` varchar(240) NOT NULL DEFAULT 'A little corner for your people',
	`join_mode` enum('everyone','selected') NOT NULL,
	`owner_id` varchar(255) NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `chat_spaces_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `direct_messages` (
	`id` varchar(21) NOT NULL,
	`thread_id` varchar(21) NOT NULL,
	`sender_id` varchar(255) NOT NULL,
	`body` varchar(2000) NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `direct_messages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `direct_threads` (
	`id` varchar(21) NOT NULL,
	`member_low_id` varchar(255) NOT NULL,
	`member_high_id` varchar(255) NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `direct_threads_id` PRIMARY KEY(`id`),
	CONSTRAINT `direct_threads_participants_uq` UNIQUE(`member_low_id`,`member_high_id`)
);
--> statement-breakpoint
CREATE TABLE `friend_links` (
	`id` varchar(21) NOT NULL,
	`requester_id` varchar(255) NOT NULL,
	`target_id` varchar(255) NOT NULL,
	`status` enum('pending','accepted','declined','blocked') NOT NULL DEFAULT 'pending',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `friend_links_id` PRIMARY KEY(`id`),
	CONSTRAINT `friend_links_pair_uq` UNIQUE(`requester_id`,`target_id`)
);
--> statement-breakpoint
CREATE TABLE `space_members` (
	`space_id` varchar(21) NOT NULL,
	`user_id` varchar(255) NOT NULL,
	`role` enum('owner','moderator','member') NOT NULL DEFAULT 'member',
	`joined_at` timestamp NOT NULL DEFAULT (now()),
	`banned_at` timestamp,
	CONSTRAINT `space_members_space_id_user_id_pk` PRIMARY KEY(`space_id`,`user_id`)
);
--> statement-breakpoint
ALTER TABLE `app_setup` ADD CONSTRAINT `app_setup_admin_user_id_auth_users_id_fk` FOREIGN KEY (`admin_user_id`) REFERENCES `auth_users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `auth_accounts` ADD CONSTRAINT `auth_accounts_user_id_auth_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `auth_users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `auth_sessions` ADD CONSTRAINT `auth_sessions_user_id_auth_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `auth_users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chat_messages` ADD CONSTRAINT `chat_messages_space_id_chat_spaces_id_fk` FOREIGN KEY (`space_id`) REFERENCES `chat_spaces`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chat_messages` ADD CONSTRAINT `chat_messages_user_id_auth_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `auth_users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chat_spaces` ADD CONSTRAINT `chat_spaces_owner_id_auth_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `auth_users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `direct_messages` ADD CONSTRAINT `direct_messages_thread_id_direct_threads_id_fk` FOREIGN KEY (`thread_id`) REFERENCES `direct_threads`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `direct_messages` ADD CONSTRAINT `direct_messages_sender_id_auth_users_id_fk` FOREIGN KEY (`sender_id`) REFERENCES `auth_users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `direct_threads` ADD CONSTRAINT `direct_threads_member_low_id_auth_users_id_fk` FOREIGN KEY (`member_low_id`) REFERENCES `auth_users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `direct_threads` ADD CONSTRAINT `direct_threads_member_high_id_auth_users_id_fk` FOREIGN KEY (`member_high_id`) REFERENCES `auth_users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `friend_links` ADD CONSTRAINT `friend_links_requester_id_auth_users_id_fk` FOREIGN KEY (`requester_id`) REFERENCES `auth_users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `friend_links` ADD CONSTRAINT `friend_links_target_id_auth_users_id_fk` FOREIGN KEY (`target_id`) REFERENCES `auth_users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `space_members` ADD CONSTRAINT `space_members_space_id_chat_spaces_id_fk` FOREIGN KEY (`space_id`) REFERENCES `chat_spaces`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `space_members` ADD CONSTRAINT `space_members_user_id_auth_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `auth_users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `chat_messages_channel_created_idx` ON `chat_messages` (`space_id`,`channel`,`created_at`);--> statement-breakpoint
CREATE INDEX `direct_messages_thread_created_idx` ON `direct_messages` (`thread_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `friend_links_target_status_idx` ON `friend_links` (`target_id`,`status`);--> statement-breakpoint
CREATE INDEX `space_members_user_idx` ON `space_members` (`user_id`);--> statement-breakpoint
INSERT INTO `app_setup` (`id`, `admin_user_id`) VALUES (1, NULL) ON DUPLICATE KEY UPDATE `id` = `id`;
