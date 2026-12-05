-- 009: Revision round 2 schema. Additive only: new tables, new nullable/defaulted columns, enum values appended.

-- ---- Cities & colleges -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cities (
  id CHAR(36) PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  slug VARCHAR(60) NOT NULL UNIQUE,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS colleges (
  id CHAR(36) PRIMARY KEY,
  city_id CHAR(36) NOT NULL,
  name VARCHAR(255) NOT NULL,
  slug VARCHAR(120) NOT NULL UNIQUE,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  needs_review TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_college_city_name (city_id, name),
  CONSTRAINT fk_colleges_city FOREIGN KEY (city_id) REFERENCES cities(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---- Community scope ---------------------------------------------------------------------------
ALTER TABLE communities
  ADD COLUMN IF NOT EXISTS scope_type ENUM('global','city','college') NOT NULL DEFAULT 'global',
  ADD COLUMN IF NOT EXISTS city_id CHAR(36) NULL,
  ADD COLUMN IF NOT EXISTS college_id CHAR(36) NULL,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMP NULL;
ALTER TABLE communities ADD INDEX IF NOT EXISTS idx_communities_scope (scope_type, city_id, college_id);

CREATE TABLE IF NOT EXISTS community_slug_redirects (
  old_slug VARCHAR(50) PRIMARY KEY,
  community_id CHAR(36) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_slug_redirect_community FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One visible group chat per community; other channels are archived, not deleted.
ALTER TABLE channels ADD COLUMN IF NOT EXISTS archived_at TIMESTAMP NULL;

-- ---- Users: college, onboarding, consent, sessions, identity default -----------------------------
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS college_id CHAR(36) NULL,
  ADD COLUMN IF NOT EXISTS city_id CHAR(36) NULL,
  ADD COLUMN IF NOT EXISTS onboarding_completed_at TIMESTAMP NULL,
  ADD COLUMN IF NOT EXISTS college_changed_at TIMESTAMP NULL,
  ADD COLUMN IF NOT EXISTS consent_at TIMESTAMP NULL,
  ADD COLUMN IF NOT EXISTS consent_version VARCHAR(20) NULL,
  ADD COLUMN IF NOT EXISTS token_version INT NOT NULL DEFAULT 0;
ALTER TABLE users ADD INDEX IF NOT EXISTS idx_users_college (college_id);

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS default_identity_mode ENUM('anonymous','real') NOT NULL DEFAULT 'anonymous';

-- ---- Marketplace scope -------------------------------------------------------------------------
ALTER TABLE products
  ADD COLUMN IF NOT EXISTS college_id CHAR(36) NULL,
  ADD COLUMN IF NOT EXISTS city_id CHAR(36) NULL,
  ADD COLUMN IF NOT EXISTS visibility ENUM('college','city') NOT NULL DEFAULT 'college';
ALTER TABLE products ADD INDEX IF NOT EXISTS idx_products_scope (college_id, city_id, visibility, is_active);

-- ---- Identity: aliases (per context, HMAC-generated, never reversible without the server secret) ---
CREATE TABLE IF NOT EXISTS identity_aliases (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  context_type ENUM('community','conversation','task') NOT NULL,
  context_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  generation INT NOT NULL DEFAULT 0,
  alias VARCHAR(40) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_alias_in_context (context_type, context_id, alias),
  UNIQUE KEY uq_alias_user_gen (context_type, context_id, user_id, generation),
  CONSTRAINT fk_alias_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Identity snapshot on content (immutable once published)
ALTER TABLE posts ADD COLUMN IF NOT EXISTS alias VARCHAR(40) NULL;
ALTER TABLE comments ADD COLUMN IF NOT EXISTS alias VARCHAR(40) NULL;
ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS is_anonymous TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS alias VARCHAR(40) NULL,
  ADD COLUMN IF NOT EXISTS context_type VARCHAR(20) NULL,
  ADD COLUMN IF NOT EXISTS context_id VARCHAR(36) NULL;

-- ---- DMs: per-side identity, requests ----------------------------------------------------------
ALTER TABLE conversation_members
  ADD COLUMN IF NOT EXISTS identity_mode ENUM('anonymous','real') NULL,
  ADD COLUMN IF NOT EXISTS alias VARCHAR(40) NULL,
  ADD COLUMN IF NOT EXISTS revealed_at TIMESTAMP NULL,
  ADD COLUMN IF NOT EXISTS request_status ENUM('none','pending','accepted','declined') NOT NULL DEFAULT 'none';
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS read_only TINYINT(1) NOT NULL DEFAULT 0;

-- Blocks created from anonymous contexts keep a label instead of a name
ALTER TABLE blocks ADD COLUMN IF NOT EXISTS label VARCHAR(80) NULL;

-- ---- Freelancing task marketplace ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS task_categories (
  id CHAR(36) PRIMARY KEY,
  slug VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(60) NOT NULL,
  position INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS task_rules (
  id CHAR(36) PRIMARY KEY,
  text VARCHAR(255) NOT NULL,
  position INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tasks (
  id CHAR(36) PRIMARY KEY,
  poster_id CHAR(36) NOT NULL,
  city_id CHAR(36) NOT NULL,
  college_id CHAR(36) NOT NULL,
  category_id CHAR(36) NULL,
  title VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  budget INT UNSIGNED NOT NULL,
  deadline DATE NULL,
  is_urgent TINYINT(1) NOT NULL DEFAULT 0,
  status ENUM('open','accepted','completed','cancelled','expired') NOT NULL DEFAULT 'open',
  poster_mode ENUM('anonymous','real') NOT NULL DEFAULT 'anonymous',
  poster_alias VARCHAR(40) NULL,
  acceptor_id CHAR(36) NULL,
  acceptor_mode ENUM('anonymous','real') NULL,
  acceptor_alias VARCHAR(40) NULL,
  accepted_at TIMESTAMP NULL,
  completed_at TIMESTAMP NULL,
  cancelled_at TIMESTAMP NULL,
  removed_at TIMESTAMP NULL,
  removed_reason VARCHAR(255) NULL,
  last_activity_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_tasks_scope (city_id, status, created_at),
  KEY idx_tasks_college (college_id, status),
  KEY idx_tasks_poster (poster_id, created_at),
  KEY idx_tasks_acceptor (acceptor_id, status),
  CONSTRAINT fk_tasks_poster FOREIGN KEY (poster_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_tasks_acceptor FOREIGN KEY (acceptor_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_tasks_category FOREIGN KEY (category_id) REFERENCES task_categories(id) ON DELETE SET NULL,
  CONSTRAINT fk_tasks_city FOREIGN KEY (city_id) REFERENCES cities(id),
  CONSTRAINT fk_tasks_college FOREIGN KEY (college_id) REFERENCES colleges(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Reports can now target listings and tasks too (enum values appended — additive)
ALTER TABLE reports MODIFY COLUMN target_type ENUM('post','comment','message','user','listing','task') NOT NULL;
