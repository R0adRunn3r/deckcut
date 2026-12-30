import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { pokemonModule } from "./index";
import { GROUP_PATIENCE_MS, TCGDEX_GRAPHQL, resetTcgdexForTests } from "./tcgdex";
import type { ListLine, Resolution } from "../types";

/**
 * How many requests a pasted list makes and how long it takes when the
 * catalogue is down, busy, broken or silent. Time is the test's own: every
 * wait of the client is run through at once.
 */

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

const lines = (count: number, from = 0): ListLine[] =>
    Array.from({ length: count }, (_, i) => ({ raw: `Card ${from + i}`, quantity: 1, name: `Card ${from + i}` }));

type Mode = "ok" | "down" | "busy" | "busy-for-a-minute" | "broken" | "silent" | "combined-broken";

/** A catalogue in `mode()`; the requests it saw are returned. */
function catalogue(mode: () => Mode): { url: string; at: number }[] {
    const seen: { url: string; at: number }[] = [];
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        seen.push({ url, at: Date.now() });
        const now = mode();
        const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
        if (now === "down") throw new TypeError("Failed to fetch");
        if (now === "busy") return json({}, 429);
        if (now === "busy-for-a-minute") return json({}, 429, { "Retry-After": "60" });
        if (now === "broken") return json({}, 500);
        if (now === "silent") {
            return new Promise<Response>((_, reject) => {
                init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
            });
        }
        if (url === TCGDEX_GRAPHQL) {
            if (now === "combined-broken") return json({ errors: [{ message: "boom" }], data: null });
            if (body.query.includes("sets")) return json({ data: { sets: [{ id: "set1", name: "Set One", serie: { id: "s" } }] } });
            const data: Record<string, unknown[]> = {};
            for (const [key, filter] of Object.entries(body.variables as Record<string, { name: string }>)) {
                data[key.replace("f", "c")] = [{ id: `set1-${key}`, localId: key, name: filter.name, image: `https://assets.tcgdex.net/en/s/set1/${key}`, set: { id: "set1", name: "Set One" } }];
            }
            return json({ data });
        }
        if (url.includes("/cards?name=")) {
            const name = decodeURIComponent(url.split("name=")[1]);
            return json([{ id: `set1-${name.replace(/\D/g, "")}`, localId: "1", name, image: "https://assets.tcgdex.net/en/s/set1/1" }]);
        }
        if (url.includes("/cards/")) return json({ id: decodeURIComponent(url.split("/cards/")[1]), localId: "1", name: "x", category: "Pokemon" });
        if (url.endsWith("/sets")) return json([{ id: "set1", name: "Set One" }]);
        return json({}, 404);
    });
    return seen;
}

/** Resolve the lines; time runs as fast as the waits come. */
async function resolveAll(list: ListLine[]): Promise<{ results: Resolution[]; seconds: number; statuses: Record<string, number> }> {
    const started = Date.now();
    const results: Resolution[] = [];
    let done = false;
    const work = (async () => {
        for await (const resolution of pokemonModule.catalogue!.resolve(list, { lang: "en", options: {}, preferredSets: [] })) results.push(resolution);
        done = true;
    })();
    for (let turn = 0; !done && turn < 400_000; turn++) await vi.advanceTimersByTimeAsync(50);
    await work;
    const statuses: Record<string, number> = {};
    for (const resolution of results) statuses[resolution.status] = (statuses[resolution.status] ?? 0) + 1;
    return { results, seconds: (Date.now() - started) / 1000, statuses };
}

const combined = (seen: { url: string }[]) => seen.filter((request) => request.url === TCGDEX_GRAPHQL).length;

