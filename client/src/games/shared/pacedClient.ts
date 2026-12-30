/**
 * A queued, retrying, caching JSON client for a card API.
 *
 * - Requests to one catalogue are spaced out.
 * - HTTP 429 pauses the whole queue (Retry-After when given, else 1 s, 2 s, 4 s).
 * - Network errors and 5xx are retried twice with a short backoff.
 * - Answers are cached in IndexedDB; identical requests in flight share one fetch.
 * - An expired answer is still served when the catalogue cannot be reached, so past requests work offline.
 *
 * Every catalogue uses the table `scryfallCache`; keys start with the method and the full address, so they never collide.
 */
import { db } from "@/db";

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

const REQUEST_TIMEOUT_MS = 20_000;
const MAX_RATE_LIMIT_RETRIES = 3;
const MAX_TRANSIENT_RETRIES = 2;
const MEMORY_CACHE_LIMIT = 200;
const DEFAULT_MAX_KEPT = 2000;
/** How long an expired answer is kept for when the catalogue cannot be reached */
const KEEP_STALE_MS = 30 * DAY_MS;

export type CatalogueErrorKind = "not-found" | "bad-request" | "rate-limited" | "server" | "network";

export class CatalogueError extends Error {
    readonly kind: CatalogueErrorKind;
    readonly status?: number;

    constructor(kind: CatalogueErrorKind, message: string, status?: number) {
        super(message);
        this.name = "CatalogueError";
        this.kind = kind;
        this.status = status;
    }

    /** True when the catalogue could not be used at all, unlike a "no such card" answer. */
    get isOutage(): boolean {
        return this.kind === "network" || this.kind === "server" || this.kind === "rate-limited";
    }
}

