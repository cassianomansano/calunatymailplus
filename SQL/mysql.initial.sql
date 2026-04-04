-- Calunaty Plus plugin initial database structure

CREATE TABLE IF NOT EXISTS `calunaty_snoozed` (
  `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` int(10) UNSIGNED NOT NULL,
  `mailbox` varchar(255) NOT NULL,
  `uid` int(10) UNSIGNED NOT NULL,
  `message_id` varchar(255) DEFAULT NULL,
  `subject` varchar(512) DEFAULT NULL,
  `wake_at` datetime NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `status` enum('pending','restored','expired') NOT NULL DEFAULT 'pending',
  PRIMARY KEY (`id`),
  INDEX `idx_snoozed_wake` (`status`, `wake_at`),
  INDEX `idx_snoozed_user` (`user_id`),
  CONSTRAINT `fk_snoozed_user` FOREIGN KEY (`user_id`)
    REFERENCES `users` (`user_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=INNODB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `calunaty_scheduled` (
  `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` int(10) UNSIGNED NOT NULL,
  `send_at` datetime NOT NULL,
  `raw_message` longblob NOT NULL,
  `sender` varchar(255) NOT NULL,
  `recipients` text NOT NULL,
  `subject` varchar(512) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `status` enum('pending','sent','cancelled','failed') NOT NULL DEFAULT 'pending',
  `error_msg` text DEFAULT NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_scheduled_send` (`status`, `send_at`),
  INDEX `idx_scheduled_user` (`user_id`),
  CONSTRAINT `fk_scheduled_user` FOREIGN KEY (`user_id`)
    REFERENCES `users` (`user_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=INNODB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `calunaty_filters` (
  `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` int(10) UNSIGNED NOT NULL,
  `name` varchar(255) DEFAULT NULL,
  `from_contains` varchar(255) DEFAULT NULL,
  `subject_contains` varchar(255) DEFAULT NULL,
  `domain_contains` varchar(255) DEFAULT NULL,
  `body_contains` varchar(255) DEFAULT NULL,
  `action_move_to` varchar(255) DEFAULT NULL,
  `action_mark_read` tinyint(1) NOT NULL DEFAULT 0,
  `action_archive` tinyint(1) NOT NULL DEFAULT 0,
  `action_trash` tinyint(1) NOT NULL DEFAULT 0,
  `action_forward_to` varchar(255) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `active` tinyint(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  INDEX `idx_filters_user` (`user_id`, `active`),
  CONSTRAINT `fk_filters_user` FOREIGN KEY (`user_id`)
    REFERENCES `users` (`user_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=INNODB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
