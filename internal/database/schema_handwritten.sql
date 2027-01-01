-- Business note: DDL for tables accessed ONLY by hand-written store methods (raw SQL), never by
-- sqlc-generated queries. They are split out of schema.sql because sqlc would generate model structs
-- (SeriesCustomField / User / Session / UserBookProgress / UserSeriesReview ...) that collide by name with
-- the hand-written business structs in the database package (duplicate-type compile error + models.go drift).
-- sqlc.yaml reads only schema.sql, so keeping these tables here avoids sqlc generating the colliding models.
-- Migrate() loads and runs this via //go:embed (see the combined schemaSQL in store.go), table creation is
-- identical to having them in schema.sql. Keep this file ASCII-only too, in case it is ever fed to sqlc.

-- series_custom_fields: per-series key-value metadata (distinct from series_metadata_provenance).
CREATE TABLE IF NOT EXISTS series_custom_fields (
    series_id INTEGER NOT NULL,
    field_key TEXT NOT NULL,
    field_value TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (series_id, field_key),
    FOREIGN KEY (series_id) REFERENCES series(id) ON DELETE CASCADE
);

-- ============================================================================
-- Site accounts (multi-user)
-- ============================================================================
-- users: site login accounts. role is 'admin' (full control: config/users/libraries/scan/metadata/dedup)
-- or 'regular' (browse + own reading progress/bookmarks/reviews only, cannot edit shared library metadata).
-- password_hash stores a bcrypt digest, never plaintext. must_change_password is set when an admin creates
-- an account, forcing a password change on first login. The first admin inherits the old global reading
-- progress and KOReader accounts (see migration logic).
-- username is byte-exact everywhere (default BINARY collation): 'Alice' and 'alice' are two separate
-- accounts, and every lookup plus every rate-limit bucket key must use that same ruler. Do not switch
-- this to COLLATE NOCASE before reading docs/adr/0003: on a database that already holds such a pair the
-- unique index refuses to build, and a failed migration means the server does not start at all.
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT 'regular',
    display_name TEXT NOT NULL DEFAULT '',
    must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username);

-- sessions: server-side sessions. id stores the SHA-256 of the cookie token (the cookie holds the raw
-- random token, the DB never stores plaintext). csrf_token is issued to the client and required in the
-- X-CSRF-Token header for mutating requests. Sessions expire at expires_at, all of a user's sessions are
-- cleared on password change or logout.
CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    csrf_token TEXT NOT NULL DEFAULT '',
    user_agent TEXT NOT NULL DEFAULT '',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME NOT NULL,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

