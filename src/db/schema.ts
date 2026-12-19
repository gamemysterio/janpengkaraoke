/**
 * Reference SQLite schema embedded in source.
 *
 * JanpengKaraoke is local-first: the browser persists this exact shape in
 * localStorage (see localDb.ts) so the host console works without a database
 * server. When you outgrow single-device storage, run this DDL on a real
 * SQLite / Turso / D1 database and swap the repository in localDb.ts.
 */
export const GROUP_COUNT = 10;

export const SQLITE_SCHEMA = `
-- 1. Host profile (one row per host device)
CREATE TABLE IF NOT EXISTS host_profile (
    id TEXT PRIMARY KEY,
    public_id TEXT NOT NULL UNIQUE,
    host_name TEXT NOT NULL,
    relay_channel_id TEXT NOT NULL,
    settings_json TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 2. Groups 1..10 with one QR token each
CREATE TABLE IF NOT EXISTS host_groups (
    group_number INTEGER PRIMARY KEY CHECK(group_number BETWEEN 1 AND 10),
    qr_token TEXT NOT NULL,
    current_client_id TEXT,
    current_client_name TEXT,
    is_active INTEGER NOT NULL DEFAULT 0,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    last_connected_at DATETIME,
    last_played_at DATETIME
);
CREATE INDEX IF NOT EXISTS idx_host_groups_active ON host_groups(is_active);

-- 3. Music request queue
CREATE TABLE IF NOT EXISTS music_queue (
    id TEXT PRIMARY KEY,
    group_number INTEGER NOT NULL,
    client_id TEXT NOT NULL,
    client_name TEXT NOT NULL DEFAULT 'Guest',
    youtube_video_id TEXT NOT NULL,
    song_title TEXT NOT NULL,
    artist_name TEXT NOT NULL DEFAULT '',
    thumbnail_url TEXT NOT NULL DEFAULT '',
    duration_seconds INTEGER NOT NULL DEFAULT 0,
    license TEXT NOT NULL DEFAULT 'youtube',
    embeddable INTEGER NOT NULL DEFAULT 1,
    status TEXT CHECK(status IN ('pending', 'approved', 'playing', 'completed', 'rejected')) NOT NULL DEFAULT 'approved',
    queue_order INTEGER NOT NULL DEFAULT 0,
    promoted_at DATETIME,
    started_at DATETIME,
    finished_at DATETIME,
    requested_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(group_number) REFERENCES host_groups(group_number)
);
CREATE INDEX IF NOT EXISTS idx_music_queue_status ON music_queue(status);
CREATE INDEX IF NOT EXISTS idx_music_queue_group ON music_queue(group_number);

-- 4. System audit logs
CREATE TABLE IF NOT EXISTS system_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    log_type TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
`.trim();
