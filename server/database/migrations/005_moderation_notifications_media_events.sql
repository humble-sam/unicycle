-- 005: Moderation, notifications, push, media, events, announcements.
-- Note: the existing product_reports table is left untouched; marketplace listing reports keep using it.

CREATE TABLE IF NOT EXISTS reports (
  id CHAR(36) PRIMARY KEY,
  reporter_id CHAR(36) NOT NULL,
  target_type ENUM('post','comment','message','user') NOT NULL,
  target_id VARCHAR(36) NOT NULL,                 -- CHAR(36) ids, or a message BIGINT as text
  target_user_id CHAR(36) NULL,
  community_id CHAR(36) NULL,
  reason ENUM('spam','harassment','hate','scam','nsfw','misinformation','off_topic','other') NOT NULL,
  details VARCHAR(1000) NULL,
  status ENUM('open','actioned','dismissed') NOT NULL DEFAULT 'open',
  handled_by_user CHAR(36) NULL,
  handled_by_admin CHAR(36) NULL,
  resolution VARCHAR(500) NULL,
  handled_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_report_once (reporter_id, target_type, target_id),
  KEY idx_reports_queue (status, community_id, created_at),
  KEY idx_reports_target (target_type, target_id),
  CONSTRAINT fk_reports_reporter FOREIGN KEY (reporter_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_reports_target_user FOREIGN KEY (target_user_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_reports_community FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE SET NULL,
  CONSTRAINT fk_reports_handler_user FOREIGN KEY (handled_by_user) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_reports_handler_admin FOREIGN KEY (handled_by_admin) REFERENCES admins(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS moderation_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  community_id CHAR(36) NULL,
  actor_user_id CHAR(36) NULL,
  actor_admin_id CHAR(36) NULL,
  action VARCHAR(40) NOT NULL,                    -- remove_post, approve_post, ban, timeout, unban, pin, lock, ...
  target_type VARCHAR(20) NOT NULL,
  target_id VARCHAR(36) NOT NULL,
  target_user_id CHAR(36) NULL,
  reason VARCHAR(500) NULL,
  metadata JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_modlog_community (community_id, created_at),
  KEY idx_modlog_target_user (target_user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS banned_words (
  id CHAR(36) PRIMARY KEY,
  community_id CHAR(36) NULL,                     -- NULL = site-wide
  word VARCHAR(100) NOT NULL,
  action ENUM('block','flag') NOT NULL DEFAULT 'block',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_banned_word (community_id, word),
  CONSTRAINT fk_banned_words_community FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  type VARCHAR(30) NOT NULL,                      -- dm, reply, mention, follow, announcement, event_reminder, moderation, membership
  actor_id CHAR(36) NULL,
  community_id CHAR(36) NULL,
  entity_type VARCHAR(20) NULL,
  entity_id VARCHAR(36) NULL,
  title VARCHAR(200) NOT NULL,
  body VARCHAR(500) NULL,
  link VARCHAR(500) NULL,
  read_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_notifications_user (user_id, id),
  KEY idx_notifications_unread (user_id, read_at),
  CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id CHAR(36) NOT NULL,
  type VARCHAR(30) NOT NULL,
  in_app TINYINT(1) NOT NULL DEFAULT 1,
  push TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, type),
  CONSTRAINT fk_notif_prefs_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  endpoint_hash CHAR(64) NOT NULL UNIQUE,
  endpoint VARCHAR(1000) NOT NULL,
  p256dh VARCHAR(255) NOT NULL,
  auth VARCHAR(255) NOT NULL,
  user_agent VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_push_user (user_id),
  CONSTRAINT fk_push_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS media (
  id CHAR(36) PRIMARY KEY,
  owner_id CHAR(36) NOT NULL,
  provider ENUM('local','s3') NOT NULL DEFAULT 'local',
  storage_key VARCHAR(500) NOT NULL,
  kind ENUM('image','video','file','voice') NOT NULL,
  mime VARCHAR(100) NOT NULL,
  original_name VARCHAR(255) NULL,
  size_bytes INT UNSIGNED NOT NULL,
  width INT NULL,
  height INT NULL,
  duration_seconds INT NULL,
  visibility ENUM('public','private') NOT NULL DEFAULT 'private',
  scope_type VARCHAR(20) NULL,                    -- post, message, community, profile
  scope_id VARCHAR(36) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at TIMESTAMP NULL,
  KEY idx_media_owner (owner_id, created_at),
  KEY idx_media_scope (scope_type, scope_id),
  CONSTRAINT fk_media_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS events (
  id CHAR(36) PRIMARY KEY,
  community_id CHAR(36) NOT NULL,
  created_by CHAR(36) NOT NULL,
  title VARCHAR(200) NOT NULL,
  description TEXT NULL,
  location VARCHAR(255) NULL,
  is_online TINYINT(1) NOT NULL DEFAULT 0,
  starts_at DATETIME NOT NULL,
  ends_at DATETIME NULL,
  capacity INT NULL,
  going_count INT NOT NULL DEFAULT 0,
  interested_count INT NOT NULL DEFAULT 0,
  status ENUM('scheduled','cancelled') NOT NULL DEFAULT 'scheduled',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_events_upcoming (status, starts_at),
  KEY idx_events_community (community_id, starts_at),
  CONSTRAINT fk_events_community FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE CASCADE,
  CONSTRAINT fk_events_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS event_rsvps (
  event_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  status ENUM('going','interested') NOT NULL,
  reminder_sent_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (event_id, user_id),
  KEY idx_rsvps_user (user_id),
  CONSTRAINT fk_rsvps_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
  CONSTRAINT fk_rsvps_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS site_announcements (
  id CHAR(36) PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  body VARCHAR(1000) NULL,
  level ENUM('info','success','warning') NOT NULL DEFAULT 'info',
  link VARCHAR(500) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  starts_at TIMESTAMP NULL,
  ends_at TIMESTAMP NULL,
  created_by_admin CHAR(36) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_announcements_active (is_active, starts_at),
  CONSTRAINT fk_announcements_admin FOREIGN KEY (created_by_admin) REFERENCES admins(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
