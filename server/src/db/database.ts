/**
 * Database setup using better-sqlite3
 */

import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { createUserDirectory } from '../utils/fileSystem';

export const DB_DIR = process.env.DB_DIR || path.join(__dirname, '../../data');
const DB_PATH = path.join(DB_DIR, 'devilbox.db');

// Ensure data directory exists
if (!fs.existsSync(DB_DIR)) {
  fs.mkdirSync(DB_DIR, { recursive: true });
}

const db = new Database(DB_PATH);

// Enable foreign keys
db.pragma('foreign_keys = ON');

/**
 * song_analysis gained the Auto DJ extended analysis (packed blob + the version
 * that wrote it). Rows from before have both NULL = a partial hit for the client
 * (base analysis only). Idempotent; exported so a test can migrate an old table.
 */
export function migrateSongAnalysisExtended(database: Database.Database = db): boolean {
  const cols = database.prepare("PRAGMA table_info(song_analysis)").all() as { name: string }[];
  if (cols.length === 0) return false;
  let changed = false;
  if (!cols.some(c => c.name === 'extended')) {
    database.exec('ALTER TABLE song_analysis ADD COLUMN extended BLOB');
    changed = true;
  }
  if (!cols.some(c => c.name === 'extended_version')) {
    database.exec('ALTER TABLE song_analysis ADD COLUMN extended_version INTEGER');
    changed = true;
  }
  if (changed) console.log('[DB] Migration: added extended analysis columns to song_analysis');
  return changed;
}

/**
 * HippoPlayer vote tables (GET /api/hip/vote). A device token (hashed) is the identity;
 * module_key is the same 12 hex uade key as module_genres. Separate from module_ratings.
 */
export function createHipVoteTables(database: Database.Database = db): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS hip_tokens (
      token_hash TEXT PRIMARY KEY,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS hip_votes (
      token_hash TEXT NOT NULL,
      module_key TEXT NOT NULL,
      rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (token_hash, module_key),
      FOREIGN KEY (token_hash) REFERENCES hip_tokens(token_hash)
    );
    CREATE INDEX IF NOT EXISTS idx_hip_votes_module ON hip_votes(module_key);

    CREATE TABLE IF NOT EXISTS hip_module_names (
      module_key TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      player TEXT,
      first_seen INTEGER NOT NULL
    );
  `);
}

/**
 * Loudness submissions for the Selecta player (GET/PUT /api/loudness/:hash). hash = MD5 of the
 * song file bytes; one row per (user, hash). method is r128 (EBU R128 integrated LUFS) or rms.
 */
export function createLoudnessTables(database: Database.Database = db): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS song_loudness (
      user_id TEXT NOT NULL,
      hash TEXT NOT NULL,
      lufs REAL NOT NULL,
      peak_db REAL NOT NULL,
      method TEXT NOT NULL CHECK(method IN ('r128', 'rms')),
      duration_ms INTEGER,
      analyser TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, hash),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_song_loudness_hash ON song_loudness(hash);
  `);
}

/**
 * Share links (POST/GET /api/share). One row per uploaded song container; the bytes live in
 * DATA_ROOT/share/<id>.bin and never change. expires_at slides forward on every open.
 */
