-- 004: Discord-style chat: channels, DMs, messages, reactions, read state, voice presence.

CREATE TABLE IF NOT EXISTS channels (
  id CHAR(36) PRIMARY KEY,
  community_id CHAR(36) NOT NULL,
  slug VARCHAR(50) NOT NULL,
  name VARCHAR(50) NOT NULL,
  topic VARCHAR(255) NULL,
  type ENUM('text','voice','announcement') NOT NULL DEFAULT 'text',
  -- minimum community role able to read/write; 'verified' = verified member
  min_role ENUM('member','verified','moderator','admin') NOT NULL DEFAULT 'member',
  position INT NOT NULL DEFAULT 0,
  slowmode_seconds INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at TIMESTAMP NULL,
  UNIQUE KEY uq_channel_slug (community_id, slug),
  KEY idx_channels_community (community_id, position),
  CONSTRAINT fk_channels_community FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS conversations (
  id CHAR(36) PRIMARY KEY,
  is_group TINYINT(1) NOT NULL DEFAULT 0,
  title VARCHAR(100) NULL,
  dm_key CHAR(73) NULL UNIQUE,                    -- "<smallerUserId>:<largerUserId>" for 1:1, prevents duplicates
  created_by CHAR(36) NOT NULL,
  last_message_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_conversations_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  last_read_message_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
  muted_until TIMESTAMP NULL,
  left_at TIMESTAMP NULL,
  joined_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (conversation_id, user_id),
  KEY idx_conv_members_user (user_id, left_at),
  CONSTRAINT fk_conv_members_conv FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
  CONSTRAINT fk_conv_members_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One table for channel and DM messages. BIGINT id gives cheap, ordered pagination cursors.
CREATE TABLE IF NOT EXISTS messages (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  channel_id CHAR(36) NULL,
  conversation_id CHAR(36) NULL,
  author_id CHAR(36) NOT NULL,
  type ENUM('text','image','file','voice','gif','system') NOT NULL DEFAULT 'text',
  body TEXT NULL,
  attachments JSON NULL,                          -- [{id, kind, mime, name, size, duration}]
  link_preview JSON NULL,
  reply_to_id BIGINT UNSIGNED NULL,
  thread_root_id BIGINT UNSIGNED NULL,
  thread_reply_count INT NOT NULL DEFAULT 0,
  forwarded_from_id BIGINT UNSIGNED NULL,
  mentions JSON NULL,                             -- {users:[ids], roles:['moderator',...]}
  pinned_at TIMESTAMP NULL,
  pinned_by CHAR(36) NULL,
  edited_at TIMESTAMP NULL,
  deleted_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_messages_channel (channel_id, id),
  KEY idx_messages_conversation (conversation_id, id),
  KEY idx_messages_thread (thread_root_id, id),
  KEY idx_messages_author (author_id, created_at),
  FULLTEXT KEY ft_messages (body),
  CONSTRAINT fk_messages_channel FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE,
  CONSTRAINT fk_messages_conversation FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
  CONSTRAINT fk_messages_author FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT chk_messages_target CHECK ((channel_id IS NULL) <> (conversation_id IS NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS message_reactions (
  message_id BIGINT UNSIGNED NOT NULL,
  user_id CHAR(36) NOT NULL,
  emoji VARCHAR(64) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (message_id, user_id, emoji),
  CONSTRAINT fk_reactions_message FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
  CONSTRAINT fk_reactions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS channel_reads (
  channel_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  last_read_message_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
  muted_until TIMESTAMP NULL,
  notify_level ENUM('all','mentions','none') NOT NULL DEFAULT 'mentions',
  PRIMARY KEY (channel_id, user_id),
  CONSTRAINT fk_channel_reads_channel FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE,
  CONSTRAINT fk_channel_reads_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS custom_emojis (
  id CHAR(36) PRIMARY KEY,
  community_id CHAR(36) NOT NULL,
  name VARCHAR(32) NOT NULL,
  media_id CHAR(36) NOT NULL,
  created_by CHAR(36) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_emoji_name (community_id, name),
  CONSTRAINT fk_emoji_community FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS voice_participants (
  channel_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  is_muted TINYINT(1) NOT NULL DEFAULT 0,
  joined_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (channel_id, user_id),
  CONSTRAINT fk_voice_channel FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE,
  CONSTRAINT fk_voice_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Cross-process realtime fan-out: every server process tails this table, so delivery works even when
-- the host runs several Node processes or WebSockets are unavailable (long-poll fallback reads it too).
CREATE TABLE IF NOT EXISTS realtime_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  topic VARCHAR(80) NOT NULL,                     -- channel:<id> | conversation:<id> | user:<id>
  event VARCHAR(40) NOT NULL,
  payload JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_realtime_topic (topic, id),
  KEY idx_realtime_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
