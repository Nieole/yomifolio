-- Series identification: durable conclusions per series and source, and the facts the
-- identification status is derived from. Hand-written SQL only (internal/application/identification).
CREATE TABLE IF NOT EXISTS series_identifications (
 series_id INTEGER NOT NULL,
 source TEXT NOT NULL,
 entry_id TEXT NOT NULL,
 entry_url TEXT NOT NULL DEFAULT '',
 source_title TEXT NOT NULL DEFAULT '',
 original_name TEXT NOT NULL DEFAULT '',
 aliases TEXT NOT NULL DEFAULT '[]',
 confirmer TEXT NOT NULL,
 confirmer_user_id INTEGER NOT NULL DEFAULT 0,
 credential_id TEXT NOT NULL DEFAULT '',
 reason TEXT NOT NULL DEFAULT '',
 confirmed_at DATETIME NOT NULL,
 PRIMARY KEY(series_id, source),
 FOREIGN KEY(series_id) REFERENCES series(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS series_excluded_candidates (
 series_id INTEGER NOT NULL,
 source TEXT NOT NULL,
 entry_id TEXT NOT NULL,
 entry_url TEXT NOT NULL DEFAULT '',
 origin TEXT NOT NULL,
 created_at DATETIME NOT NULL,
 PRIMARY KEY(series_id, source, entry_id),
 FOREIGN KEY(series_id) REFERENCES series(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS series_identification_reports (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 series_id INTEGER NOT NULL,
 category TEXT NOT NULL,
 blocks_identification BOOLEAN NOT NULL,
 reason TEXT NOT NULL DEFAULT '',
 reporter_user_id INTEGER NOT NULL DEFAULT 0,
 credential_id TEXT NOT NULL DEFAULT '',
 created_at DATETIME NOT NULL,
 closed_at DATETIME,
 resolution TEXT NOT NULL DEFAULT '',
 FOREIGN KEY(series_id) REFERENCES series(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_series_identification_reports_open ON series_identification_reports(series_id) WHERE closed_at IS NULL;
CREATE TABLE IF NOT EXISTS series_identification_decisions (
 series_id INTEGER PRIMARY KEY,
 owner_reviewed_at DATETIME,
 recheck_at DATETIME,
 recheck_reason TEXT NOT NULL DEFAULT '',
 not_found_at DATETIME,
 not_found_sources TEXT NOT NULL DEFAULT '[]',
 -- Sources enabled when the not-found verdict's packet was fetched, searched or not. A source
 -- outside both lists counts as newly enabled and reopens the series.
 not_found_considered TEXT NOT NULL DEFAULT '[]',
 FOREIGN KEY(series_id) REFERENCES series(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS identification_history_derivations (
 name TEXT PRIMARY KEY,
 derived_at DATETIME NOT NULL
);
CREATE TABLE IF NOT EXISTS series_evidence_packets (
 series_id INTEGER PRIMARY KEY,
 packet TEXT NOT NULL,
 fetched_at DATETIME NOT NULL,
 FOREIGN KEY(series_id) REFERENCES series(id) ON DELETE CASCADE
);
-- A claim lease keeps a series away from other claims until expires_at (unix nanoseconds).
CREATE TABLE IF NOT EXISTS series_identification_leases (
 series_id INTEGER PRIMARY KEY,
 credential_id TEXT NOT NULL,
 user_id INTEGER NOT NULL,
 expires_at INTEGER NOT NULL,
 FOREIGN KEY(series_id) REFERENCES series(id) ON DELETE CASCADE
);
-- The stored result of one verdict submission, replayed for the same credential and request key.
CREATE TABLE IF NOT EXISTS identification_submissions (
 credential_id TEXT NOT NULL,
 request_key TEXT NOT NULL,
 request_hash TEXT NOT NULL,
 result TEXT NOT NULL,
 created_at DATETIME NOT NULL,
 PRIMARY KEY(credential_id, request_key)
);
-- The full source metadata behind each evidence-packet candidate, kept out of the agent-facing packet.
CREATE TABLE IF NOT EXISTS series_evidence_sources (
 series_id INTEGER NOT NULL,
 source TEXT NOT NULL,
 entry_id TEXT NOT NULL,
 metadata TEXT NOT NULL,
 PRIMARY KEY(series_id, source, entry_id),
 FOREIGN KEY(series_id) REFERENCES series(id) ON DELETE CASCADE
);
-- The source metadata a conclusion was confirmed with. Supplementation reads every identified source from here.
CREATE TABLE IF NOT EXISTS series_identification_sources (
 series_id INTEGER NOT NULL,
 source TEXT NOT NULL,
 entry_id TEXT NOT NULL,
 metadata TEXT NOT NULL,
 PRIMARY KEY(series_id, source),
 FOREIGN KEY(series_id) REFERENCES series(id) ON DELETE CASCADE
);
