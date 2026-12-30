/**
 * HTTP layer for Scryfall: queued, retrying, cached.
 * - One request per 100 ms, within Scryfall's limit of 10 per second.
 * - HTTP 429 pauses the whole queue (Retry-After when given, else 1 s, 2 s, 4 s).
 * - Network errors and 5xx are retried twice.
 * - Responses are cached in IndexedDB (24 h by default); identical requests in flight share one fetch.
 */
import { db } from "@/db";
import { forgetPacedClientMemory } from "@/games/shared/pacedClient";

export const SCRYFALL_API = "https://api.scryfall.com";

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;
export const DEFAULT_TTL_MS = DAY_MS;

const MIN_SPACING_MS = 100;
const REQUEST_TIMEOUT_MS = 20_000;
const MAX_RATE_LIMIT_RETRIES = 3;
const MAX_TRANSIENT_RETRIES = 2;
const MEMORY_CACHE_LIMIT = 200;

export type ScryfallErrorKind = "not-found" | "bad-request" | "rate-limited" | "server" | "network";

export class ScryfallError extends Error {
    readonly kind: ScryfallErrorKind;
    readonly status?: number;

    constructor(kind: ScryfallErrorKind, message: string, status?: number) {
        super(message);
        this.name = "ScryfallError";
        this.kind = kind;
        this.status = status;
    }

    /** True when Scryfall could not be used at all, as opposed to a "no such card" answer. */
    get isOutage(): boolean {
        return this.kind === "network" || this.kind === "server" || this.kind === "rate-limited";
    }
}

export function isAbortError(error: unknown): boolean {
    return error instanceof Error && error.name === "AbortError";
}

function abortError(): Error {
    return new DOMException("The operation was aborted.", "AbortError");
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(abortError());
            return;
        }
        const timer = setTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
        }, ms);
        const onAbort = () => {
            clearTimeout(timer);
            reject(abortError());
        };
        signal?.addEventListener("abort", onAbort, { once: true });
    });
}

let nextSlotAt = 0;

async function waitForSlot(signal?: AbortSignal): Promise<void> {
    const now = Date.now();
    const slot = Math.max(now, nextSlotAt);
    nextSlotAt = slot + MIN_SPACING_MS;
    if (slot > now) await sleep(slot - now, signal);
}

function pauseQueue(ms: number): void {
    nextSlotAt = Math.max(nextSlotAt, Date.now() + ms);
}

const memoryCache = new Map<string, { data: unknown; expiresAt: number }>();
let prunedThisSession = false;

function rememberInMemory(key: string, data: unknown, expiresAt: number): void {
    memoryCache.delete(key);
    memoryCache.set(key, { data, expiresAt });
    if (memoryCache.size > MEMORY_CACHE_LIMIT) {
        const oldest = memoryCache.keys().next().value;
        if (oldest !== undefined) memoryCache.delete(oldest);
    }
}

async function readCache(key: string): Promise<{ hit: true; data: unknown } | { hit: false }> {
    const now = Date.now();
    const mem = memoryCache.get(key);
    if (mem) {
        if (mem.expiresAt > now) return { hit: true, data: mem.data };
        memoryCache.delete(key);
    }
    try {
        const entry = await db.scryfallCache.get(key);
        if (entry && entry.expiresAt > now) {
            rememberInMemory(key, entry.data, entry.expiresAt);
            return { hit: true, data: entry.data };
        }
    } catch {
        // IndexedDB unavailable: treat as a miss
    }
    return { hit: false };
}

async function writeCache(key: string, data: unknown, ttlMs: number): Promise<void> {
    const now = Date.now();
    const expiresAt = now + ttlMs;
    rememberInMemory(key, data, expiresAt);
    try {
        await db.scryfallCache.put({ key, data, cachedAt: now, expiresAt });
        if (!prunedThisSession) {
            prunedThisSession = true;
            void db.scryfallCache.where("expiresAt").below(now).delete().catch(() => { });
        }
    } catch {
        // Caching is best effort
    }
}

export async function clearScryfallCache(): Promise<void> {
    memoryCache.clear();
    // The table also holds other catalogues' answers, so their in-memory copies are cleared too
    forgetPacedClientMemory();
    try {
        await db.scryfallCache.clear();
    } catch {
        // ignore
    }
}

async function readErrorDetails(res: Response): Promise<string | undefined> {
    try {
        const body = (await res.json()) as { details?: unknown };
        return typeof body.details === "string" ? body.details : undefined;
    } catch {
        return undefined;
    }
}

function retryAfterMs(res: Response, attempt: number): number {
    const header = Number(res.headers.get("Retry-After"));
    if (Number.isFinite(header) && header > 0) return Math.min(header * 1000, 60_000);
    return 1000 * 2 ** attempt;
}

async function fetchOnce(url: string, init: RequestInit, signal: AbortSignal): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const onAbort = () => controller.abort();
    signal.addEventListener("abort", onAbort, { once: true });
    try {
        return await fetch(url, { ...init, signal: controller.signal });
    } catch (error) {
        if (signal.aborted) throw abortError();
        // Timeout or network failure (offline, DNS, CORS)
        throw new ScryfallError("network", error instanceof Error ? error.message : String(error));
    } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
    }
}

