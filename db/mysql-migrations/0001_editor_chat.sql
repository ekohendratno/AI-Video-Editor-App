CREATE TABLE IF NOT EXISTS `chat_conversation` (
  `id` varchar(191) NOT NULL,
  `project_id` varchar(191) NOT NULL,
  `user_id` varchar(191) NOT NULL,
  `title` varchar(191) NOT NULL DEFAULT 'Percakapan baru',
  `next_message_sequence` int NOT NULL DEFAULT 1,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `chat_conversation_project_user_updated_idx` (`project_id`, `user_id`, `updated_at`),
  CONSTRAINT `chat_conversation_project_fk` FOREIGN KEY (`project_id`) REFERENCES `project` (`id`) ON DELETE CASCADE,
  CONSTRAINT `chat_conversation_user_fk` FOREIGN KEY (`user_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `chat_message` (
  `id` varchar(191) NOT NULL,
  `conversation_id` varchar(191) NOT NULL,
  `sequence` int NOT NULL,
  `request_id` varchar(191) DEFAULT NULL,
  `role` varchar(16) NOT NULL,
  `content` text NOT NULL,
  `metadata` json DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `chat_message_conversation_sequence_idx` (`conversation_id`, `sequence`),
  UNIQUE KEY `chat_message_conversation_request_idx` (`conversation_id`, `request_id`),
  CONSTRAINT `chat_message_conversation_fk` FOREIGN KEY (`conversation_id`) REFERENCES `chat_conversation` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `chat_run` (
  `id` varchar(191) NOT NULL,
  `conversation_id` varchar(191) NOT NULL,
  `user_message_id` varchar(191) NOT NULL,
  `state` varchar(32) NOT NULL DEFAULT 'queued',
  `provider` varchar(16) NOT NULL,
  `pending_confirmation_id` varchar(191) DEFAULT NULL,
  `pending_action` json DEFAULT NULL,
  `confirmation_decision` varchar(16) DEFAULT NULL,
  `next_event_sequence` int NOT NULL DEFAULT 1,
  `error` text,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `finished_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `chat_run_conversation_created_idx` (`conversation_id`, `created_at`),
  UNIQUE KEY `chat_run_user_message_idx` (`user_message_id`),
  CONSTRAINT `chat_run_conversation_fk` FOREIGN KEY (`conversation_id`) REFERENCES `chat_conversation` (`id`) ON DELETE CASCADE,
  CONSTRAINT `chat_run_user_message_fk` FOREIGN KEY (`user_message_id`) REFERENCES `chat_message` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `chat_event` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `run_id` varchar(191) NOT NULL,
  `sequence` int NOT NULL,
  `type` varchar(48) NOT NULL,
  `payload` json NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `chat_event_run_sequence_unique` (`run_id`, `sequence`),
  CONSTRAINT `chat_event_run_fk` FOREIGN KEY (`run_id`) REFERENCES `chat_run` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;
