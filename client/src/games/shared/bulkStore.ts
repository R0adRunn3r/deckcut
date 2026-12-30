/**
 * Fetches, checks and stores the catalogues that are downloaded whole. Downloads are parsed as text, never executed.
 *
 * A new copy is written in parts beside the one in use, under its own id. The game's row (db.catalogues), which names the
 * copy in use, is written last, so a half-written or refused copy is never seen. Parts of a replaced copy are deleted a
 * day later, because another tab may still be reading them.
 */
import Dexie from "dexie";
import { db } from "@/db";
import { isQuotaExceededError } from "@/helpers/storageQuota";
import type { RelayRule } from "../../../../shared/relay/types";
import type { BulkRules, GameId } from "../types";
import { addressesFor } from "./reach";

const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;

export const RECORDS_PER_PART = 1_000;
/** Limits per game and for all games together, measured as JSON */
export const MAX_COPY_BYTES = 12 * 1024 * 1024;
export const MAX_ALL_BYTES = 40 * 1024 * 1024;
/** Time before retrying after a failure (exceptions in isDue) */
const PAUSE_WITHOUT_COPY = 10 * MINUTE;
const PAUSE_WITH_COPY = DAY;
/** A copy with less than this share of the current records is refused... */
const SMALLEST_SHARE = 0.95;
/** ...until the source has been that small for this long */
const BELIEVED_AFTER = 14 * DAY;
/** A download that receives nothing for this long is aborted */
const SILENCE = 2 * MINUTE;

/**
 * Why there is no new copy. "broken": not the expected file. "wrong-form": a record the module cannot use. "shrunk": far
 * fewer records than the copy in use. "storage": it could not be stored on this device.
 */
export type BulkTrouble = "network" | "busy" | "server" | "broken" | "wrong-form" | "too-few" | "too-large" | "shrunk" | "storage";

export interface StoredCopy {
    /** The key of its parts; begins with the time it was written (writtenAt) */
    id: string;
    /** BulkRules.shape its records were made with */
    shape: number;
    version: string;
    parts: number;
    records: number;
    /** Entries left out on purpose; absent when BulkRules.read does not count them */
    leftOut?: number;
    /** As JSON */
    bytes: number;
    fetchedAt: number;
}

/** A row of db.catalogues. */
export interface StoredCatalogue {
    game: GameId;
    /** The copy in use */
    copy?: StoredCopy;
    /** When the source last answered whether there is a newer version */
    lookedAt?: number;
    usedAt?: number;
    /** The last try, when it failed; `since` is when it first failed for this reason */
    refused?: { reason: BulkTrouble; records?: number; since: number; last: number };
    /** Since when the source has given far fewer records than the copy in use. Kept across tries that failed for another reason. */
    shrunk?: { since: number; records: number };
}

/** A row of db.catalogueParts. */
export interface StoredCataloguePart {
    game: GameId;
    /** StoredCopy.id */
    copy: string;
    part: number;
    records: readonly unknown[];
}

class Refused extends Error {
    readonly reason: BulkTrouble;
    readonly records?: number;

    constructor(reason: BulkTrouble, records?: number, cause?: unknown) {
        super(`Catalogue refused: ${reason}`, { cause });
        this.name = "Refused";
        this.reason = reason;
        this.records = records;
    }
}

// Scheduling

/** Infinity when `time` is missing or in the future (the clock was set back). */
const ago = (time: number | undefined, now: number) => (time === undefined || time > now ? Infinity : now - time);

/** The stored copy, if it has the current shape and is not the damaged one. */
export function usableCopy(rules: Pick<BulkRules<never>, "shape">, row: StoredCatalogue | undefined, damaged?: string): StoredCopy | undefined {
    return row?.copy && row.copy.shape === rules.shape && row.copy.id !== damaged ? row.copy : undefined;
}