async function fetchJson<T>(url: string, init: RequestInit, signal: AbortSignal): Promise<T> {
    let rateLimitRetries = 0;
    let transientRetries = 0;

    for (; ;) {
        await waitForSlot(signal);

        let res: Response;
        try {
            res = await fetchOnce(url, init, signal);
        } catch (error) {
            if (error instanceof ScryfallError && transientRetries < MAX_TRANSIENT_RETRIES) {
                await sleep(500 * 2 ** transientRetries, signal);
                transientRetries++;
                continue;
            }
            throw error;
        }

        if (res.ok) {
            return (await res.json()) as T;
        }

        if (res.status === 429) {
            const wait = retryAfterMs(res, rateLimitRetries);
            pauseQueue(wait);
            if (rateLimitRetries < MAX_RATE_LIMIT_RETRIES) {
                rateLimitRetries++;
                continue;
            }
            throw new ScryfallError("rate-limited", "Scryfall rate limit reached", 429);
        }

        if (res.status >= 500) {
            if (transientRetries < MAX_TRANSIENT_RETRIES) {
                await sleep(500 * 2 ** transientRetries, signal);
                transientRetries++;
                continue;
            }
            throw new ScryfallError("server", `Scryfall error ${res.status}`, res.status);
        }

        const details = await readErrorDetails(res);
        if (res.status === 404) {
            throw new ScryfallError("not-found", details ?? "Not found", 404);
        }
        throw new ScryfallError("bad-request", details ?? `Scryfall error ${res.status}`, res.status);
    }
}

// Refcounted, so one caller's abort does not cancel the request for the others

interface InFlight {
    promise: Promise<unknown>;
    controller: AbortController;
    waiters: number;
}

const inFlight = new Map<string, InFlight>();

function joinInFlight<T>(key: string, start: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) return Promise.reject(abortError());

    let entry = inFlight.get(key);
    if (!entry) {
        const controller = new AbortController();
        const promise = start(controller.signal).finally(() => {
            if (inFlight.get(key) === entry) inFlight.delete(key);
        });
        entry = { promise, controller, waiters: 0 };
        inFlight.set(key, entry);
        // Avoids unhandled rejections when every caller has aborted
        promise.catch(() => { });
    }
    const current = entry;
    current.waiters++;

    return new Promise<T>((resolve, reject) => {
        let settled = false;
        const leave = () => {
            current.waiters--;
            if (current.waiters <= 0) {
                current.controller.abort();
                if (inFlight.get(key) === current) inFlight.delete(key);
            }
        };
        const onAbort = () => {
            if (settled) return;
            settled = true;
            leave();
            reject(abortError());
        };
        signal?.addEventListener("abort", onAbort, { once: true });
        (current.promise as Promise<T>).then(
            (value) => {
                if (settled) return;
                settled = true;
                signal?.removeEventListener("abort", onAbort);
                current.waiters--;
                resolve(value);
            },
            (error: unknown) => {
                if (settled) return;
                settled = true;
                signal?.removeEventListener("abort", onAbort);
                current.waiters--;
                reject(error);
            }
        );
    });
}

export interface ScryfallRequestOptions<T = unknown> {
    signal?: AbortSignal;
    /** Cache lifetime; 0 disables caching. Default 24 h. */
    ttlMs?: number;
    /** Returned (and cached) instead of throwing when Scryfall answers 404. */
    notFoundValue?: T;
}

function buildUrl(pathOrUrl: string, params?: Record<string, string | undefined>): string {
    const url = new URL(pathOrUrl.startsWith("http") ? pathOrUrl : `${SCRYFALL_API}${pathOrUrl}`);
    if (params) {
        for (const [k, v] of Object.entries(params)) {
            if (v !== undefined && v !== "") url.searchParams.set(k, v);
        }
    }
    return url.toString();
}

async function request<T>(
    method: "GET" | "POST",
    url: string,
    body: unknown,
    options: ScryfallRequestOptions<T>
): Promise<T> {
    const { signal, ttlMs = DEFAULT_TTL_MS, notFoundValue } = options;
    if (signal?.aborted) throw abortError();

    const bodyText = body === undefined ? undefined : JSON.stringify(body);
    const key = `${method} ${url}${bodyText ? ` ${bodyText}` : ""}`;

    if (ttlMs > 0) {
        const cached = await readCache(key);
        if (cached.hit) return cached.data as T;
    }

    const headers: Record<string, string> = { Accept: "application/json" };
    if (bodyText) headers["Content-Type"] = "application/json";

    return joinInFlight<T>(key, async (sharedSignal) => {
        try {
            const data = await fetchJson<T>(url, { method, headers, body: bodyText }, sharedSignal);
            if (ttlMs > 0) await writeCache(key, data, ttlMs);
            return data;
        } catch (error) {
            if (notFoundValue !== undefined && error instanceof ScryfallError && error.kind === "not-found") {
                if (ttlMs > 0) await writeCache(key, notFoundValue, ttlMs);
                return notFoundValue;
            }
            throw error;
        }
    }, signal);
}

export function scryfallGet<T>(
    pathOrUrl: string,
    params?: Record<string, string | undefined>,
    options: ScryfallRequestOptions<T> = {}
): Promise<T> {
    return request<T>("GET", buildUrl(pathOrUrl, params), undefined, options);
}

export function scryfallPost<T>(path: string, body: unknown, options: ScryfallRequestOptions<T> = {}): Promise<T> {
    return request<T>("POST", buildUrl(path), body, options);
}

export async function resetScryfallHttpForTests(): Promise<void> {
    nextSlotAt = 0;
    inFlight.clear();
    prunedThisSession = false;
    await clearScryfallCache();
}
