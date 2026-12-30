import { describe, it, expect, beforeEach, vi } from "vitest";
import { resetScryfallHttpForTests } from "./http";
import { resetTypeCatalogsForTests } from "./query";
import {
    autocomplete,
    fetchCardWithPrints,
    fetchScryfallSets,
    getCardByName,
    getCardBySetAndNumber,
    getPrints,
    searchCards,
} from "./search";
import { clearScryfallSetsCache } from "./setsCache";
import { fakeScryfall, json, list, notFound, q, type RecordedRequest } from "./fakeScryfall.testutil";
import type { ScryfallApiCard } from "./types";

const img = (path: string) => `https://cards.scryfall.io/png/${path}.png`;
const solRing: ScryfallApiCard = { name: "Sol Ring", set: "c19", collector_number: "221", lang: "en", rarity: "uncommon", image_uris: { png: img("sol"), normal: img("sol-n") } };
const delver: ScryfallApiCard = {
    name: "Delver of Secrets // Insectile Aberration", set: "isd", collector_number: "51", lang: "en", layout: "transform", rarity: "common",
    card_faces: [
        { name: "Delver of Secrets", image_uris: { png: img("front"), normal: img("front-n") } },
        { name: "Insectile Aberration", image_uris: { png: img("back"), normal: img("back-n") } },
    ],
};

const CATALOGS: Record<string, string[]> = {
    "creature-types": ["Human", "Soldier", "Elf"],
    "artifact-types": ["Treasure", "Food"],
    "card-types": ["Artifact", "Creature"],
};

/** Catalogs answer from CATALOGS; everything else goes to `handler`. */
function scryfall(handler: (req: RecordedRequest) => Response) {
    return fakeScryfall((req) => {
        const match = req.url.pathname.match(/^\/catalog\/(.+)$/);
        if (match) return json({ object: "catalog", data: CATALOGS[match[1]] ?? [] });
        return handler(req);
    });
}

const searches = (requests: RecordedRequest[]) => requests.filter((r) => r.url.pathname === "/cards/search");