export interface Asking {
    /** Asked for by the user: with no copy, skips the pause after a failure */
    force?: boolean;
    /** The id of a copy with missing parts */
    damaged?: string;
}

/** Whether it is time to look for a first or newer copy. */
export function isDue(rules: Pick<BulkRules<never>, "shape" | "version">, row: StoredCatalogue | undefined, now: number, { force, damaged }: Asking = {}): boolean {
    const copy = usableCopy(rules, row, damaged);
    const pause = copy ? PAUSE_WITH_COPY : PAUSE_WITHOUT_COPY;
    // With no copy, a network failure has no pause: only a new try tells whether the connection is back
    const isAtOnce = !copy && (force || row?.refused?.reason === "network");
    if (row?.refused && !isAtOnce && ago(row.refused.last, now) < pause) return false;
    if (!copy) return true;
    if ("fixed" in rules.version) return copy.version !== rules.version.fixed;
    if ("days" in rules.version) return ago(copy.fetchedAt, now) >= rules.version.days * DAY;
    return ago(row?.lookedAt, now) >= DAY;
}

// Fetching

export interface Fetching {
    relayRules: readonly RelayRule[];
    /** Up to and including "?url="; null when there is no relay */
    relayUrl: string | null;
    signal?: AbortSignal;
}

/** `onBytes` gets the bytes received so far, after decompression, as `limit` does. */
async function readAnswer(address: string, limit: number, signal: AbortSignal | undefined, onBytes?: (bytes: number) => void): Promise<string> {
    const stop = new AbortController();
    const stopped = () => stop.abort(signal?.reason);
    signal?.addEventListener("abort", stopped);
    let timer = setTimeout(() => stop.abort(), SILENCE);
    try {
        // "no-store": a broken answer must not come back from the browser's cache
        const answer = await fetch(address, { signal: stop.signal, cache: "no-store", credentials: "omit" });
        if (!answer.ok) throw new Refused(answer.status === 429 ? "busy" : "server");
        // A page instead of the file: a network's sign-in page, a site's error page
        if (/^text\/html/i.test(answer.headers.get("Content-Type") ?? "")) throw new Refused("broken");
        const reader = answer.body?.getReader();
        if (!reader) return await answer.text();
        const decoder = new TextDecoder();
        const pieces: string[] = [];
        let bytes = 0;
        for (; ;) {
            const { done, value } = await reader.read();
            if (done) break;
            clearTimeout(timer);
            timer = setTimeout(() => stop.abort(), SILENCE);
            bytes += value.byteLength;
            if (bytes > limit) {
                void reader.cancel().catch(() => { });
                throw new Refused("too-large");
            }
            pieces.push(decoder.decode(value, { stream: true }));
            onBytes?.(bytes);
        }
        pieces.push(decoder.decode());
        return pieces.join("");
    } catch (error) {
        signal?.throwIfAborted();
        throw error instanceof Refused ? error : new Refused("network", undefined, error);
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", stopped);
    }
}

/** Fetches through the relay or directly, as the relay rules for the host say. */
export async function fetchCatalogueText(address: string, limit: number, { relayRules, relayUrl, signal }: Fetching, onBytes?: (bytes: number) => void): Promise<string> {
    let trouble = new Refused("network");
    for (const from of addressesFor(address, relayRules, relayUrl)) {
        try {
            return await readAnswer(from, limit, signal, onBytes);
        } catch (error) {
            if (!(error instanceof Refused)) throw error;
            trouble = error;
        }
    }
    throw trouble;
}

/** Parallel requests for the further pages of a paged source; kept low to go easy on the source */
const MORE_AT_ONCE = 3;