export function createShareTables(database: Database.Database = db): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS share_links (
      id TEXT PRIMARY KEY,
      sha256 TEXT NOT NULL,
      size INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      parent_id TEXT,
      owner_key_sha256 TEXT NOT NULL,
      name TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_share_links_expires ON share_links(expires_at);
    -- Edited copies sent back to a share's author; the blob is a share container in share/r-<id>.bin.
    CREATE TABLE IF NOT EXISTS share_replies (
      id TEXT PRIMARY KEY,
      share_id TEXT NOT NULL,
      size INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_share_replies_share ON share_replies(share_id);
  `);
  // CREATE TABLE IF NOT EXISTS leaves an older share_links without these columns; add them so POST /api/share works.
  const cols = (database.prepare('PRAGMA table_info(share_links)').all() as { name: string }[]).map(c => c.name);
  if (!cols.includes('parent_id')) database.exec('ALTER TABLE share_links ADD COLUMN parent_id TEXT');
  if (!cols.includes('owner_key_sha256')) database.exec("ALTER TABLE share_links ADD COLUMN owner_key_sha256 TEXT NOT NULL DEFAULT ''");
  if (!cols.includes('name')) database.exec('ALTER TABLE share_links ADD COLUMN name TEXT');
  // An older share_links had `sha256 ... UNIQUE`: sharing the same bytes twice (each upload is a new id) hit the
  // constraint and answered 500. SQLite cannot drop a constraint, so copy the rows into a table without it.
  const uniqueSha = (database.prepare("SELECT name FROM pragma_index_list('share_links') WHERE \"unique\" = 1 AND origin = 'u'").all() as { name: string }[])
    .some(({ name }) => (database.prepare('SELECT name FROM pragma_index_info(?)').all(name) as { name: string }[]).map(c => c.name).join() === 'sha256');
  if (uniqueSha) {
    database.transaction(() => {
      database.exec(`
        CREATE TABLE share_links_new (
          id TEXT PRIMARY KEY,
          sha256 TEXT NOT NULL,
          size INTEGER NOT NULL,
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL,
          parent_id TEXT,
          owner_key_sha256 TEXT NOT NULL,
          name TEXT
        );
        INSERT INTO share_links_new (id, sha256, size, created_at, expires_at, parent_id, owner_key_sha256, name)
          SELECT id, sha256, size, created_at, expires_at, parent_id, owner_key_sha256, name FROM share_links;
        DROP TABLE share_links;
        ALTER TABLE share_links_new RENAME TO share_links;
        CREATE INDEX IF NOT EXISTS idx_share_links_expires ON share_links(expires_at);
      `);
    })();
  }
}

/**
 * Lyrics for the Selecta player (GET/POST /api/lyrics/:md5). md5 = MD5 of the song file bytes;
 * one LRC text per md5, last writer wins. user_id records who wrote the current text.
 */
export function createLyricsTables(database: Database.Database = db): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS song_lyrics (
      md5 TEXT PRIMARY KEY CHECK(length(md5) = 32),
      lrc TEXT NOT NULL,
      user_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);
}

// Create tables
/**
 * Module genre tables (GET /api/genre/:key). Exported so a test can build them in memory.
 */
export function createGenreTables(database: Database.Database = db): void {
  database.exec(`
    -- Module genres, filled on first lookup from ModArchive tags (shared by DEViLBOX and HippoPlayer).
    -- key = uade songdb key: hex(XXH32(first 256 KB)) + hex(size & 0xFFFF), 12 hex chars.
    -- source: modarchive (genre set) | untagged | miss | ambiguous | unsupported (genre NULL).
    CREATE TABLE IF NOT EXISTS module_genres (
      key TEXT PRIMARY KEY,
      modarchive_id INTEGER,
      md5 TEXT,
      genre TEXT,
      source TEXT NOT NULL,
      checked_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_module_genres_genre ON module_genres(genre);

    -- ModArchive API requests per month (YYYY-MM), so the budget survives restarts
    CREATE TABLE IF NOT EXISTS modarchive_usage (
      month TEXT PRIMARY KEY,
      requests INTEGER NOT NULL
    );
  `);
}

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      last_login INTEGER
    );

    CREATE TABLE IF NOT EXISTS files (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      filename TEXT NOT NULL,
      data TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS file_revisions (
      id TEXT PRIMARY KEY,
      file_id TEXT NOT NULL,
      revision_number INTEGER NOT NULL,
      data TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (file_id) REFERENCES files(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_files_user_id ON files(user_id);
    CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
    CREATE INDEX IF NOT EXISTS idx_revisions_file_id ON file_revisions(file_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_revisions_file_revision ON file_revisions(file_id, revision_number);

    -- Modland file index (ftp.modland.com catalog)
    CREATE TABLE IF NOT EXISTS modland_files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      format TEXT NOT NULL,
      author TEXT NOT NULL,
      filename TEXT NOT NULL,
      full_path TEXT NOT NULL UNIQUE,
      extension TEXT NOT NULL
    );

    CREATE VIRTUAL TABLE IF NOT EXISTS modland_fts USING fts5(
      author, filename, format,
      content=modland_files, content_rowid=id,
      tokenize='unicode61 remove_diacritics 2'
    );

    -- Triggers to keep FTS in sync
    CREATE TRIGGER IF NOT EXISTS modland_ai AFTER INSERT ON modland_files BEGIN
      INSERT INTO modland_fts(rowid, author, filename, format)
        VALUES (new.id, new.author, new.filename, new.format);
    END;
    CREATE TRIGGER IF NOT EXISTS modland_ad AFTER DELETE ON modland_files BEGIN
      INSERT INTO modland_fts(modland_fts, rowid, author, filename, format)
        VALUES ('delete', old.id, old.author, old.filename, old.format);
    END;

    CREATE TABLE IF NOT EXISTS modland_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    -- SongDB tables (audacious-uade-tools metadata database)
    CREATE TABLE IF NOT EXISTS songdb_lengths (
      hash TEXT NOT NULL,
      min_subsong INTEGER NOT NULL,
      subsong_data TEXT NOT NULL,
      PRIMARY KEY (hash, min_subsong)
    );

    CREATE TABLE IF NOT EXISTS songdb_modinfos (
      hash TEXT PRIMARY KEY,
      format TEXT,
      channels INTEGER
    );

    CREATE TABLE IF NOT EXISTS songdb_metadata (
      hash TEXT PRIMARY KEY,
      authors TEXT,
      publishers TEXT,
      album TEXT,
      year TEXT
    );

    CREATE TABLE IF NOT EXISTS songdb_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    -- DJ set recordings (event-based, not waveform)
    CREATE TABLE IF NOT EXISTS dj_sets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      duration_ms INTEGER NOT NULL,
      track_list TEXT NOT NULL,
      events TEXT NOT NULL,
      mic_audio_id TEXT,
      play_count INTEGER DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_dj_sets_user ON dj_sets(user_id);
    CREATE INDEX IF NOT EXISTS idx_dj_sets_created ON dj_sets(created_at DESC);

    -- Binary blobs for non-Modland module files and mic recordings
    CREATE TABLE IF NOT EXISTS dj_blobs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      data BLOB NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_dj_blobs_user ON dj_blobs(user_id);
    CREATE INDEX IF NOT EXISTS idx_dj_blobs_sha256 ON dj_blobs(sha256);

    -- Module ratings (Modland + HVSC star ratings by logged-in users)
    CREATE TABLE IF NOT EXISTS module_ratings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      source TEXT NOT NULL,
      item_key TEXT NOT NULL,
      rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE(user_id, source, item_key),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_ratings_item ON module_ratings(source, item_key);
    CREATE INDEX IF NOT EXISTS idx_ratings_user ON module_ratings(user_id);

    -- Amiga narrator voice unlocks: a user proved they own narrator.device 33.2 (routes/narrator.ts)
    CREATE TABLE IF NOT EXISTS narrator_unlocks (
      user_id TEXT PRIMARY KEY,
      device_sha256 TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    -- Song analysis cache (shared across all users)
    -- Binary-packed arrays for compact storage (~5KB/song vs ~15KB JSON)
    CREATE TABLE IF NOT EXISTS song_analysis (
      hash TEXT PRIMARY KEY,
      bpm REAL,
      bpm_confidence REAL,
      time_signature INTEGER DEFAULT 4,
      musical_key TEXT,
      key_confidence REAL,
      rms_db REAL,
      peak_db REAL,
      genre_primary TEXT,
      genre_subgenre TEXT,
      genre_confidence REAL,
      mood TEXT,
      energy REAL,
      danceability REAL,
      duration REAL,
      beats BLOB,
      downbeats BLOB,
      waveform_peaks BLOB,
      frequency_peaks BLOB,
      analysis_version INTEGER DEFAULT 1,
      created_at INTEGER NOT NULL
    );

    -- Shared playlists (cloud-saved DJ playlists with public/private visibility)
    CREATE TABLE IF NOT EXISTS shared_playlists (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      playlist_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      visibility TEXT NOT NULL DEFAULT 'private',
      track_count INTEGER DEFAULT 0,
      total_duration INTEGER DEFAULT 0,
      data TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_shared_playlists_user ON shared_playlists(user_id);
    CREATE INDEX IF NOT EXISTS idx_shared_playlists_visibility ON shared_playlists(visibility);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_shared_playlists_user_playlist ON shared_playlists(user_id, playlist_id);
  `);

  // Migration: add type column to files table
  const cols = db.prepare("PRAGMA table_info(files)").all() as { name: string }[];
  if (!cols.some(c => c.name === 'type')) {
    db.exec("ALTER TABLE files ADD COLUMN type TEXT NOT NULL DEFAULT 'songs'");
    console.log('[DB] Migration: added type column to files table');
  }

  // Migration: companion flag on the Modland index (filled at index build; the
  // schema version bump in modlandIndexer forces the rebuild that fills it)
  const mlCols = db.prepare("PRAGMA table_info(modland_files)").all() as { name: string }[];
  if (!mlCols.some(c => c.name === 'is_companion')) {
    db.exec('ALTER TABLE modland_files ADD COLUMN is_companion INTEGER NOT NULL DEFAULT 0');
    console.log('[DB] Migration: added is_companion column to modland_files');
  }

  migrateSongAnalysisExtended();
  createGenreTables();
  createHipVoteTables();
  createLoudnessTables();
  createShareTables();
  createLyricsTables();

  console.log('[DB] Database initialized at:', DB_PATH);
}

// Build the schema on load: route modules call db.prepare() at import time, and ES imports
// are hoisted, so a call from index.ts would run after them on a fresh database.
initDatabase();

/**
 * hippoplayer.se owns accounts. Files, DJ sets and shared playlists still key on
 * a local users row, so every login or signup that came back through the forward
 * leaves a shadow row (same id, same username, no usable local password hash).
 * `path` is the request path without the query.
 */
export const SHADOW_PASSWORD_HASH = '!hippoplayer.se';
// Passkey sign-in and passkey signup reply with the same {token, user} shape.
const SHADOW_USER_PATHS = new Set([
  '/api/auth/login', '/api/auth/signup',
  '/api/auth/passkey/login/verify', '/api/auth/passkey/register/verify',
]);
export function upsertShadowUser(path: string, status: number, body: unknown, database: Database.Database = db): void {
  if (!SHADOW_USER_PATHS.has(path)) return;
  const user = (body as { user?: { id?: unknown; username?: unknown; createdAt?: unknown } } | null)?.user;
  if (!user || typeof user.id !== 'string' || typeof user.username !== 'string') return;
  const now = Date.now();
  const createdAt = typeof user.createdAt === 'number' ? user.createdAt : now;
  database.prepare(`
    INSERT INTO users (id, username, password_hash, created_at, last_login) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET username = excluded.username, last_login = excluded.last_login
  `).run(user.id, user.username, SHADOW_PASSWORD_HASH, createdAt, now);
  if (status === 201) {
    try {
      createUserDirectory(user.id);
    } catch (error) {
      console.error('[Auth] Failed to create user directory:', error);
    }
  }
}

export default db;
