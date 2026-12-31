ALTER TABLE feature_settings ADD COLUMN globally_enabled INTEGER NOT NULL DEFAULT 1 CHECK (globally_enabled IN (0, 1));