describe("a long list of the second game while its catalogue cannot be used", () => {
    beforeEach(async () => {
        vi.mocked(fetch).mockReset();
        resetTcgdexForTests();
        await db.scryfallCache.clear();
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    });
    afterEach(() => { vi.useRealTimers(); });

    it("answers normally: one request for every 20 lines and one for the sets", async () => {
        const seen = catalogue(() => "ok");
        const { statuses } = await resolveAll(lines(300));
        expect(statuses).toEqual({ found: 300 });
        expect(seen).toHaveLength(16);
    }, 120_000);

    it("down: six requests in all, every line says so, within seconds", async () => {
        const seen = catalogue(() => "down");
        const { statuses, seconds, results } = await resolveAll(lines(300));
        expect(statuses).toEqual({ unavailable: 300 });
        // The combined query with its two retries, then the plain endpoint for one name with its two: nothing for the other 280 lines
        expect(seen).toHaveLength(6);
        expect(seconds).toBeLessThan(6);
        expect(results[299]).toMatchObject({ status: "unavailable", reason: { message: "Could not reach TCGdex. Check your connection." } });
    }, 120_000);

    it("broken (5xx): six requests in all", async () => {
        const seen = catalogue(() => "broken");
        const { statuses, seconds } = await resolveAll(lines(300));
        expect(statuses).toEqual({ unavailable: 300 });
        expect(seen).toHaveLength(6);
        expect(seconds).toBeLessThan(6);
    }, 120_000);

    it("busy (429): at most eight requests, and no longer than one group's patience", async () => {
        const seen = catalogue(() => "busy");
        const { statuses, seconds, results } = await resolveAll(lines(300));
        expect(statuses).toEqual({ unavailable: 300 });
        expect(seen.length).toBeLessThanOrEqual(8);
        expect(seconds).toBeLessThanOrEqual(GROUP_PATIENCE_MS / 1000 + 1);
        expect(results[0]).toMatchObject({ reason: { message: "TCGdex is busy. Try again in a minute." } });
    }, 120_000);

    it("busy and asking for a minute's pause: one request, no waiting", async () => {
        const seen = catalogue(() => "busy-for-a-minute");
        const { statuses, seconds } = await resolveAll(lines(300));
        expect(statuses).toEqual({ unavailable: 300 });
        expect(seen).toHaveLength(1);
        expect(seconds).toBeLessThan(2);
    }, 120_000);

    it("silent (never answers): one request, given up after one group's patience", async () => {
        const seen = catalogue(() => "silent");
        const { statuses, seconds } = await resolveAll(lines(300));
        expect(statuses).toEqual({ unavailable: 300 });
        expect(seen).toHaveLength(1);
        expect(seconds).toBeLessThanOrEqual(GROUP_PATIENCE_MS / 1000 + 1);
    }, 300_000);

    it("going down in the middle of a list: the lines already answered keep their cards, the rest are not asked for", async () => {
        let asked = 0;
        const seen = catalogue(() => (asked++ < 3 ? "ok" : "down"));
        const { statuses, results } = await resolveAll(lines(300));
        // Two groups of names and the sets were answered
        expect(statuses).toEqual({ found: 40, unavailable: 260 });
        expect(results.slice(0, 40).every((resolution) => resolution.status === "found")).toBe(true);
        expect(seen).toHaveLength(3 + 6);
    }, 120_000);

    it("names asked before are still given during an outage, from what was kept", async () => {
        let mode: Mode = "ok";
        const seen = catalogue(() => mode);
        await resolveAll(lines(20, 100));
        mode = "down";
        seen.length = 0;
        vi.setSystemTime(Date.now() + 3 * 24 * 60 * 60 * 1000); // past the day the answers are current for
        resetTcgdexForTests();
        const { statuses, results } = await resolveAll([...lines(40), ...lines(20, 100)]);
        expect(statuses).toEqual({ unavailable: 40, found: 20 });
        expect(results.slice(40).every((resolution) => resolution.status === "found")).toBe(true);
        expect(seen).toHaveLength(6);
    }, 120_000);

    it("when only the combined query is broken it is tried once, then every line goes to the plain endpoint", async () => {
        const seen = catalogue(() => "combined-broken");
        const { statuses } = await resolveAll(lines(60));
        expect(statuses).toEqual({ found: 60 });
        // Once for the names, once for the sets
        expect(combined(seen)).toBe(2);
        // A name and the chosen card's details for every line, and the plain list of sets
        expect(seen.length - combined(seen)).toBe(60 + 60 + 1);
    }, 120_000);

    it("when the details of the chosen cards stop coming, the cards are still found and no more details are asked for", async () => {
        let details = 0;
        const seen = catalogue(() => "combined-broken");
        const answer = vi.mocked(fetch).getMockImplementation()!;
        vi.mocked(fetch).mockImplementation(async (input, init) => {
            const url = String(input);
            if (/\/cards\/[^?]+$/.test(url) && !url.includes("?name=") && ++details > 5) {
                seen.push({ url, at: Date.now() });
                return json({}, 500);
            }
            return answer(input, init);
        });
        const { statuses } = await resolveAll(lines(60));
        expect(statuses).toEqual({ found: 60 });
        // Five answered, then one that failed three times: none after it
        expect(seen.filter((request) => /\/cards\/[^?]+$/.test(request.url) && !request.url.includes("?name=")).length).toBe(5 + 3);
    }, 120_000);
});
