-- 003: Reddit-style discussion: posts, comments, votes, polls, saves.

CREATE TABLE IF NOT EXISTS posts (
  id CHAR(36) PRIMARY KEY,
  community_id CHAR(36) NOT NULL,
  author_id CHAR(36) NOT NULL,                    -- always stored, even for anonymous posts (visible to moderators only)
  is_anonymous TINYINT(1) NOT NULL DEFAULT 0,
  type ENUM('text','image','video','link','poll','file','listing') NOT NULL DEFAULT 'text',
  title VARCHAR(300) NOT NULL,
  body MEDIUMTEXT NULL,
  url VARCHAR(2000) NULL,
  link_title VARCHAR(300) NULL,
  link_description VARCHAR(500) NULL,
  link_image VARCHAR(2000) NULL,
  media JSON NULL,                                -- [{id, kind, mime, name, size}] references media.id
  flair_id CHAR(36) NULL,
  product_id CHAR(36) NULL,                       -- Buy & Sell: links an existing marketplace listing
  gig_category VARCHAR(50) NULL,                  -- Freelancing structured fields
  budget_min INT NULL,
  budget_max INT NULL,
  deadline DATE NULL,
  skills JSON NULL,
  crosspost_of CHAR(36) NULL,
  score INT NOT NULL DEFAULT 0,
  upvotes INT NOT NULL DEFAULT 0,
  downvotes INT NOT NULL DEFAULT 0,
  comment_count INT NOT NULL DEFAULT 0,
  hot_rank DOUBLE NOT NULL DEFAULT 0,             -- see docs/RANKING.md; recomputed on every vote
  is_pinned TINYINT(1) NOT NULL DEFAULT 0,
  is_announcement TINYINT(1) NOT NULL DEFAULT 0,
  is_locked TINYINT(1) NOT NULL DEFAULT 0,
  status ENUM('published','pending','removed','deleted') NOT NULL DEFAULT 'published',
  removed_reason VARCHAR(255) NULL,
  edited_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_posts_community_new (community_id, status, created_at),
  KEY idx_posts_community_hot (community_id, status, hot_rank),
  KEY idx_posts_community_top (community_id, status, score),
  KEY idx_posts_status_new (status, created_at),
  KEY idx_posts_author (author_id, created_at),
  KEY idx_posts_product (product_id),
  FULLTEXT KEY ft_posts (title, body),
  CONSTRAINT fk_posts_community FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE CASCADE,
  CONSTRAINT fk_posts_author FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_posts_flair FOREIGN KEY (flair_id) REFERENCES community_flairs(id) ON DELETE SET NULL,
  CONSTRAINT fk_posts_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL,
  CONSTRAINT fk_posts_crosspost FOREIGN KEY (crosspost_of) REFERENCES posts(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS post_votes (
  post_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  value TINYINT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (post_id, user_id),
  KEY idx_post_votes_user (user_id),
  CONSTRAINT fk_post_votes_post FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
  CONSTRAINT fk_post_votes_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT chk_post_vote_value CHECK (value IN (-1, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS comments (
  id CHAR(36) PRIMARY KEY,
  post_id CHAR(36) NOT NULL,
  parent_id CHAR(36) NULL,
  author_id CHAR(36) NOT NULL,
  is_anonymous TINYINT(1) NOT NULL DEFAULT 0,
  body TEXT NOT NULL,
  depth TINYINT UNSIGNED NOT NULL DEFAULT 0,
  score INT NOT NULL DEFAULT 0,
  upvotes INT NOT NULL DEFAULT 0,
  downvotes INT NOT NULL DEFAULT 0,
  status ENUM('published','removed','deleted') NOT NULL DEFAULT 'published',
  edited_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_comments_post (post_id, created_at),
  KEY idx_comments_parent (parent_id),
  KEY idx_comments_author (author_id, created_at),
  FULLTEXT KEY ft_comments (body),
  CONSTRAINT fk_comments_post FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
  CONSTRAINT fk_comments_parent FOREIGN KEY (parent_id) REFERENCES comments(id) ON DELETE CASCADE,
  CONSTRAINT fk_comments_author FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS comment_votes (
  comment_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  value TINYINT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (comment_id, user_id),
  KEY idx_comment_votes_user (user_id),
  CONSTRAINT fk_comment_votes_comment FOREIGN KEY (comment_id) REFERENCES comments(id) ON DELETE CASCADE,
  CONSTRAINT fk_comment_votes_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT chk_comment_vote_value CHECK (value IN (-1, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS saved_posts (
  user_id CHAR(36) NOT NULL,
  post_id CHAR(36) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, post_id),
  KEY idx_saved_created (user_id, created_at),
  CONSTRAINT fk_saved_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_saved_post FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS poll_options (
  id CHAR(36) PRIMARY KEY,
  post_id CHAR(36) NOT NULL,
  position TINYINT NOT NULL,
  label VARCHAR(120) NOT NULL,
  vote_count INT NOT NULL DEFAULT 0,
  UNIQUE KEY uq_poll_option_pos (post_id, position),
  CONSTRAINT fk_poll_options_post FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS poll_votes (
  post_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  option_id CHAR(36) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (post_id, user_id),                 -- one vote per user per poll
  CONSTRAINT fk_poll_votes_post FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
  CONSTRAINT fk_poll_votes_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_poll_votes_option FOREIGN KEY (option_id) REFERENCES poll_options(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
