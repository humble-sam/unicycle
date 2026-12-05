-- 008: Self-service account deletion. Additive: one nullable column on users.
-- Deleted accounts are scrubbed of personal data and kept as an anonymous row so threads and DMs stay intact.

ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP NULL AFTER is_suspended;