async function fetchFiles<R>(rules: BulkRules<R>, version: string, fetching: Fetching, onProgress?: (percent: number) => void): Promise<string[]> {
    // `bytes` is approximate; several times that size is not the expected file
    const limit = Math.max(rules.bytes * 4, 1024 * 1024);
    let told = -1;
    const texts: string[] = [];
    /** Bytes received so far, by file */
    const received: number[] = [];
    const others = (place: number) => received.reduce((sum, bytes, i) => sum + (i === place ? 0 : bytes), 0);
    const fetchOne = async (address: string, place: number) => {
        texts[place] = await fetchCatalogueText(address, limit - others(place), fetching, (bytes) => {
            received[place] = bytes;
            const percent = Math.min(99, Math.floor(((others(place) + bytes) / rules.bytes) * 100));
            if (percent > told) onProgress?.(told = percent);
        });
    };
    const first = rules.addresses(version);
    for (const [place, address] of first.entries()) await fetchOne(address, place);
    if (rules.more && first.length > 0) {
        const more = readingWith(() => rules.more!(texts[0]));
        let next = 0;
        let failed = false;
        const one = async () => {
            while (!failed && next < more.length) {
                const at = next++;
                try {
                    await fetchOne(more[at], first.length + at);
                } catch (error) {
                    failed = true;
                    throw error;
                }
            }
        };
        await Promise.all(Array.from({ length: Math.min(MORE_AT_ONCE, more.length) }, one));
    }
    return texts;
}

// Checking

/** Runs a module's parser; whatever it throws means the file is broken. */
function readingWith<T>(read: () => T): T {
    try {
        return read();
    } catch (error) {
        throw error instanceof Refused ? error : new Refused("broken", undefined, error);
    }
}

interface CheckedParts {
    parts: (readonly unknown[])[];
    records: number;
    leftOut?: number;
    bytes: number;
}

/** The records in parts, after every check that does not involve the copy in use. */
export function checkedParts<R>(rules: BulkRules<R>, texts: readonly string[]): CheckedParts {
    let leftOut: number | undefined;
    const records = readingWith(() => rules.read(texts, (count) => { leftOut = (leftOut ?? 0) + count; }));
    if (!Array.isArray(records)) throw new Refused("broken");
    if (!records.every((record) => rules.isRecord(record))) throw new Refused("wrong-form", records.length);
    if (records.length < rules.minRecords) throw new Refused("too-few", records.length);
    const parts: (readonly unknown[])[] = [];
    let bytes = 0;
    for (let from = 0; from < records.length; from += RECORDS_PER_PART) {
        const part = records.slice(from, from + RECORDS_PER_PART);
        bytes += JSON.stringify(part).length;
        parts.push(part);
    }
    if (bytes > Math.min(rules.maxBytes, MAX_COPY_BYTES)) throw new Refused("too-large", records.length);
    return { parts, records: records.length, ...(leftOut !== undefined ? { leftOut } : {}), bytes };
}

/** Whether a much smaller copy is accepted: the source has been that small for BELIEVED_AFTER. */
function isBelieved(shrunk: StoredCatalogue["shrunk"], records: number, now: number): boolean {
    return !!shrunk && records >= shrunk.records * SMALLEST_SHARE && shrunk.since <= now && now - shrunk.since >= BELIEVED_AFTER;
}

// Storing

const partsOf = (game: GameId, copy: string) => db.catalogueParts.where("[game+copy+part]").between([game, copy, Dexie.minKey], [game, copy, Dexie.maxKey]);
const partsOfGame = (game: GameId) => db.catalogueParts.where("[game+copy+part]").between([game], [game, Dexie.maxKey]);

const newCopyId = (now: number) => `${now}-${Math.random().toString(36).slice(2, 10)}`;
const writtenAt = (copy: string) => parseInt(copy, 10);