/** Compared by name: an abort error is not always an instance of this realm's Error. */
export function isAbortError(error: unknown): boolean {
    return !!error && typeof error === "object" && (error as { name?: unknown }).name === "AbortError";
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

export interface PacedRequestOptions<T = unknown> {
    signal?: AbortSignal;
    /** How long the answer counts as current; 0 disables caching. Default 24 h. */
    ttlMs?: number;
    /** Returned (and cached) instead of throwing when the catalogue answers 404. */
    notFoundValue?: T;
    /** Called before a 200 answer is cached; throw to reject one that carries an error report. */
    check?(data: T): void;
    /** Longest total time, including the queue, retries and 429 pauses. Then the request fails with its last failure, or a timeout. */
    patienceMs?: number;
    /** Make no request: return the stored answer, current or not, or throw when there is none */
    onlyKept?: boolean;
}

export interface PacedClientOptions {
    /** The catalogue's name, for error messages */
    name: string;
    minSpacingMs: number;
    /** Key prefixes of this client's stored answers: only these are counted against `maxKept` and removed */
    keyPrefixes: readonly string[];
    /** Most answers stored for this client; the oldest are removed first. Default 2000. */
    maxKept?: number;
}

export interface PacedClient {
    get<T>(url: string, options?: PacedRequestOptions<T>): Promise<T>;
    post<T>(url: string, body: unknown, options?: PacedRequestOptions<T>): Promise<T>;
    /** A stored answer by key, for callers that batch requests and store each result with `keep`. `fresh` is false once expired. */
    peek<T>(key: string): Promise<{ data: T; fresh: boolean } | undefined>;
    /** Stores an answer under the caller's own key */
    keep(key: string, data: unknown, ttlMs: number): Promise<void>;
    /** Clears the in-memory answers only; the stored ones are cleared with the table */
    forgetMemory(): void;
    /** Resolves when this session's removal of old answers is done; it starts with the first use of the store */
    whenPruned(): Promise<void>;
    resetForTests(): void;
}

interface InFlight {
    promise: Promise<unknown>;
    controller: AbortController;
    waiters: number;
}

interface StoredAnswer {
    data: unknown;
    freshUntil: number;
}

const clients: PacedClient[] = [];

/** Must be called when the stored answers are cleared. */
export function forgetPacedClientMemory(): void {
    for (const client of clients) client.forgetMemory();
}

export function createPacedClient(config: PacedClientOptions): PacedClient {
    let nextSlotAt = 0;
    const memory = new Map<string, StoredAnswer>();
    const inFlight = new Map<string, InFlight>();

    let pausedUntil = 0;
    let pruning: Promise<void> | null = null;

    /** Takes the next slot. Throws at once when it comes after the deadline: `last`, or the reason the queue is this long. */
    async function waitForSlot(signal?: AbortSignal, deadline?: number, last?: CatalogueError): Promise<void> {
        const now = Date.now();
        const slot = Math.max(now, nextSlotAt);
        if (deadline !== undefined && slot >= deadline) {
            throw last ?? (pausedUntil > now
                ? new CatalogueError("rate-limited", `${config.name} rate limit reached`, 429)
                : new CatalogueError("network", `${config.name} did not answer in time`));
        }
        nextSlotAt = slot + config.minSpacingMs;
        if (slot > now) await sleep(slot - now, signal);
    }

    function pauseQueue(ms: number): void {
        pausedUntil = Math.max(pausedUntil, Date.now() + ms);
        nextSlotAt = Math.max(nextSlotAt, pausedUntil);
    }

    /** Once per session: removes every answer past `expiresAt`, of any client, then this client's oldest beyond `maxKept`. */
    function pruneOnce(): void {
        if (pruning) return;
        pruning = (async () => {
            await db.scryfallCache.where("expiresAt").below(Date.now()).delete();
            if (config.keyPrefixes.length === 0) return;
            const limit = config.maxKept ?? DEFAULT_MAX_KEPT;
            const mine = () => db.scryfallCache.where("key").startsWithAnyOf([...config.keyPrefixes]);
            const excess = (await mine().count()) - limit;
            if (excess <= 0) return;
            const ages: { key: string; cachedAt: number }[] = [];
            await mine().each((entry) => { ages.push({ key: entry.key, cachedAt: entry.cachedAt }); });
            ages.sort((a, b) => a.cachedAt - b.cachedAt);
            const gone = ages.slice(0, excess).map((entry) => entry.key);
            await db.scryfallCache.bulkDelete(gone);
            for (const key of gone) memory.delete(key);
        })().catch(() => {
            // Best effort
        });
    }

    function remember(key: string, answer: StoredAnswer): void {
        memory.delete(key);
        memory.set(key, answer);
        if (memory.size > MEMORY_CACHE_LIMIT) {
            const oldest = memory.keys().next().value;
            if (oldest !== undefined) memory.delete(oldest);
        }
    }

    /** Returns expired answers too. */
    async function readStored(key: string): Promise<StoredAnswer | undefined> {
        const held = memory.get(key);
        if (held) return held;
        pruneOnce();
        try {
            const entry = await db.scryfallCache.get(key);
            if (!entry) return undefined;
            const answer = { data: entry.data, freshUntil: entry.freshUntil ?? entry.expiresAt };
            remember(key, answer);
            return answer;
        } catch {
            // IndexedDB unavailable: behave as a miss
            return undefined;
        }
    }

    async function store(key: string, data: unknown, ttlMs: number): Promise<void> {
        const now = Date.now();
        const freshUntil = now + ttlMs;
        remember(key, { data, freshUntil });
        try {
            await db.scryfallCache.put({ key, data, cachedAt: now, freshUntil, expiresAt: freshUntil + KEEP_STALE_MS });
        } catch {
            // Caching is best effort
        }
        pruneOnce();
    }

    function retryAfterMs(res: Response, attempt: number): number {
        const header = Number(res.headers.get("Retry-After"));
        if (Number.isFinite(header) && header > 0) return Math.min(header * 1000, 60_000);
        return 1000 * 2 ** attempt;
    }

    async function fetchOnce(url: string, init: RequestInit, signal: AbortSignal, deadline?: number): Promise<Response> {
        const controller = new AbortController();
        const timeout = deadline === undefined ? REQUEST_TIMEOUT_MS : Math.max(1, Math.min(REQUEST_TIMEOUT_MS, deadline - Date.now()));
        const timer = setTimeout(() => controller.abort(), timeout);
        const onAbort = () => controller.abort();
        signal.addEventListener("abort", onAbort, { once: true });
        try {
            return await fetch(url, { ...init, signal: controller.signal });
        } catch (error) {
            if (signal.aborted) throw abortError();
            // Timeout or network failure (offline, DNS, CORS)
            throw new CatalogueError("network", error instanceof Error ? error.message : String(error));
        } finally {
            clearTimeout(timer);
            signal.removeEventListener("abort", onAbort);
        }
    }

    async function fetchJson<T>(url: string, init: RequestInit, signal: AbortSignal, deadline?: number): Promise<T> {
        let rateLimitRetries = 0;
        let transientRetries = 0;
        let last: CatalogueError | undefined;
        const canWait = (ms: number) => deadline === undefined || Date.now() + ms < deadline;

        for (; ;) {
            await waitForSlot(signal, deadline, last);

            let res: Response;
            try {
                res = await fetchOnce(url, init, signal, deadline);
            } catch (error) {
                if (error instanceof CatalogueError) {
                    last = error;
                    const backoff = 500 * 2 ** transientRetries;
                    if (transientRetries < MAX_TRANSIENT_RETRIES && canWait(backoff)) {
                        await sleep(backoff, signal);
                        transientRetries++;
                        continue;
                    }
                }
                throw error;
            }

            if (res.ok) {
                try {
                    return (await res.json()) as T;
                } catch {
                    throw new CatalogueError("server", `${config.name} sent an answer that could not be read`, res.status);
                }
            }

            if (res.status === 429) {
                const wait = retryAfterMs(res, rateLimitRetries);
                pauseQueue(wait);
                last = new CatalogueError("rate-limited", `${config.name} rate limit reached`, 429);
                if (rateLimitRetries < MAX_RATE_LIMIT_RETRIES && canWait(wait)) {
                    rateLimitRetries++;
                    continue;
                }
                throw last;
            }

            if (res.status >= 500) {
                last = new CatalogueError("server", `${config.name} error ${res.status}`, res.status);
                const backoff = 500 * 2 ** transientRetries;
                if (transientRetries < MAX_TRANSIENT_RETRIES && canWait(backoff)) {
                    await sleep(backoff, signal);
                    transientRetries++;
                    continue;
                }
                throw last;
            }

            if (res.status === 404) {
                throw new CatalogueError("not-found", "Not found", 404);
            }
            throw new CatalogueError("bad-request", `${config.name} error ${res.status}`, res.status);
        }
    }

    /** Shares one fetch among identical requests; it is aborted only when every caller has aborted. */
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
            // Avoids an unhandled rejection when every caller has aborted
            promise.catch(() => { });
        }
        const current = entry;
        current.waiters++;

        return new Promise<T>((resolve, reject) => {
            let settled = false;
            const onAbort = () => {
                if (settled) return;
                settled = true;
                current.waiters--;
                if (current.waiters <= 0) {
                    current.controller.abort();
                    if (inFlight.get(key) === current) inFlight.delete(key);
                }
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

    async function request<T>(method: "GET" | "POST", url: string, body: unknown, options: PacedRequestOptions<T>): Promise<T> {
        const { signal, ttlMs = DAY_MS, notFoundValue, check, patienceMs, onlyKept } = options;
        if (signal?.aborted) throw abortError();
        const deadline = patienceMs === undefined ? undefined : Date.now() + patienceMs;

        const bodyText = body === undefined ? undefined : JSON.stringify(body);
        const key = `${method} ${url}${bodyText ? ` ${bodyText}` : ""}`;

        const stored = ttlMs > 0 ? await readStored(key) : undefined;
        if (stored && (onlyKept || stored.freshUntil > Date.now())) return stored.data as T;
        if (onlyKept) throw new CatalogueError("network", `${config.name} was not asked`);

        const headers: Record<string, string> = { Accept: "application/json" };
        if (bodyText) headers["Content-Type"] = "application/json";

        return joinInFlight<T>(key, async (sharedSignal) => {
            try {
                const data = await fetchJson<T>(url, { method, headers, body: bodyText }, sharedSignal, deadline);
                check?.(data);
                if (ttlMs > 0) await store(key, data, ttlMs);
                return data;
            } catch (error) {
                if (error instanceof CatalogueError) {
                    if (notFoundValue !== undefined && error.kind === "not-found") {
                        if (ttlMs > 0) await store(key, notFoundValue, ttlMs);
                        return notFoundValue;
                    }
                    if (error.isOutage && stored) return stored.data as T;
                }
                throw error;
            }
        }, signal);
    }

    const client: PacedClient = {
        get: (url, options = {}) => request("GET", url, undefined, options),
        post: (url, body, options = {}) => request("POST", url, body, options),
        peek: async <T>(key: string) => {
            const stored = await readStored(key);
            return stored ? { data: stored.data as T, fresh: stored.freshUntil > Date.now() } : undefined;
        },
        keep: (key, data, ttlMs) => store(key, data, ttlMs),
        forgetMemory: () => memory.clear(),
        whenPruned: () => pruning ?? Promise.resolve(),
        resetForTests: () => {
            nextSlotAt = 0;
            pausedUntil = 0;
            pruning = null;
            inFlight.clear();
            memory.clear();
        },
    };
    clients.push(client);
    return client;
}
