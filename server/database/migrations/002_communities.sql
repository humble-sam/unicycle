-- 002: Communities, membership, verification, invites, rules, flairs.

CREATE TABLE IF NOT EXISTS communities (
  id CHAR(36) PRIMARY KEY,
  slug VARCHAR(50) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  tagline VARCHAR(160) NULL,
  description TEXT NULL,
  type ENUM('general','city','university','career','interest') NOT NULL,
  visibility ENUM('public','private') NOT NULL DEFAULT 'public',
  -- restricted: viewing/participation requires approved (verified) membership
  is_restricted TINYINT(1) NOT NULL DEFAULT 0,
  allow_anonymous TINYINT(1) NOT NULL DEFAULT 0,
  require_post_approval TINYINT(1) NOT NULL DEFAULT 0,
  is_section TINYINT(1) NOT NULL DEFAULT 0,      -- top-level chat section (Freelancing, Buy & Sell, Campus Lounge)
  section_order INT NOT NULL DEFAULT 0,
  is_featured TINYINT(1) NOT NULL DEFAULT 0,
  template VARCHAR(30) NOT NULL DEFAULT 'default', -- drives per-community UI: freelancing, buysell, lounge, university, city, career...
  accent VARCHAR(20) NOT NULL DEFAULT 'sky',
  icon VARCHAR(50) NOT NULL DEFAULT 'users',
  banner_url VARCHAR(500) NULL,
  institution VARCHAR(255) NULL,                  -- university communities: matches college_domains.institution
  city VARCHAR(100) NULL,
  member_count INT NOT NULL DEFAULT 0,
  post_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at TIMESTAMP NULL,
  KEY idx_communities_type (type, visibility, deleted_at),
  KEY idx_communities_section (is_section, section_order),
  KEY idx_communities_featured (is_featured)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS community_members (
  community_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  role ENUM('member','moderator','admin') NOT NULL DEFAULT 'member',
  status ENUM('active','pending','banned') NOT NULL DEFAULT 'active',
  is_verified TINYINT(1) NOT NULL DEFAULT 0,
  timeout_until TIMESTAMP NULL,
  banned_until TIMESTAMP NULL,                    -- NULL with status=banned means permanent
  ban_reason VARCHAR(255) NULL,
  joined_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (community_id, user_id),
  KEY idx_members_user (user_id, status),
  KEY idx_members_role (community_id, role),
  CONSTRAINT fk_members_community FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE CASCADE,
  CONSTRAINT fk_members_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS community_rules (
  id CHAR(36) PRIMARY KEY,
  community_id CHAR(36) NOT NULL,
  position INT NOT NULL DEFAULT 0,
  title VARCHAR(120) NOT NULL,
  body TEXT NULL,
  KEY idx_rules_community (community_id, position),
  CONSTRAINT fk_rules_community FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS community_flairs (
  id CHAR(36) PRIMARY KEY,
  community_id CHAR(36) NULL,                     -- NULL = global flair available everywhere
  slug VARCHAR(40) NOT NULL,
  name VARCHAR(40) NOT NULL,
  color VARCHAR(20) NOT NULL DEFAULT 'slate',
  position INT NOT NULL DEFAULT 0,
  mod_only TINYINT(1) NOT NULL DEFAULT 0,         -- e.g. Announcement
  UNIQUE KEY uq_flair (community_id, slug),
  CONSTRAINT fk_flairs_community FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- College email domains: empty by default. Configure via admin UI before launch (docs/COLLEGE_DOMAINS.md).
CREATE TABLE IF NOT EXISTS college_domains (
  id CHAR(36) PRIMARY KEY,
  institution VARCHAR(255) NOT NULL,
  domain VARCHAR(255) NOT NULL UNIQUE,
  community_id CHAR(36) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_domains_institution (institution),
  CONSTRAINT fk_domains_community FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS verification_requests (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  community_id CHAR(36) NOT NULL,
  method ENUM('email_domain','manual') NOT NULL,
  college_email VARCHAR(255) NULL,
  code_hash CHAR(64) NULL,                        -- sha256 of the emailed code; never stored in plain text
  code_expires_at TIMESTAMP NULL,
  attempts INT NOT NULL DEFAULT 0,
  note VARCHAR(500) NULL,                         -- user's explanation for manual review
  status ENUM('pending','approved','rejected','expired') NOT NULL DEFAULT 'pending',
  reviewed_by_admin CHAR(36) NULL,
  reviewed_by_user CHAR(36) NULL,
  review_note VARCHAR(500) NULL,
  reviewed_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_verif_status (status, created_at),
  KEY idx_verif_user (user_id, community_id),
  CONSTRAINT fk_verif_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_verif_community FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE CASCADE,
  CONSTRAINT fk_verif_admin FOREIGN KEY (reviewed_by_admin) REFERENCES admins(id) ON DELETE SET NULL,
  CONSTRAINT fk_verif_reviewer FOREIGN KEY (reviewed_by_user) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS community_invites (
  id CHAR(36) PRIMARY KEY,
  community_id CHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,            -- sha256 of the token; the token itself is shown once
  created_by_user CHAR(36) NULL,
  created_by_admin CHAR(36) NULL,
  expires_at TIMESTAMP NULL,
  max_uses INT NULL,
  use_count INT NOT NULL DEFAULT 0,
  revoked_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_invites_community (community_id),
  CONSTRAINT fk_invites_community FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE CASCADE,
  CONSTRAINT fk_invites_user FOREIGN KEY (created_by_user) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_invites_admin FOREIGN KEY (created_by_admin) REFERENCES admins(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