/** Writes a copy and makes it the one in use. */
async function install(game: GameId, copy: StoredCopy, parts: CheckedParts["parts"]): Promise<void> {
    // Retried because the user can clear the card data while the parts are being written
    for (let tries = 0; tries < 3; tries++) {
        for (const [part, records] of parts.entries()) await db.catalogueParts.put({ game, copy: copy.id, part, records });
        const inUse = await db.transaction("rw", db.catalogues, db.catalogueParts, async () => {
            if (await partsOf(game, copy.id).count() !== parts.length) return false;
            await db.catalogues.put({ game, copy, lookedAt: copy.fetchedAt, usedAt: copy.fetchedAt });
            return true;
        });
        if (inUse) return;
    }
    throw new Refused("storage", copy.records);
}

/** Reads and writes the row in one transaction: it may have changed since the caller read it. */
async function changeRow(game: GameId, change: (row: StoredCatalogue) => StoredCatalogue): Promise<void> {
    await db.transaction("rw", db.catalogues, async () => {
        await db.catalogues.put(change(await db.catalogues.get(game) ?? { game }));
    });
}

/** Deletes the parts of unused copies, a day after they were replaced or left half written. */
async function clearOldParts(game: GameId, now: number): Promise<void> {
    await db.transaction("rw", db.catalogues, db.catalogueParts, async () => {
        const inUse = (await db.catalogues.get(game))?.copy;
        const keys = await partsOfGame(game).primaryKeys();
        const old = keys.filter(([, copy]) => copy !== inUse?.id && now - writtenAt(copy) >= DAY && (!inUse || now - inUse.fetchedAt >= DAY));
        if (old.length > 0) await db.catalogueParts.bulkDelete(old);
    });
}

/** Deletes the least recently used catalogues, never this one, until all fit in MAX_ALL_BYTES. */
async function makeRoom(game: GameId): Promise<void> {
    await db.transaction("rw", db.catalogues, db.catalogueParts, async () => {
        const rows = (await db.catalogues.toArray()).filter((row) => row.copy);
        let all = rows.reduce((sum, row) => sum + row.copy!.bytes, 0);
        for (const row of rows.filter((one) => one.game !== game).sort((a, b) => (a.usedAt ?? 0) - (b.usedAt ?? 0))) {
            if (all <= MAX_ALL_BYTES) return;
            all -= row.copy!.bytes;
            await partsOfGame(row.game).delete();
            await db.catalogues.delete(row.game);
        }
    });
}

// Refreshing

export interface Refreshing extends Fetching, Asking {
    onProgress?: (percent: number) => void;
    now?: () => number;
}

/** Runs in one tab at a time, where the browser has Web Locks: the others then find the stored copy. */
async function alone<T>(game: GameId, signal: AbortSignal | undefined, work: () => Promise<T>): Promise<T> {
    const locks = (globalThis.navigator as Partial<Navigator> | undefined)?.locks;
    return locks ? await locks.request(`deckcut-catalogue-${game}`, { signal }, work) as T : work();
}

/**
 * Looks for a first or newer copy, if it is due. Resolves with the reason when the try failed, else with undefined. The
 * copy in use is replaced only once the new one has passed every check and is written.
 */
export function refreshCatalogue<R>(rules: BulkRules<R>, options: Refreshing): Promise<BulkTrouble | undefined> {
    const { game } = rules;
    const { signal, onProgress, now = Date.now } = options;
    return alone(game, signal, async () => {
        try {
            const row = await db.catalogues.get(game);
            // Another tab may have fetched it while this one waited
            if (!isDue(rules, row, now(), options)) return row?.refused?.reason;
            const copy = usableCopy(rules, row, options.damaged);

            const version = await versionOf(rules, options, now());
            if (copy && "ask" in rules.version && version === copy.version) {
                await changeRow(game, ({ refused: _refused, shrunk: _shrunk, ...rest }) => ({ ...rest, lookedAt: now() }));
                await clearOldParts(game, now()).catch(notTidied);
                return undefined;
            }

            const texts = await fetchFiles(rules, version, options, onProgress);
            signal?.throwIfAborted();
            const { parts, records, ...counted } = checkedParts(rules, texts);
            if (copy && records < copy.records * SMALLEST_SHARE && !isBelieved(row?.shrunk, records, now())) throw new Refused("shrunk", records);

            const fetchedAt = now();
            const id = newCopyId(fetchedAt);
            try {
                await install(game, { id, shape: rules.shape, version, parts: parts.length, records, ...counted, fetchedAt }, parts);
            } catch (error) {
                await partsOf(game, id).delete().catch(() => { });
                throw error;
            }
            // The copy is already in use: a failed clean-up must not count as a failed refresh
            await makeRoom(game).catch(notTidied);
            await clearOldParts(game, now()).catch(notTidied);
            return undefined;
        } catch (error) {
            signal?.throwIfAborted();
            const { reason, records } = error instanceof Refused ? error : new Refused(isDatabaseError(error) ? "storage" : "broken");
            if (!(error instanceof Refused)) console.error("[Catalogue] Could not be renewed:", error);
            await noteRefusal(game, reason, records, now()).catch(() => { });
            return reason;
        }
    });
}

