-- 011: Revision round 3 schema (additive only).
-- Flats/rooms/PG fields, soft listing delete + mark sold, storage cleanup queue, hidden notifications,
-- admin post/comment removal metadata, "Other" college suggestions, private mobile number, single anon_alias,
-- and freelancer profiles.

-- ---- Users: mobile number, "Other" college free-text, single permanent anonymous alias ----------
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS phone VARCHAR(20) NULL,
  ADD COLUMN IF NOT EXISTS phone_updated_at TIMESTAMP NULL,
  ADD COLUMN IF NOT EXISTS college_other_name VARCHAR(120) NULL,
  ADD COLUMN IF NOT EXISTS city_other_name VARCHAR(80) NULL,
  ADD COLUMN IF NOT EXISTS anon_alias VARCHAR(40) NULL;
ALTER TABLE users ADD INDEX IF NOT EXISTS idx_users_phone (phone);
ALTER TABLE users ADD UNIQUE INDEX IF NOT EXISTS uq_users_anon_alias (anon_alias);

-- ---- "Other" college suggestions queue (admin review -> real college) --------------------------
CREATE TABLE IF NOT EXISTS college_suggestions (
  id CHAR(36) PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  normalized_name VARCHAR(120) NOT NULL,
  city_id CHAR(36) NULL,
  city_text VARCHAR(80) NULL,
  user_id CHAR(36) NULL,
  status ENUM('pending','converted','dismissed') NOT NULL DEFAULT 'pending',
  college_id CHAR(36) NULL,
  resolved_by CHAR(36) NULL,
  resolved_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_college_suggestions_status (status, normalized_name),
  KEY idx_college_suggestions_user (user_id, normalized_name),
  CONSTRAINT fk_cs_city FOREIGN KEY (city_id) REFERENCES cities(id) ON DELETE SET NULL,
  CONSTRAINT fk_cs_college FOREIGN KEY (college_id) REFERENCES colleges(id) ON DELETE SET NULL,
  CONSTRAINT fk_cs_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---- Marketplace: flats/rooms/PG fields, soft delete, mark sold --------------------------------
ALTER TABLE products
  ADD COLUMN IF NOT EXISTS flat_type ENUM('flat','room','pg') NULL,
  ADD COLUMN IF NOT EXISTS deposit INT UNSIGNED NULL,
  ADD COLUMN IF NOT EXISTS furnishing ENUM('unfurnished','semi','fully') NULL,
  ADD COLUMN IF NOT EXISTS bedrooms TINYINT UNSIGNED NULL,
  ADD COLUMN IF NOT EXISTS bathrooms TINYINT UNSIGNED NULL,
  ADD COLUMN IF NOT EXISTS locality VARCHAR(120) NULL,
  ADD COLUMN IF NOT EXISTS available_from DATE NULL,
  ADD COLUMN IF NOT EXISTS preferred_tenant ENUM('any','boys','girls','family') NULL,
  ADD COLUMN IF NOT EXISTS amenities LONGTEXT NULL,
  ADD COLUMN IF NOT EXISTS sold_at TIMESTAMP NULL,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP NULL,
  ADD COLUMN IF NOT EXISTS deleted_by VARCHAR(20) NULL;
ALTER TABLE products ADD INDEX IF NOT EXISTS idx_products_deleted (deleted_at, sold_at);
ALTER TABLE products ADD INDEX IF NOT EXISTS idx_products_flat (category, flat_type);

-- ---- Async storage cleanup queue ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS storage_cleanup_queue (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  provider VARCHAR(30) NOT NULL DEFAULT 'uploads',
  storage_key VARCHAR(255) NOT NULL,
  reason VARCHAR(60) NULL,
  attempts INT NOT NULL DEFAULT 0,
  last_error VARCHAR(255) NULL,
  processed_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_cleanup_pending (processed_at, attempts, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---- Notifications: soft hide when target item is deleted/removed ------------------------------
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS hidden_at TIMESTAMP NULL;
ALTER TABLE notifications ADD INDEX IF NOT EXISTS idx_notifications_hidden (user_id, hidden_at, read_at);

-- ---- Moderation removal tracking on posts & comments -------------------------------------------
ALTER TABLE posts
  ADD COLUMN IF NOT EXISTS removed_at TIMESTAMP NULL,
  ADD COLUMN IF NOT EXISTS removed_by VARCHAR(20) NULL;
ALTER TABLE comments
  ADD COLUMN IF NOT EXISTS removed_reason VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS removed_at TIMESTAMP NULL;

-- Reports can target freelancer profiles too (additive enum append)
ALTER TABLE reports MODIFY COLUMN target_type ENUM('post','comment','message','user','listing','task','freelancer') NOT NULL;

-- ---- Freelancer profiles & indexed skills ------------------------------------------------------
CREATE TABLE IF NOT EXISTS freelancer_profiles (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  headline VARCHAR(120) NOT NULL,
  bio TEXT NULL,
  skills LONGTEXT NOT NULL,
  categories LONGTEXT NULL,
  rate_type ENUM('hour','project') NOT NULL DEFAULT 'project',
  rate_min INT UNSIGNED NULL,
  rate_max INT UNSIGNED NULL,
  availability ENUM('available','busy') NOT NULL DEFAULT 'available',
  experience ENUM('student','beginner','intermediate','experienced') NOT NULL DEFAULT 'student',
  portfolio_links LONGTEXT NULL,
  identity_mode ENUM('anonymous','real') NOT NULL DEFAULT 'anonymous',
  is_published TINYINT(1) NOT NULL DEFAULT 1,
  city_id CHAR(36) NULL,
  college_id CHAR(36) NULL,
  removed_at TIMESTAMP NULL,
  removed_reason VARCHAR(255) NULL,
  deleted_at TIMESTAMP NULL,
  last_activity_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_fp_user (user_id, deleted_at),
  KEY idx_fp_browse (deleted_at, removed_at, is_published, city_id, created_at),
  CONSTRAINT fk_fp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_fp_city FOREIGN KEY (city_id) REFERENCES cities(id) ON DELETE SET NULL,
  CONSTRAINT fk_fp_college FOREIGN KEY (college_id) REFERENCES colleges(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS freelancer_skills (
  profile_id CHAR(36) NOT NULL,
  skill VARCHAR(40) NOT NULL,
  PRIMARY KEY (profile_id, skill),
  KEY idx_fs_skill (skill),
  CONSTRAINT fk_fs_profile FOREIGN KEY (profile_id) REFERENCES freelancer_profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
