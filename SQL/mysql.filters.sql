-- Calunaty Plus - Email Filters table
-- Migration: v1.1.0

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
