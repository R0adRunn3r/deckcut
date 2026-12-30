import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// DECKCUT_DB_PATH lets tests use a temporary file
const DB_PATH = process.env.DECKCUT_DB_PATH || path.join(__dirname, '..', '..', 'data', 'deckcut-cards.db');

const CURRENT_DB_VERSION = 6;

interface Migration {
  version: number;
  description: string;
  up: string[];
}

/**
 * Each entry upgrades the schema from version - 1; version 1 is the original schema.
 * To add one, append it here, raise CURRENT_DB_VERSION and update the CREATE statements in
 * initDatabase, because a fresh database runs no migrations. Never change a released migration.
 */
const migrations: Migration[] = [
  {
    version: 2,
    description: 'Add scryfall_cache table for API response caching',
    up: [
      `CREATE TABLE IF NOT EXISTS scryfall_cache (
        endpoint TEXT NOT NULL,
        query_hash TEXT NOT NULL,
        response TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        PRIMARY KEY (endpoint, query_hash)
      );`,
      'CREATE INDEX IF NOT EXISTS idx_scryfall_cache_expires ON scryfall_cache(expires_at);',
    ],
  },
  {
    version: 3,
    description: 'Add all_parts column for token data',
    up: [
      'ALTER TABLE cards ADD COLUMN all_parts TEXT;',
    ],
  },
  {
    version: 4,
    description: 'Add card_types and token_names tables for type indexing',
    up: [
      `CREATE TABLE IF NOT EXISTS card_types (
        card_id TEXT NOT NULL,
        type TEXT NOT NULL COLLATE NOCASE,
        is_token INTEGER DEFAULT 0,
        PRIMARY KEY (card_id, type)
      );`,
      'CREATE INDEX IF NOT EXISTS idx_card_types_type ON card_types(type);',
      'CREATE INDEX IF NOT EXISTS idx_card_types_is_token ON card_types(is_token);',
      `CREATE TABLE IF NOT EXISTS token_names (
        name TEXT PRIMARY KEY COLLATE NOCASE
      );`,
    ],
  },
  {
    version: 5,
    description: 'Add shares table for deck sharing feature',
    up: [
      `CREATE TABLE IF NOT EXISTS shares (
        id TEXT PRIMARY KEY,           -- 8-char alphanumeric ID
        data BLOB NOT NULL,            -- gzipped JSON
        created_at INTEGER NOT NULL,   -- Unix timestamp
        expires_at INTEGER NOT NULL    -- Updated on each access (rolling 30-day TTL)
      );`,
      'CREATE INDEX IF NOT EXISTS idx_shares_expires ON shares(expires_at);',
    ],
  },
  {
    version: 6,
    description: 'Drop the Scryfall card tables: Magic data is now fetched by the browser',
    up: [
      'DROP TABLE IF EXISTS card_types;',
      'DROP TABLE IF EXISTS token_names;',
      'DROP TABLE IF EXISTS cards;',
      "DELETE FROM metadata WHERE key = 'last_import';",
    ],
  },
];

let db: Database.Database | null = null;

function runMigrations(database: Database.Database): void {
  const row = database.prepare('SELECT value FROM metadata WHERE key = ?').get('schema_version') as { value: string } | undefined;
  const currentVersion = row ? parseInt(row.value, 10) : 0;

  if (currentVersion === 0) {
    // Fresh database: initDatabase has already created the current schema
    database.prepare('INSERT OR REPLACE INTO metadata (key, value) VALUES (?, ?)').run('schema_version', CURRENT_DB_VERSION.toString());
    console.log(`[DB] Initialized schema version ${CURRENT_DB_VERSION}`);
    return;
  }

  if (currentVersion === CURRENT_DB_VERSION) {
    console.log(`[DB] Schema is up to date (version ${currentVersion})`);
    return;
  }

  if (currentVersion > CURRENT_DB_VERSION) {
    console.warn(`[DB] Warning: Database schema version ${currentVersion} is newer than code version ${CURRENT_DB_VERSION}. This may cause issues.`);
    return;
  }

  console.log(`[DB] Migrating from version ${currentVersion} to ${CURRENT_DB_VERSION}...`);

  for (const migration of migrations) {
    if (migration.version > currentVersion && migration.version <= CURRENT_DB_VERSION) {
      console.log(`[DB] Applying migration ${migration.version}: ${migration.description}`);
      try {
        database.transaction(() => {
          for (const sql of migration.up) {
            database.exec(sql);
          }
          database.prepare('UPDATE metadata SET value = ? WHERE key = ?').run(migration.version.toString(), 'schema_version');
        })();
        console.log(`[DB] Migration ${migration.version} complete`);
      } catch (error) {
        console.error(`[DB] Migration ${migration.version} failed:`, error);
        throw error;
      }
    }
  }

  console.log(`[DB] All migrations complete. Now at version ${CURRENT_DB_VERSION}`);
}

export function initDatabase(): Database.Database {
  if (db) return db;

  db = new Database(DB_PATH);

  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');  // Safe from corruption with WAL
  db.pragma('temp_store = MEMORY');
  db.pragma('mmap_size = 268435456'); // 256 MB

  db.exec(`
    CREATE TABLE IF NOT EXISTS metadata (
      key TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS mpc_search_cache (
      query TEXT NOT NULL,
      card_type TEXT NOT NULL,
      results_json TEXT NOT NULL,
      cached_at INTEGER NOT NULL,
      PRIMARY KEY (query, card_type)
    );

    -- Response cache of the card routes the server once had; no route reads it, existing databases keep it
    CREATE TABLE IF NOT EXISTS scryfall_cache (
      endpoint TEXT NOT NULL,
      query_hash TEXT NOT NULL,
      response TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      PRIMARY KEY (endpoint, query_hash)
    );

    CREATE TABLE IF NOT EXISTS shares (
      id TEXT PRIMARY KEY,
      data BLOB NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
  `);

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_mpc_cache_time ON mpc_search_cache(cached_at);
    CREATE INDEX IF NOT EXISTS idx_scryfall_cache_expires ON scryfall_cache(expires_at);
    CREATE INDEX IF NOT EXISTS idx_scryfall_cache_endpoint_expires ON scryfall_cache(endpoint, expires_at);
    CREATE INDEX IF NOT EXISTS idx_shares_expires ON shares(expires_at);
  `);

  runMigrations(db);

  console.log('[DB] SQLite database initialized at', DB_PATH);
  return db;
}

/** Throws if initDatabase has not run. */
export function getDatabase(): Database.Database {
  if (!db) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return db;
}

export function closeDatabase(): void {
  if (db) {
    db.close();
    db = null;
    console.log('[DB] Database connection closed.');
  }
}
