# Database configuration

Numbered SQL migrations in `migrations/` are applied in numeric order. Once a migration has been applied, its contents are immutable: the server records a SHA-256 checksum and refuses startup if it changes. Add a new numbered migration for every schema change. Runtime database and backup files are local sensitive data and must never be committed.
