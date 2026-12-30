import { describe, beforeEach, afterEach, it, expect, vi } from 'vitest';
import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import os from 'os';

// initDatabase() reads DECKCUT_DB_PATH when the module loads, so each test
// sets it and imports a fresh copy of the module.
const TEST_DB_PATH = path.join(os.tmpdir(), `test-deckcut-db-${process.pid}.db`);

function removeTestDb() {
    for (const suffix of ['', '-wal', '-shm']) {
        const file = TEST_DB_PATH + suffix;
        if (fs.existsSync(file)) fs.unlinkSync(file);
    }
}

async function loadDbModule() {
    vi.resetModules();
    process.env.DECKCUT_DB_PATH = TEST_DB_PATH;
    return import('./db');
}

function tableNames(db: Database.Database): string[] {
    const rows = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
    return rows.map((r) => r.name).sort();
}

describe('Database Layer', () => {
    beforeEach(() => {
        removeTestDb();
        vi.spyOn(console, 'log').mockImplementation(() => { });
    });

    afterEach(() => {
        vi.restoreAllMocks();
        delete process.env.DECKCUT_DB_PATH;
        removeTestDb();
    });

    it('creates only the tables the server still uses', async () => {
        const { initDatabase, closeDatabase } = await loadDbModule();
        const db = initDatabase();

        expect(tableNames(db)).toEqual(['metadata', 'mpc_search_cache', 'scryfall_cache', 'shares']);
        const version = db.prepare("SELECT value FROM metadata WHERE key = 'schema_version'").get() as { value: string };
        expect(version.value).toBe('6');

        closeDatabase();
    });

    it('drops the old Scryfall card tables when upgrading from version 5', async () => {
        // Build a database the way the previous server version left it
        const old = new Database(TEST_DB_PATH);
        old.exec(`
            CREATE TABLE metadata (key TEXT PRIMARY KEY, value TEXT);
            CREATE TABLE cards (id TEXT PRIMARY KEY, name TEXT NOT NULL, all_parts TEXT);
            CREATE TABLE card_types (card_id TEXT NOT NULL, type TEXT NOT NULL, is_token INTEGER DEFAULT 0, PRIMARY KEY (card_id, type));
            CREATE TABLE token_names (name TEXT PRIMARY KEY);
            CREATE TABLE shares (id TEXT PRIMARY KEY, data BLOB NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
            INSERT INTO metadata (key, value) VALUES ('schema_version', '5');
            INSERT INTO metadata (key, value) VALUES ('last_import', '2026-01-01T00:00:00.000Z');
            INSERT INTO cards (id, name) VALUES ('abc', 'Sol Ring');
            INSERT INTO shares (id, data, created_at, expires_at) VALUES ('keepme01', x'00', 1, 2);
        `);
        old.close();

        const { initDatabase, closeDatabase } = await loadDbModule();
        const db = initDatabase();

        const tables = tableNames(db);
        expect(tables).not.toContain('cards');
        expect(tables).not.toContain('card_types');
        expect(tables).not.toContain('token_names');
        expect(tables).toContain('scryfall_cache');

        const version = db.prepare("SELECT value FROM metadata WHERE key = 'schema_version'").get() as { value: string };
        expect(version.value).toBe('6');
        expect(db.prepare("SELECT value FROM metadata WHERE key = 'last_import'").get()).toBeUndefined();

        // Unrelated data survives the upgrade
        const share = db.prepare("SELECT id FROM shares").get() as { id: string };
        expect(share.id).toBe('keepme01');

        closeDatabase();
    });

    it('returns the same connection on repeated init and throws before init', async () => {
        const { initDatabase, getDatabase, closeDatabase } = await loadDbModule();
        expect(() => getDatabase()).toThrow(/not initialized/);

        const first = initDatabase();
        expect(initDatabase()).toBe(first);
        expect(getDatabase()).toBe(first);

        closeDatabase();
        expect(() => getDatabase()).toThrow(/not initialized/);
    });

    it('enables WAL journaling', async () => {
        const { initDatabase, closeDatabase } = await loadDbModule();
        const db = initDatabase();
        expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
        closeDatabase();
    });
});
