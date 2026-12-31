ALTER TABLE users ADD COLUMN email TEXT;
ALTER TABLE users ADD COLUMN phone TEXT;
ALTER TABLE users ADD COLUMN is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1));

CREATE UNIQUE INDEX users_email_unique_idx ON users(LOWER(email)) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX users_single_system_idx ON users(is_system) WHERE is_system = 1;
