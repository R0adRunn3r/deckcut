import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { CatalogueError, createPacedClient, forgetPacedClientMemory, isAbortError } from "./pacedClient";

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

const SPACING = 60;
const client = createPacedClient({ name: "Catalogue", minSpacingMs: SPACING, keyPrefixes: ["GET https://catalogue.example/", "POST https://catalogue.example/", "names "], maxKept: 5 });

/** Answer every request with `answer`, and note when each was made. */
function answerWith(answer: (url: string, init?: RequestInit) => Response | Promise<Response>): { url: string; at: number; init?: RequestInit }[] {
    const requests: { url: string; at: number; init?: RequestInit }[] = [];
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        requests.push({ url: String(input), at: Date.now(), init });
        return answer(String(input), init);
    });
    return requests;
}

describe("a paced catalogue client", () => {
    beforeEach(async () => {
        vi.mocked(fetch).mockReset();
        client.resetForTests();
        await db.scryfallCache.clear();
    });

    it("asks for JSON and gives the parsed answer", async () => {
        const requests = answerWith(() => json({ name: "A card" }));
        const answer = await client.get<{ name: string }>("https://catalogue.example/cards/1");
        expect(answer.name).toBe("A card");
        expect(new Headers(requests[0].init?.headers).get("accept")).toBe("application/json");
        expect(requests[0].init?.method).toBe("GET");
    });

    it("posts a JSON body", async () => {
        const requests = answerWith(() => json({ data: {} }));
        await client.post("https://catalogue.example/query", { query: "{ cards }" });
        expect(requests[0].init?.method).toBe("POST");
        expect(new Headers(requests[0].init?.headers).get("content-type")).toBe("application/json");
        expect(requests[0].init?.body).toBe(JSON.stringify({ query: "{ cards }" }));
    });

    it("keeps its requests apart by its spacing", async () => {
        const requests = answerWith(() => json({}));
        await Promise.all([1, 2, 3, 4].map((n) => client.get(`https://catalogue.example/cards/${n}`)));
        expect(requests).toHaveLength(4);
        for (let i = 1; i < requests.length; i++) {
            expect(requests[i].at - requests[i - 1].at).toBeGreaterThanOrEqual(SPACING - 15);
        }
    });

    it("keeps an answer, so the same request is sent once; a POST is told apart by its body", async () => {
        const requests = answerWith(() => json({ ok: true }));
        await client.get("https://catalogue.example/cards/1");
        await client.get("https://catalogue.example/cards/1");
        await client.post("https://catalogue.example/query", { a: 1 });
        await client.post("https://catalogue.example/query", { a: 1 });
        await client.post("https://catalogue.example/query", { a: 2 });
        expect(requests).toHaveLength(3);
    });

    it("keeps answers across a restart of the app: they are in the database, under the method and the full address", async () => {
        const requests = answerWith(() => json({ ok: true }));
        await client.get("https://catalogue.example/cards/1");
        forgetPacedClientMemory();
        await client.get("https://catalogue.example/cards/1");
        expect(requests).toHaveLength(1);
        expect((await db.scryfallCache.toArray()).map((entry) => entry.key)).toEqual(["GET https://catalogue.example/cards/1"]);
    });

    it("does not keep anything when the lifetime is 0", async () => {
        const requests = answerWith(() => json({}));
        await client.get("https://catalogue.example/sets", { ttlMs: 0 });
        await client.get("https://catalogue.example/sets", { ttlMs: 0 });
        expect(requests).toHaveLength(2);
        expect(await db.scryfallCache.count()).toBe(0);
    });

    it("shares one fetch between identical requests in flight", async () => {
        const requests = answerWith(() => json({ name: "A card" }));
        const [a, b] = await Promise.all([
            client.get<{ name: string }>("https://catalogue.example/cards/1"),
            client.get<{ name: string }>("https://catalogue.example/cards/1"),
        ]);
        expect(a.name).toBe("A card");
        expect(b.name).toBe("A card");
        expect(requests).toHaveLength(1);
    });

    it("tries a failed connection and a 5xx twice more before giving up, and says what kind of trouble it was", async () => {
        let requests = answerWith(() => { throw new TypeError("Failed to fetch"); });
        const network = await client.get("https://catalogue.example/cards/1").catch((error: unknown) => error);
        expect(network).toBeInstanceOf(CatalogueError);
        expect((network as CatalogueError).kind).toBe("network");
        expect((network as CatalogueError).isOutage).toBe(true);
        expect(requests).toHaveLength(3);

        requests = answerWith(() => json({}, 503));
        const server = await client.get("https://catalogue.example/cards/2").catch((error: unknown) => error);
        expect((server as CatalogueError).kind).toBe("server");
        expect((server as CatalogueError).status).toBe(503);
        expect(requests).toHaveLength(3);
    }, 20000);

    it("recovers when a retry succeeds", async () => {
        let calls = 0;
        answerWith(() => (++calls === 1 ? json({}, 502) : json({ name: "A card" })));
        expect(await client.get<{ name: string }>("https://catalogue.example/cards/1")).toEqual({ name: "A card" });
        expect(calls).toBe(2);
    }, 20000);

    it("waits as long as a 429 asks, for every request, then goes on", async () => {
        let calls = 0;
        const requests = answerWith(() => (++calls === 1 ? json({}, 429, { "Retry-After": "1" }) : json({ ok: true })));
        const started = Date.now();
        await Promise.all([client.get("https://catalogue.example/cards/1"), client.get("https://catalogue.example/cards/2")]);
        expect(requests).toHaveLength(3);
        expect(requests[1].at - started).toBeGreaterThanOrEqual(950);
        expect(requests[2].at - started).toBeGreaterThanOrEqual(950);
    }, 20000);

    it("404 is 'not found', not an outage, and is not tried again; a given value stands for it and is kept", async () => {
        const requests = answerWith(() => json({}, 404));
        const error = await client.get("https://catalogue.example/cards/none").catch((e: unknown) => e);
        expect((error as CatalogueError).kind).toBe("not-found");
        expect((error as CatalogueError).isOutage).toBe(false);
        expect(requests).toHaveLength(1);

        expect(await client.get<unknown[]>("https://catalogue.example/cards?name=none", { notFoundValue: [] })).toEqual([]);
        expect(await client.get<unknown[]>("https://catalogue.example/cards?name=none", { notFoundValue: [] })).toEqual([]);
        expect(requests).toHaveLength(2);
    });

    it("any other 4xx is a bad request", async () => {
        answerWith(() => json({}, 400));
        const error = await client.get("https://catalogue.example/cards?bad").catch((e: unknown) => e);
        expect((error as CatalogueError).kind).toBe("bad-request");
    });

    it("an answer that fails the caller's check is an error and is not kept", async () => {
        const requests = answerWith(() => json({ errors: [{ message: "no such field" }] }));
        const check = (answer: { errors?: unknown[] }) => {
            if (answer.errors) throw new CatalogueError("server", "the query failed");
        };
        await expect(client.post("https://catalogue.example/query", { q: 1 }, { check })).rejects.toThrow("the query failed");
        await expect(client.post("https://catalogue.example/query", { q: 1 }, { check })).rejects.toThrow("the query failed");
        expect(requests).toHaveLength(2);
        expect(await db.scryfallCache.count()).toBe(0);
    });

    it("an answer that is not JSON is the catalogue's trouble, not a crash", async () => {
        answerWith(() => new Response("<html>busy</html>", { status: 200 }));
        const error = await client.get("https://catalogue.example/cards/1").catch((e: unknown) => e);
        expect((error as CatalogueError).kind).toBe("server");
    });

    it("stops when it is told to, before and during a request, without touching the others asking for the same", async () => {
        const requests = answerWith(() => new Promise<Response>((resolve) => setTimeout(() => resolve(json({ ok: true })), 80)));
        const before = new AbortController();
        before.abort();
        await expect(client.get("https://catalogue.example/cards/1", { signal: before.signal })).rejects.toSatisfy(isAbortError);
        expect(requests).toHaveLength(0);

        const during = new AbortController();
        const aborted = client.get("https://catalogue.example/cards/2", { signal: during.signal });
        const other = client.get<{ ok: boolean }>("https://catalogue.example/cards/2");
        during.abort();
        await expect(aborted).rejects.toSatisfy(isAbortError);
        expect(await other).toEqual({ ok: true });
        expect(requests).toHaveLength(1);
    });

    describe("past an answer's lifetime", () => {
        it("asks again, and keeps the new answer", async () => {
            let version = 1;
            const requests = answerWith(() => json({ version: version++ }));
            expect(await client.get("https://catalogue.example/sets", { ttlMs: 30 })).toEqual({ version: 1 });
            await new Promise((resolve) => setTimeout(resolve, 60));
            expect(await client.get("https://catalogue.example/sets", { ttlMs: 30 })).toEqual({ version: 2 });
            expect(requests).toHaveLength(2);
        });

        it("still gives the old answer when the catalogue cannot be reached", async () => {
            answerWith(() => json({ version: 1 }));
            await client.get("https://catalogue.example/sets", { ttlMs: 30 });
            await new Promise((resolve) => setTimeout(resolve, 60));
            forgetPacedClientMemory();

            const requests = answerWith(() => { throw new TypeError("Failed to fetch"); });
            expect(await client.get("https://catalogue.example/sets", { ttlMs: 30 })).toEqual({ version: 1 });
            expect(requests.length).toBeGreaterThan(0);
            // The old answer is still what is kept, for the next time
            expect(await db.scryfallCache.count()).toBe(1);
        }, 20000);

        it("does not give an old answer for a request that was simply refused", async () => {
            answerWith(() => json({ version: 1 }));
            await client.get("https://catalogue.example/cards/1", { ttlMs: 30 });
            await new Promise((resolve) => setTimeout(resolve, 60));
            answerWith(() => json({}, 404));
            await expect(client.get("https://catalogue.example/cards/1", { ttlMs: 30 })).rejects.toMatchObject({ kind: "not-found" });
        });

        it("stays in the database long after, where the first catalogue's own clean-up leaves it", async () => {
            answerWith(() => json({ version: 1 }));
            const before = Date.now();
            await client.get("https://catalogue.example/sets", { ttlMs: 1000 });
            const [entry] = await db.scryfallCache.toArray();
            expect(entry.freshUntil).toBeGreaterThanOrEqual(before + 1000);
            expect(entry.freshUntil).toBeLessThan(before + 5000);
            // Removed about a month after it stops being current
            expect(entry.expiresAt - (entry.freshUntil ?? 0)).toBe(30 * 24 * 60 * 60 * 1000);
        });
    });

    describe("answers kept under a key of the caller's", () => {
        it("are found again, current or not, also after memory is forgotten", async () => {
            expect(await client.peek("names en gengar")).toBeUndefined();
            await client.keep("names en gengar", [{ id: "base3-5" }], 40);
            expect(await client.peek("names en gengar")).toEqual({ data: [{ id: "base3-5" }], fresh: true });
            await new Promise((resolve) => setTimeout(resolve, 70));
            forgetPacedClientMemory();
            expect(await client.peek("names en gengar")).toEqual({ data: [{ id: "base3-5" }], fresh: false });
        });
    });

    describe("a request given a patience", () => {
        it("gives up by then when the catalogue never answers, after one request", async () => {
            const requests = answerWith((_url, init) => new Promise<Response>((_, reject) => {
                init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
            }));
            const started = Date.now();
            const failure = await client.get("https://catalogue.example/cards/slow", { patienceMs: 150 }).catch((error: CatalogueError) => error) as CatalogueError;
            expect(failure).toBeInstanceOf(CatalogueError);
            expect(failure.kind).toBe("network");
            expect(requests).toHaveLength(1);
            expect(Date.now() - started).toBeLessThan(600);
        });

        it("does not wait a pause the catalogue asks for that is longer than its patience", async () => {
            const requests = answerWith(() => json({}, 429, { "Retry-After": "30" }));
            const started = Date.now();
            const failure = await client.get("https://catalogue.example/cards/busy", { patienceMs: 300 }).catch((error: CatalogueError) => error) as CatalogueError;
            expect(failure.kind).toBe("rate-limited");
            expect(requests).toHaveLength(1);
            expect(Date.now() - started).toBeLessThan(250);

            // The next request with a patience does not wait in the paused queue either, and asks nothing
            const next = await client.get("https://catalogue.example/cards/other", { patienceMs: 300 }).catch((error: CatalogueError) => error) as CatalogueError;
            expect(next.kind).toBe("rate-limited");
            expect(requests).toHaveLength(1);
            expect(Date.now() - started).toBeLessThan(400);
        });

        it("stops retrying a catalogue that keeps failing when the next wait would pass it", async () => {
            const requests = answerWith(() => json({}, 500));
            const failure = await client.get("https://catalogue.example/cards/broken", { patienceMs: 300 }).catch((error: CatalogueError) => error) as CatalogueError;
            expect(failure.kind).toBe("server");
            // Without a patience there are three tries (waits of 0.5 s and 1 s between them)
            expect(requests).toHaveLength(1);
        });

        it("changes nothing for a catalogue that answers", async () => {
            answerWith(() => json({ ok: true }));
            expect(await client.get("https://catalogue.example/cards/fine", { patienceMs: 300 })).toEqual({ ok: true });
        });
    });

    describe("asked for kept answers only", () => {
        it("gives the stored answer, also past its lifetime, and asks nothing", async () => {
            const requests = answerWith(() => json({ n: 1 }));
            await client.get("https://catalogue.example/cards/1", { ttlMs: 30 });
            await new Promise((resolve) => setTimeout(resolve, 60));
            expect(await client.get("https://catalogue.example/cards/1", { ttlMs: 30, onlyKept: true })).toEqual({ n: 1 });
            expect(requests).toHaveLength(1);
        });

        it("fails without asking when nothing is stored", async () => {
            const requests = answerWith(() => json({ n: 1 }));
            const failure = await client.get("https://catalogue.example/cards/never", { onlyKept: true }).catch((error: CatalogueError) => error) as CatalogueError;
            expect(failure).toBeInstanceOf(CatalogueError);
            expect(failure.isOutage).toBe(true);
            expect(requests).toHaveLength(0);
        });
    });

    describe("old answers", () => {
        const entry = (key: string, cachedAt: number, expiresAt: number, own = true) =>
            ({ key, data: { key }, cachedAt, expiresAt, ...(own ? { freshUntil: expiresAt - 1000 } : {}) });

        it("past their keeping time are removed at the first use of the store in a session, whoever stored them", async () => {
            const now = Date.now();
            await db.scryfallCache.bulkPut([
                entry("GET https://catalogue.example/cards/expired", now - 5000, now - 1000),
                entry("GET https://elsewhere.example/cards/expired", now - 5000, now - 1000, false),
                entry("GET https://catalogue.example/cards/kept", now - 5000, now + 60_000),
                entry("GET https://elsewhere.example/cards/kept", now - 5000, now + 60_000, false),
            ]);
            answerWith(() => json({ n: 1 }));
            await client.get("https://catalogue.example/cards/new");
            await client.whenPruned();
            expect((await db.scryfallCache.toCollection().primaryKeys()).sort()).toEqual([
                "GET https://catalogue.example/cards/kept",
                "GET https://catalogue.example/cards/new",
                "GET https://elsewhere.example/cards/kept",
            ]);
        });

        it("of this client beyond its number are removed oldest first; another catalogue's are not counted or touched", async () => {
            const now = Date.now();
            await db.scryfallCache.bulkPut([
                ...Array.from({ length: 8 }, (_, i) => entry(`names ${i}`, now - 10_000 + i, now + 60_000)),
                ...Array.from({ length: 8 }, (_, i) => entry(`GET https://elsewhere.example/cards/${i}`, now - 20_000 + i, now + 60_000, false)),
            ]);
            // The first use of the store: a read
            expect(await client.peek("names 7")).toBeDefined();
            await client.whenPruned();
            const keys = await db.scryfallCache.toCollection().primaryKeys();
            expect(keys.filter((key) => key.startsWith("names ")).sort()).toEqual(["names 3", "names 4", "names 5", "names 6", "names 7"]);
            expect(keys.filter((key) => key.includes("elsewhere"))).toHaveLength(8);
            // What was removed is not answered from memory either
            expect(await client.peek("names 0")).toBeUndefined();
        });

        it("are looked for once in a session, not at every request", async () => {
            answerWith(() => json({ n: 1 }));
            await client.get("https://catalogue.example/cards/1");
            await client.whenPruned();
            const now = Date.now();
            await db.scryfallCache.put(entry("GET https://catalogue.example/cards/expired-later", now - 5000, now - 1000));
            await client.get("https://catalogue.example/cards/2");
            await client.whenPruned();
            expect(await db.scryfallCache.get("GET https://catalogue.example/cards/expired-later")).toBeDefined();
        });

        it("clearing the stored answers also clears what the clients remember", async () => {
            const requests = answerWith(() => json({ n: 1 }));
            await client.get("https://catalogue.example/cards/1");
            const { clearScryfallCache } = await import("@/data/scryfall/http");
            await clearScryfallCache();
            await client.get("https://catalogue.example/cards/1");
            expect(requests).toHaveLength(2);
        });
    });

    it("clients of two catalogues pace themselves apart and do not mix their answers", async () => {
        const other = createPacedClient({ name: "Other", minSpacingMs: SPACING, keyPrefixes: ["GET https://other.example/"] });
        const requests = answerWith((url) => json({ from: new URL(url).hostname }));
        const started = Date.now();
        const [a, b] = await Promise.all([
            client.get("https://catalogue.example/cards/1"),
            other.get("https://other.example/cards/1"),
        ]);
        expect(a).toEqual({ from: "catalogue.example" });
        expect(b).toEqual({ from: "other.example" });
        // Neither waited for the other's slot
        expect(Math.max(...requests.map((request) => request.at)) - started).toBeLessThan(SPACING);
    });
});
