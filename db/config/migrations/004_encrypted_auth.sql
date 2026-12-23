ALTER TABLE saved_requests ADD COLUMN auth_encrypted TEXT;
ALTER TABLE request_history ADD COLUMN auth_encrypted TEXT;
