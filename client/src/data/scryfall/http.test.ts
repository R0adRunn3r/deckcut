import { describe, it, expect, beforeEach, vi } from "vitest";
import { scryfallGet, scryfallPost, ScryfallError, resetScryfallHttpForTests } from "./http";
import { fakeScryfall, json, notFound } from "./fakeScryfall.testutil";

describe("Scryfall HTTP layer", () => {
    beforeEach(async () => {
        vi.mocked(fetch).mockReset();
        await resetScryfallHttpForTests();
    });

    it("sends Accept: application/json and returns the parsed body", async () => {
        const requests = fakeScryfall(() => json({ object: "card", name: "Sol Ring" }));

        const card = await scryfallGet<{ name: string }>("/cards/named", { exact: "Sol Ring" });

        expect(card.name).toBe("Sol Ring");
        expect(requests[0].url.toString()).toBe("https://api.scryfall.com/cards/named?exact=Sol+Ring");
        expect(requests[0].headers.accept).toBe("application/json");
        expect(requests[0].headers["user-agent"]).toBeUndefined();
    });

    it("posts JSON bodies", async () => {
        const requests = fakeScryfall(() => json({ object: "list", data: [] }));

        await scryfallPost("/cards/collection", { identifiers: [{ name: "Sol Ring" }] });

        expect(requests[0].method).toBe("POST");
        expect(requests[0].headers["content-type"]).toBe("application/json");
        expect(requests[0].body).toEqual({ identifiers: [{ name: "Sol Ring" }] });
    });

    it("caches responses, so the same request is sent once", async () => {
        const requests = fakeScryfall(() => json({ data: ["Sol Ring"] }));

        await scryfallGet("/cards/autocomplete", { q: "sol" });
        await scryfallGet("/cards/autocomplete", { q: "sol" });

        expect(requests).toHaveLength(1);
    });

    it("does not cache when ttl is 0", async () => {
        const requests = fakeScryfall(() => json({ data: [] }));

        await scryfallGet("/sets", undefined, { ttlMs: 0 });
        await scryfallGet("/sets", undefined, { ttlMs: 0 });

        expect(requests).toHaveLength(2);
    });

    it("shares one fetch between identical requests in flight", async () => {
        const requests = fakeScryfall(() => json({ name: "Sol Ring" }));

        const [a, b] = await Promise.all([
            scryfallGet<{ name: string }>("/cards/c19/221"),
            scryfallGet<{ name: string }>("/cards/c19/221"),
        ]);

        expect(a.name).toBe("Sol Ring");
        expect(b.name).toBe("Sol Ring");
        expect(requests).toHaveLength(1);
    });

    it("keeps at least about 100 ms between requests", async () => {
        const times: number[] = [];
        fakeScryfall(() => {
            times.push(Date.now());
            return json({ ok: true });
        });

        await Promise.all([1, 2, 3].map((n) => scryfallGet(`/cards/x/${n}`)));

        expect(times).toHaveLength(3);
        expect(times[1] - times[0]).toBeGreaterThanOrEqual(90);
        expect(times[2] - times[1]).toBeGreaterThanOrEqual(90);
    });

    it("turns 404 into a not-found error, or into the given value", async () => {
        fakeScryfall(() => notFound("No card"));

        await expect(scryfallGet("/cards/xxx/1")).rejects.toMatchObject({ kind: "not-found", status: 404, message: "No card" });
        await expect(
            scryfallGet("/cards/search", { q: "nothing" }, { notFoundValue: { data: [] } })
        ).resolves.toEqual({ data: [] });
    });

    it("reports a rejected query as bad-request without retrying", async () => {
        const requests = fakeScryfall(() => json({ object: "error", details: "Bad query" }, 400));

        const error = await scryfallGet("/cards/search", { q: "((" }).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(ScryfallError);
        expect((error as ScryfallError).kind).toBe("bad-request");
        expect((error as ScryfallError).isOutage).toBe(false);
        expect(requests).toHaveLength(1);
    });

    it("waits and retries after HTTP 429", async () => {
        let calls = 0;
        const requests = fakeScryfall(() => {
            calls++;
            return calls === 1 ? json({}, 429, { "Retry-After": "1" }) : json({ name: "Sol Ring" });
        });
        const started = Date.now();

        const card = await scryfallGet<{ name: string }>("/cards/named", { exact: "Sol Ring" });

        expect(card.name).toBe("Sol Ring");
        expect(requests).toHaveLength(2);
        expect(Date.now() - started).toBeGreaterThanOrEqual(900);
    });

    it("retries server errors, then gives up with a server error", async () => {
        const requests = fakeScryfall(() => json({}, 503));

        const error = await scryfallGet("/cards/named", { exact: "x" }).catch((e: unknown) => e);

        expect((error as ScryfallError).kind).toBe("server");
        expect((error as ScryfallError).isOutage).toBe(true);
        expect(requests).toHaveLength(3);
    });

    it("reports network failures as a network outage", async () => {
        vi.mocked(fetch).mockRejectedValue(new TypeError("Failed to fetch"));

        const error = await scryfallGet("/cards/named", { exact: "x" }).catch((e: unknown) => e);

        expect((error as ScryfallError).kind).toBe("network");
        expect(fetch).toHaveBeenCalledTimes(3);
    });

    it("rejects with AbortError when the caller aborts", async () => {
        fakeScryfall(() => json({ ok: true }));
        const controller = new AbortController();
        controller.abort();

        await expect(scryfallGet("/cards/x/1", undefined, { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
        expect(fetch).not.toHaveBeenCalled();
    });

    it("lets other callers finish when one of them aborts", async () => {
        let release: (r: Response) => void = () => { };
        fakeScryfall(() => new Promise<Response>((resolve) => { release = resolve; }));
        const controller = new AbortController();

        const aborted = scryfallGet("/cards/x/2", undefined, { signal: controller.signal });
        const kept = scryfallGet<{ name: string }>("/cards/x/2");
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
        controller.abort();
        release(json({ name: "Kept" }));

        await expect(aborted).rejects.toMatchObject({ name: "AbortError" });
        await expect(kept).resolves.toEqual({ name: "Kept" });
    });
});
