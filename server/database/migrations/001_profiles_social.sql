-- 001: Profile fields for the social platform. Additive: new nullable/defaulted columns only.

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS username VARCHAR(32) NULL AFTER full_name,
  ADD COLUMN IF NOT EXISTS bio VARCHAR(500) NULL,
  ADD COLUMN IF NOT EXISTS banner_url VARCHAR(500) NULL,
  ADD COLUMN IF NOT EXISTS city VARCHAR(100) NULL,
  ADD COLUMN IF NOT EXISTS post_karma INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS comment_karma INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_verified_student TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS verified_college VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS show_activity TINYINT(1) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS dm_privacy ENUM('everyone','following','nobody') NOT NULL DEFAULT 'everyone',
  ADD COLUMN IF NOT EXISTS locale ENUM('en','hinglish') NOT NULL DEFAULT 'en',
  ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMP NULL;

ALTER TABLE profiles ADD UNIQUE INDEX IF NOT EXISTS uq_profiles_username (username);

CREATE TABLE IF NOT EXISTS follows (
  follower_id CHAR(36) NOT NULL,
  followee_id CHAR(36) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (follower_id, followee_id),
  KEY idx_follows_followee (followee_id, created_at),
  CONSTRAINT fk_follows_follower FOREIGN KEY (follower_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_follows_followee FOREIGN KEY (followee_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT chk_follows_self CHECK (follower_id <> followee_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS blocks (
  blocker_id CHAR(36) NOT NULL,
  blocked_id CHAR(36) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (blocker_id, blocked_id),
  KEY idx_blocks_blocked (blocked_id),
  CONSTRAINT fk_blocks_blocker FOREIGN KEY (blocker_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_blocks_blocked FOREIGN KEY (blocked_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT chk_blocks_self CHECK (blocker_id <> blocked_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS badges (
  id CHAR(36) PRIMARY KEY,
  slug VARCHAR(50) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  description VARCHAR(255) NOT NULL,
  icon VARCHAR(50) NOT NULL DEFAULT 'award',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_badges (
  user_id CHAR(36) NOT NULL,
  badge_id CHAR(36) NOT NULL,
  awarded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, badge_id),
  CONSTRAINT fk_user_badges_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_user_badges_badge FOREIGN KEY (badge_id) REFERENCES badges(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