describe("Scryfall search and lookups", () => {
    beforeEach(async () => {
        vi.mocked(fetch).mockReset();
        await resetScryfallHttpForTests();
        resetTypeCatalogsForTests();
        await clearScryfallSetsCache();
    });

    describe("searchCards", () => {
        it("maps the first page of results", async () => {
            const requests = scryfall(() => list([solRing, delver]));

            const cards = await searchCards("sol unique:prints");

            expect(cards.map((c) => c.name)).toEqual(["Sol Ring", "Delver of Secrets // Insectile Aberration"]);
            expect(cards[0].imageUrls).toEqual([img("sol")]);
            expect(q(searches(requests)[0])).toBe("sol unique:prints");
        });

        it("understands [set] codes and passes options", async () => {
            const requests = scryfall(() => list([solRing]));

            await searchCards("Sol Ring [c19]", { unique: "art", order: "released", dir: "desc" });

            const req = searches(requests)[0];
            expect(q(req)).toContain("set:c19");
            expect(req.url.searchParams.get("unique")).toBe("art");
            expect(req.url.searchParams.get("order")).toBe("released");
            expect(req.url.searchParams.get("dir")).toBe("desc");
        });

        it("turns t:\"name\" into a token search and keeps type filters", async () => {
            const requests = scryfall(() => list([]));

            await searchCards('t:"human soldier"');
            await searchCards("t:creature");

            expect(searches(requests).map(q)).toEqual(["human soldier type:token", "t:creature"]);
        });

        it("adds include:extras to a token name", async () => {
            const requests = scryfall(() => list([]));

            await searchCards("treasure");

            expect(q(searches(requests)[0])).toBe("treasure include:extras");
        });

        it("gives [] when nothing matches or the query is rejected", async () => {
            scryfall((req) => (q(req).includes("((") ? json({ object: "error", details: "bad" }, 400) : notFound()));

            await expect(searchCards("nothing like this")).resolves.toEqual([]);
            await expect(searchCards("((")).resolves.toEqual([]);
            await expect(searchCards("   ")).resolves.toEqual([]);
        });
    });

    it("autocomplete needs two characters", async () => {
        const requests = scryfall(() => json({ object: "catalog", data: ["Sol Ring", "Solemn Simulacrum"] }));

        await expect(autocomplete("s")).resolves.toEqual([]);
        await expect(autocomplete("sol")).resolves.toEqual(["Sol Ring", "Solemn Simulacrum"]);
        expect(requests.filter((r) => r.url.pathname === "/cards/autocomplete")).toHaveLength(1);
    });

    it("getCardBySetAndNumber returns the print, null when missing, and supports a language", async () => {
        const requests = scryfall((req) => (req.url.pathname.startsWith("/cards/c19/221") ? json(solRing) : notFound()));

        await expect(getCardBySetAndNumber("C19", "221")).resolves.toMatchObject({ name: "Sol Ring", set: "c19", number: "221" });
        await expect(getCardBySetAndNumber("xxx", "1")).resolves.toBeNull();
        await getCardBySetAndNumber("c19", "221", { lang: "it" });
        expect(requests.map((r) => r.url.pathname)).toContain("/cards/c19/221/it");
    });

    it("getCardByName explains a miss in plain words", async () => {
        scryfall(() => notFound());

        await expect(getCardByName("Nope")).rejects.toThrow("No cards found for your search.");
    });

    it("getPrints lists every print, one entry per face, falling back to English", async () => {
        const requests = scryfall((req) => (q(req).includes("lang:en") ? list([solRing, delver]) : notFound()));

        const prints = await getPrints("Delver of Secrets", "de");

        // Best name match first: the Delver faces, then the other card
        expect(prints.map((p) => p.faceName)).toEqual(["Delver of Secrets", "Insectile Aberration", "Sol Ring"]);
        expect(prints[0]).toMatchObject({ imageUrl: img("front"), thumbnailUrl: img("front-n"), set: "isd", number: "51" });
        expect(searches(requests).map(q)).toEqual([
            '!"Delver of Secrets" include:extras unique:prints lang:de',
            '!"Delver of Secrets" include:extras unique:prints lang:en',
        ]);
    });

    it("getPrints follows every page", async () => {
        scryfall((req) => {
            if (req.url.searchParams.get("page") === "2") return list([delver]);
            return list([solRing], { has_more: true, next_page: "https://api.scryfall.com/cards/search?q=x&page=2" });
        });

        const prints = await getPrints("Anything");

        expect(prints).toHaveLength(3);
    });

    it("fetchCardWithPrints prefers the exact name and attaches its prints", async () => {
        scryfall((req) => {
            const query = q(req);
            if (query.startsWith('!"Sol Ring"')) return list([solRing]);
            return list([{ ...solRing, name: "Solemn Offering" }, solRing]);
        });

        const card = await fetchCardWithPrints("Sol Ring", false, true);

        expect(card?.name).toBe("Sol Ring");
        expect(card?.prints).toEqual([{ imageUrl: img("sol"), set: "c19", number: "221", rarity: "uncommon" }]);
    });

    it("fetchCardWithPrints gives null when Scryfall cannot be reached", async () => {
        scryfall(() => { throw new TypeError("offline"); });
        vi.spyOn(console, "error").mockImplementation(() => { });

        await expect(fetchCardWithPrints("Sol Ring")).resolves.toBeNull();
    });

    it("fetchScryfallSets maps sets and serves the next call from the cache", async () => {
        const requests = scryfall(() => list([
            { id: "1", code: "c19", name: "Commander 2019", released_at: "2019-08-23", icon_svg_uri: "https://svgs.scryfall.io/sets/c19.svg", set_type: "commander", card_count: 302, digital: false, block: "ignored" },
        ]));

        const sets = await fetchScryfallSets();
        const again = await fetchScryfallSets();

        expect(sets).toEqual([{ id: "1", code: "c19", name: "Commander 2019", released_at: "2019-08-23", icon_svg_uri: "https://svgs.scryfall.io/sets/c19.svg", set_type: "commander", card_count: 302, digital: false }]);
        expect(again).toEqual(sets);
        expect(requests.filter((r) => r.url.pathname === "/sets")).toHaveLength(1);
    });
});