const notTidied = (error: unknown) => console.error("[Catalogue] Old parts could not be cleared:", error);
const isDatabaseError = (error: unknown) => isQuotaExceededError(error) || error instanceof Dexie.DexieError;

async function versionOf<R>(rules: BulkRules<R>, fetching: Fetching, now: number): Promise<string> {
    if ("fixed" in rules.version) return rules.version.fixed;
    if ("days" in rules.version) return new Date(now).toISOString();
    let version: unknown;
    try {
        version = await rules.version.ask((address) => fetchCatalogueText(address, 1024 * 1024, fetching));
    } catch (error) {
        fetching.signal?.throwIfAborted();
        throw error instanceof Refused ? error : new Refused("broken", undefined, error);
    }
    if (typeof version !== "string" || !version || version.length > 200) throw new Refused("broken");
    return version;
}

function noteRefusal(game: GameId, reason: BulkTrouble, records: number | undefined, now: number): Promise<void> {
    return changeRow(game, (row) => {
        const since = row.refused?.reason === reason ? row.refused.since : now;
        const { shrunk } = row;
        const isAsBefore = shrunk && records !== undefined && records >= shrunk.records * SMALLEST_SHARE && shrunk.since <= now;
        return {
            ...row,
            refused: { reason, ...(records !== undefined ? { records } : {}), since, last: now },
            ...(reason === "shrunk" && records !== undefined && !isAsBefore ? { shrunk: { since: now, records } } : {}),
        };
    });
}

// Reading

export type ReadCopy =
    | { copy: StoredCopy; records: readonly unknown[] }
    /** The id of a copy with missing parts */
    | { damaged: string }
    | null;

/**
 * The copy in use, with its records; null when there is none. Parts are read one at a time to keep the page responsive.
 * A missing part usually means that the copy was replaced meanwhile, so reading starts again.
 */
export async function readStoredCopy(rules: Pick<BulkRules<never>, "game" | "shape">): Promise<ReadCopy> {
    let damaged = "";
    for (let tries = 0; tries < 3; tries++) {
        const copy = usableCopy(rules, await db.catalogues.get(rules.game));
        if (!copy) return null;
        const records: unknown[] = [];
        for (let part = 0; part < copy.parts; part++) {
            const stored = await db.catalogueParts.get([rules.game, copy.id, part]);
            if (!Array.isArray(stored?.records)) break;
            for (const record of stored.records) records.push(record);
        }
        if (records.length === copy.records) return { copy, records };
        damaged = copy.id;
    }
    return { damaged };
}

/** Records the use, for makeRoom. */
export async function touchCatalogue(game: GameId, now: number): Promise<void> {
    await db.catalogues.update(game, { usedAt: now });
}

export async function forgetCatalogue(game: GameId): Promise<void> {
    await db.transaction("rw", db.catalogues, db.catalogueParts, async () => {
        await partsOfGame(game).delete();
        await db.catalogues.delete(game);
    });
}