-- ============================================================================
-- Per-user reading progress (multi-user phase 2)
-- ============================================================================
-- user_book_progress: each user's per-book progress (replaces the old global books.last_read_page/_at).
-- Old global progress migrates here for the first admin (see MigrateGlobalProgressToUser). Writes go here,
-- reads overlay the current user onto book responses. books.last_read_page/_at are kept as the migration
-- source and are no longer read/written by the web UI.
CREATE TABLE IF NOT EXISTS user_book_progress (
    user_id INTEGER NOT NULL,
    book_id INTEGER NOT NULL,
    last_read_page INTEGER,
    last_read_at DATETIME,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, book_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_user_book_progress_book ON user_book_progress(book_id);
CREATE INDEX IF NOT EXISTS idx_user_book_progress_user_read ON user_book_progress(user_id, last_read_page) WHERE last_read_page > 0;
CREATE INDEX IF NOT EXISTS idx_user_book_progress_user_time ON user_book_progress(user_id, last_read_at) WHERE last_read_at IS NOT NULL;

-- user_series_progress: per-user x per-series aggregate derived from user_book_progress (progress bar /
-- read+completed counts / recent read). Equivalent to the old series_stats progress columns but split per
-- user, series_stats keeps only the global cover/tag cache. List/search/smart-collection/dashboard LEFT
-- JOIN this by current user, and it is refreshed per (user, series) after each progress write.
CREATE TABLE IF NOT EXISTS user_series_progress (
    user_id INTEGER NOT NULL,
    series_id INTEGER NOT NULL,
    read_pages INTEGER NOT NULL DEFAULT 0,
    read_book_count INTEGER NOT NULL DEFAULT 0,
    completed_book_count INTEGER NOT NULL DEFAULT 0,
    last_read_at DATETIME,
    last_read_book_id INTEGER NOT NULL DEFAULT 0,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, series_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (series_id) REFERENCES series(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_user_series_progress_last_read ON user_series_progress(user_id, last_read_at);
CREATE INDEX IF NOT EXISTS idx_user_series_progress_series ON user_series_progress(series_id);

-- ============================================================================
-- Deep statistics (item 6): per-user activity / reading time / series reviews
-- ============================================================================
-- user_reading_activity: per-user daily pages read, replacing the global reading_activity for the heatmap /
-- reading streak / annual-monthly review. Old global reading_activity migrates to the first admin, going
-- forward writes are dual (global + per-user).
CREATE TABLE IF NOT EXISTS user_reading_activity (
    user_id INTEGER NOT NULL,
    book_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    pages_read INTEGER NOT NULL DEFAULT 0,
    read_seconds INTEGER NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, book_id, date),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_user_reading_activity_user_date ON user_reading_activity(user_id, date);

-- user_book_reading_time: per-user, per-book accumulated "active reading" seconds (client-timed, additive).
CREATE TABLE IF NOT EXISTS user_book_reading_time (
    user_id INTEGER NOT NULL,
    book_id INTEGER NOT NULL,
    total_seconds INTEGER NOT NULL DEFAULT 0,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, book_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_user_book_reading_time_user ON user_book_reading_time(user_id);

-- user_series_review: each user's personal rating (1-5) + short review per series (distinct from the global
-- series.rating scraped metadata).
CREATE TABLE IF NOT EXISTS user_series_review (
    user_id INTEGER NOT NULL,
    series_id INTEGER NOT NULL,
    rating REAL,
    review TEXT NOT NULL DEFAULT '',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, series_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (series_id) REFERENCES series(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_user_series_review_series ON user_series_review(series_id);
CREATE TABLE IF NOT EXISTS library_relocation_protection (
 library_id INTEGER PRIMARY KEY REFERENCES libraries(id) ON DELETE CASCADE,
 operation_id INTEGER NOT NULL,
 plan_id INTEGER NOT NULL,
 facts_digest TEXT NOT NULL,
 anomaly_count INTEGER NOT NULL,
 scan_mode TEXT NOT NULL,
 scan_interval INTEGER NOT NULL,
 scan_formats TEXT NOT NULL
);

-- Durable comparison metadata. user_id=0 is the legacy anonymous reader.
CREATE TABLE IF NOT EXISTS reading_position_basis (
 user_id INTEGER NOT NULL,
 book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
 changed_at_ns INTEGER NOT NULL,
 fact_id TEXT NOT NULL DEFAULT '',
 PRIMARY KEY (user_id,book_id)
);


CREATE TABLE IF NOT EXISTS reading_position_receipts (
 user_id INTEGER NOT NULL,
 book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
 fact_id TEXT NOT NULL,
 PRIMARY KEY (user_id, book_id, fact_id)
);


CREATE TABLE IF NOT EXISTS reading_operations (
 user_id INTEGER NOT NULL,
 operation_id TEXT NOT NULL,
 occurred_at_ns INTEGER NOT NULL,
 PRIMARY KEY (user_id,operation_id)
);

-- Independent delegated credentials. The token plaintext is never persisted.
CREATE TABLE IF NOT EXISTS mcp_credentials (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    library_ids TEXT NOT NULL,
    capabilities TEXT NOT NULL,
    revoked BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_mcp_credentials_user ON mcp_credentials(user_id);

-- Complete immutable metadata operation receipts and undo material. No automatic expiry.
-- Identity columns intentionally survive deletion of users, credentials and targets.
CREATE TABLE IF NOT EXISTS metadata_operations (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL,
    credential_id TEXT NOT NULL,
    request_key TEXT NOT NULL,
    request_hash TEXT NOT NULL,
    series_id INTEGER NOT NULL,
    library_id INTEGER NOT NULL,
    parent_id TEXT NOT NULL DEFAULT '',
    outcome TEXT NOT NULL,
    payload TEXT NOT NULL,
    UNIQUE(user_id, credential_id, request_key)
);
CREATE INDEX IF NOT EXISTS idx_metadata_operations_series ON metadata_operations(series_id, sequence);
CREATE UNIQUE INDEX IF NOT EXISTS idx_metadata_operations_undo ON metadata_operations(parent_id)
    WHERE parent_id <> '' AND outcome = 'changed';

-- Immutable cover retention references. A resource may belong to several receipts.
CREATE TABLE IF NOT EXISTS metadata_cover_materials (
 operation_id TEXT NOT NULL REFERENCES metadata_operations(id),
 path TEXT NOT NULL,
 PRIMARY KEY(operation_id,path)
);
CREATE INDEX IF NOT EXISTS idx_metadata_cover_materials_path ON metadata_cover_materials(path);

-- No backfill: historical scans cannot be distinguished from edits or renames.
CREATE TABLE IF NOT EXISTS series_arrivals (
    series_id INTEGER NOT NULL REFERENCES series(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    scan TEXT NOT NULL,
    occurred INTEGER NOT NULL,
    quantity INTEGER NOT NULL,
    unit TEXT NOT NULL,
    PRIMARY KEY (series_id, kind)
);

CREATE TABLE IF NOT EXISTS user_library_order (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    library_id INTEGER NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    pinned BOOLEAN NOT NULL,
    PRIMARY KEY (user_id, library_id)
);
CREATE INDEX IF NOT EXISTS idx_library_order_library ON user_library_order(library_id);

CREATE TABLE IF NOT EXISTS reading_history_removals (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    through_ns INTEGER NOT NULL,
    PRIMARY KEY(user_id, book_id)
);
CREATE INDEX IF NOT EXISTS idx_history_removals_book ON reading_history_removals(book_id);

CREATE TABLE IF NOT EXISTS reading_history_sources (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    read_ns INTEGER,
    marked_ns INTEGER,
    PRIMARY KEY(user_id, book_id)
);
CREATE INDEX IF NOT EXISTS idx_history_sources_book ON reading_history_sources(book_id);

CREATE TABLE IF NOT EXISTS user_home_layout (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    modules TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_series_favorites (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    series_id INTEGER NOT NULL REFERENCES series(id) ON DELETE CASCADE,
    PRIMARY KEY(user_id, series_id)
);
CREATE INDEX IF NOT EXISTS idx_user_series_favorites_series ON user_series_favorites(series_id);
