-- 007: Google sign-in. Additive: one nullable column + unique index on users.
-- google_sub is Google's stable account id ("sub" claim); email can change, sub never does.

ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub VARCHAR(64) NULL AFTER password_hash;
ALTER TABLE users ADD UNIQUE INDEX IF NOT EXISTS uq_users_google_sub (google_sub);
