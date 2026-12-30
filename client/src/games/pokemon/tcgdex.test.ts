import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { forgetPacedClientMemory } from "../shared/pacedClient";
import { NAMES_PER_REQUEST, TCGDEX_API, TCGDEX_GRAPHQL, allSets, cardDetail, cardsNamed, resetTcgdexForTests, setsAbbreviated, tcgdexLanguage, type AskSession, type TcgdexCard } from "./tcgdex";
import { pokemonModule } from "./index";
import type { Resolution } from "../types";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const card = (name: string, id = `set1-${name.length}`): TcgdexCard => ({
    id, localId: id.split("-")[1], name, image: `https://assets.tcgdex.net/en/s/${id.replace("-", "/")}`,
    rarity: "Common", category: "Pokemon", types: ["Psychic"], set: { id: id.split("-")[0], name: "Set One" },
});

interface Seen { url: string; method: string; body?: { query: string; variables?: Record<string, { name: string }> } }

/** A tiny TCGdex: the combined query answers every name with one card of that name; the plain endpoints likewise. */
function fakeTcgdex(options: { combined?: "ok" | "errors" | "down"; plain?: "ok" | "down" } = {}): Seen[] {
    const seen: Seen[] = [];
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
        seen.push({ url, method: init?.method ?? "GET", body });
        if (url === TCGDEX_GRAPHQL) {
            if (options.combined === "down") throw new TypeError("Failed to fetch");
            if (options.combined === "errors") return json({ errors: [{ message: "Cannot return null for non-nullable field" }], data: null });
            if (body.query.includes("sets")) return json({ data: { sets: [{ id: "set1", name: "Set One", releaseDate: "2020-01-01", serie: { id: "s" }, cardCount: { total: 10 } }, null] } });
            const data: Record<string, TcgdexCard[]> = {};
            for (const [key, filter] of Object.entries(body.variables as Record<string, { name: string }>)) {
                data[key.replace("f", "c")] = filter.name === "Nothing" ? [] : [card(filter.name)];
            }
            return json({ data });
        }
        if (options.plain === "down") throw new TypeError("Failed to fetch");
        if (url.includes("/cards?name=")) {
            const name = decodeURIComponent(url.split("name=")[1]);
            const { id, localId, image } = card(name);
            return json([{ id, localId, name, image }]);
        }
        if (url.includes("/cards/")) return json(card("Detailed", decodeURIComponent(url.split("/cards/")[1])));
        if (url.includes("/sets?abbreviation.official=eq:")) return json(url.endsWith(":ONE") ? [{ id: "set1", name: "Set One" }] : []);
        if (url.endsWith("/sets")) return json([{ id: "set1", name: "Set One", cardCount: { total: 10 } }]);
        return json({}, 404);
    });
    return seen;
}

describe("asking TCGdex for cards by name", () => {
    beforeEach(async () => {
        vi.mocked(fetch).mockReset();
        resetTcgdexForTests();
        await db.scryfallCache.clear();
    });

    it("asks for up to 20 names in one request, each name once", async () => {
        const seen = fakeTcgdex();
        const names = Array.from({ length: 45 }, (_, i) => `Card ${i}`);
        const result = await cardsNamed([...names, "Card 0", "Card 1"], "en");

        expect(NAMES_PER_REQUEST).toBe(20);
        expect(seen).toHaveLength(3);
        expect(seen.map((request) => Object.keys(request.body!.variables!).length)).toEqual([20, 20, 5]);
        expect(seen.every((request) => request.method === "POST" && request.url === TCGDEX_GRAPHQL)).toBe(true);
        expect(result.size).toBe(45);
        for (const name of names) expect(result.get(name)).toEqual({ cards: [card(name)] });
    });

    it("asks in the language given, with the fields a card needs, so no second request per card", async () => {
        const seen = fakeTcgdex();
        await cardsNamed(["Ectoplasma"], "fr");
        expect(seen).toHaveLength(1);
        const query = seen[0].body!.query;
        expect(query).toContain('@locale(lang: "fr")');
        for (const field of ["id", "localId", "name", "image", "rarity", "category", "types", "set { id name }"]) expect(query).toContain(field);
        expect(seen[0].body!.variables).toEqual({ f0: { name: "Ectoplasma" } });
    });

    it("keeps each name's answer on its own: a name asked before is not asked again, whatever it is asked with", async () => {
        const seen = fakeTcgdex();
        await cardsNamed(["Gengar", "Pikachu"], "en");
        await cardsNamed(["Pikachu", "Mewtwo"], "en");
        await cardsNamed(["gengar ", "PIKACHU"], "en");
        expect(seen).toHaveLength(2);
        expect(seen[1].body!.variables).toEqual({ f0: { name: "Mewtwo" } });

        // Another language is another answer
        await cardsNamed(["Pikachu"], "ja");
        expect(seen).toHaveLength(3);

        // And it is in the database: a restart of the app does not ask again
        forgetPacedClientMemory();
        await cardsNamed(["Gengar", "Pikachu", "Mewtwo"], "en");
        expect(seen).toHaveLength(3);
    });

    it("a name with no card is an empty answer, kept like any other", async () => {
        const seen = fakeTcgdex();
        expect((await cardsNamed(["Nothing"], "en")).get("Nothing")).toEqual({ cards: [] });
        await cardsNamed(["Nothing"], "en");
        expect(seen).toHaveLength(1);
    });

    it("a language TCGdex does not have answers null: no cards, not a crash", async () => {
        vi.mocked(fetch).mockImplementation(async () => json({ data: { c0: null } }));
        expect((await cardsNamed(["Pikachu"], "xx")).get("Pikachu")).toEqual({ cards: [] });
    });

    it("when the combined query fails it asks the plain endpoint name by name, and says the cards are short", async () => {
        const seen = fakeTcgdex({ combined: "errors" });
        const result = await cardsNamed(["Gengar", "Pikachu"], "en");

        expect(seen.map((request) => `${request.method} ${request.url}`)).toEqual([
            `POST ${TCGDEX_GRAPHQL}`,
            `GET ${TCGDEX_API}/en/cards?name=Gengar`,
            `GET ${TCGDEX_API}/en/cards?name=Pikachu`,
        ]);
        const gengar = result.get("Gengar");
        expect(gengar && "cards" in gengar && gengar.cards).toEqual([{ id: "set1-6", localId: "6", name: "Gengar", image: card("Gengar").image, short: true }]);
    });

    it("an answer with errors is not kept as a name's answer: the combined query is tried again next time", async () => {
        const seen = fakeTcgdex({ combined: "errors" });
        await cardsNamed(["Gengar"], "en");
        fakeTcgdex();
        const again = await cardsNamed(["Gengar"], "en");
        expect(again.get("Gengar")).toEqual({ cards: [card("Gengar")] });
        expect(seen).toHaveLength(2);
    });

    it("when the device has no connection the plain endpoint is not tried at all", async () => {
        const seen = fakeTcgdex({ combined: "down", plain: "down" });
        const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
        try {
            const result = await cardsNamed(["Card 1", "Card 2"], "en");
            expect(seen.filter((request) => request.url === TCGDEX_GRAPHQL)).toHaveLength(3);
            expect(seen.filter((request) => request.url !== TCGDEX_GRAPHQL)).toHaveLength(0);
            for (const answer of result.values()) expect("error" in answer && answer.error.kind).toBe("network");
        } finally {
            onLine.mockRestore();
        }
    }, 30000);

    it("when TCGdex cannot be reached it says so for every name, after trying one, not each", async () => {
        const seen = fakeTcgdex({ combined: "down", plain: "down" });
        const names = Array.from({ length: 30 }, (_, i) => `Card ${i}`);
        const result = await cardsNamed(names, "en");

        // The combined query (with its two retries), then the plain endpoint for the first name (with its two): nothing more
        expect(seen.filter((request) => request.url === TCGDEX_GRAPHQL)).toHaveLength(3);
        expect(seen.filter((request) => request.url !== TCGDEX_GRAPHQL)).toHaveLength(3);
        expect(result.size).toBe(30);
        for (const name of names) {
            const answer = result.get(name)!;
            expect("error" in answer && answer.error.kind).toBe("network");
        }
    }, 30000);

    it("a name asked before is still answered when TCGdex cannot be reached, even past its day", async () => {
        fakeTcgdex();
        await cardsNamed(["Gengar"], "en");
        // Make the kept answer old
        const entry = (await db.scryfallCache.toArray()).find((e) => e.key.includes("gengar"))!;
        await db.scryfallCache.put({ ...entry, freshUntil: Date.now() - 1000 });
        forgetPacedClientMemory();

        fakeTcgdex({ combined: "down", plain: "down" });
        const result = await cardsNamed(["Gengar", "Never asked"], "en");
        expect(result.get("Gengar")).toEqual({ cards: [card("Gengar")] });
        const never = result.get("Never asked")!;
        expect("error" in never && never.error.isOutage).toBe(true);
    }, 30000);

    it("stops when told to: an abort is thrown, not reported as a failure of every name", async () => {
        fakeTcgdex();
        const controller = new AbortController();
        controller.abort();
        await expect(cardsNamed(["Gengar"], "en", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    });
});

describe("a card's own answer and the sets", () => {
    beforeEach(async () => {
        vi.mocked(fetch).mockReset();
        resetTcgdexForTests();
        await db.scryfallCache.clear();
    });

    it("asks for one card by its id, once", async () => {
        const seen = fakeTcgdex();
        expect((await cardDetail("sv07-059", "en")).id).toBe("sv07-059");
        await cardDetail("sv07-059", "en");
        expect(seen.map((request) => request.url)).toEqual([`${TCGDEX_API}/en/cards/sv07-059`]);
    });

    it("asks for every set with its release date and series in one request, leaving out what is not a set", async () => {
        const seen = fakeTcgdex();
        const sets = await allSets("en");
        expect(sets).toEqual([{ id: "set1", name: "Set One", releaseDate: "2020-01-01", serie: { id: "s" }, cardCount: { total: 10 } }]);
        await allSets("en");
        expect(seen).toHaveLength(1);
        expect(seen[0].body!.query).toContain('@locale(lang: "en")');
    });

    it("uses the plain list of sets when the combined query fails", async () => {
        fakeTcgdex({ combined: "errors" });
        expect(await allSets("en")).toEqual([{ id: "set1", name: "Set One", cardCount: { total: 10 } }]);
    });
});

describe("a set by the abbreviation the game's exported lists write", () => {
    beforeEach(async () => {
        vi.mocked(fetch).mockReset();
        resetTcgdexForTests();
        await db.scryfallCache.clear();
    });

    it("is asked for in capitals, once: what is no set's is kept as well", async () => {
        const seen = fakeTcgdex();
        expect(await setsAbbreviated("one")).toEqual(["set1"]);
        expect(await setsAbbreviated("ONE")).toEqual(["set1"]);
        expect(await setsAbbreviated("PR-X")).toEqual([]);
        expect(await setsAbbreviated("PR-X")).toEqual([]);
        expect(seen.map((request) => request.url)).toEqual([`${TCGDEX_API}/en/sets?abbreviation.official=eq:ONE`, `${TCGDEX_API}/en/sets?abbreviation.official=eq:PR-X`]);
    });

    it("after an outage only kept answers are given, for the rest of the list", async () => {
        fakeTcgdex();
        await setsAbbreviated("ONE");
        const seen = fakeTcgdex({ plain: "down" });
        const session: AskSession = {};
        await expect(setsAbbreviated("TWO", undefined, session)).rejects.toMatchObject({ kind: "network" });
        const asked = seen.length;
        await expect(setsAbbreviated("SIX", undefined, session)).rejects.toMatchObject({ kind: "network" });
        expect(await setsAbbreviated("ONE", undefined, session)).toEqual(["set1"]);
        expect(seen).toHaveLength(asked);
        // The names go on being asked for: the combined query answers
        expect(session.outage).toBeUndefined();
    }, 30000);
});

describe("the requests a list takes", () => {
    beforeEach(async () => {
        vi.mocked(fetch).mockReset();
        resetTcgdexForTests();
        await db.scryfallCache.clear();
    });

    const resolveList = async (text: string) => {
        const out: Resolution[] = [];
        for await (const resolution of pokemonModule.catalogue!.resolve(pokemonModule.list!.read(text).lines, { lang: "en", options: {}, preferredSets: [] })) out.push(resolution);
        return out;
    };
    const namesAsked = (request: Seen) => Object.values(request.body?.variables ?? {}).map(({ name }) => name);

    it("are the two they always were for a list without set abbreviations: its names, and which sets are digital", async () => {
        const seen = fakeTcgdex();
        const results = await resolveList("4 Pikachu\nMewtwo 059/159\nLuxray GL 009\nStaraptor FB 147/147\n2 Mewtwo 059\nCharizard V 017\nCharizard (SV3) 125");
        expect(results.every((result) => result.status === "found")).toBe(true);
        expect(seen.map((request) => request.url)).toEqual([TCGDEX_GRAPHQL, TCGDEX_GRAPHQL]);
        expect(namesAsked(seen[0])).toEqual(["Pikachu", "Mewtwo", "Luxray GL", "Staraptor FB", "Charizard V", "Charizard"]);
        expect(seen[1].body!.query).toContain("sets");
    });

    it("are one more for each abbreviation, however many lines have it, and none again within the week", async () => {
        const seen = fakeTcgdex();
        // The stand-in has one card of each name, numbered by the length of its name
        const text = "Pokémon: 3\n1 Pikachu ONE 7\n1 Mewtwo ONE 6\n1 Gengar TWO 6\n\nTotal Cards: 3";
        const results = await resolveList(text);
        expect(results.map((result) => result.status === "found" && result.print.ref.id)).toEqual(["set1-7", "set1-6", "set1-12"]);
        const abbreviations = seen.filter((request) => request.url.includes("abbreviation"));
        expect(abbreviations.map((request) => request.url.split("eq:")[1])).toEqual(["ONE", "TWO"]);
        // The names; then the one whose code is no set's, by all of its words; then the sets
        expect(seen.filter((request) => request.url === TCGDEX_GRAPHQL).map(namesAsked)).toEqual([["Pikachu", "Mewtwo", "Gengar"], ["Gengar TWO 6"], []]);

        const before = seen.length;
        forgetPacedClientMemory();
        await resolveList(text);
        expect(seen).toHaveLength(before);
    });
});

describe("TCGdex's code for a language of the app", () => {
    const table: [string | undefined, string][] = [
        ["en", "en"], ["fr", "fr"], ["FR", "fr"], ["ja", "ja"], ["zhs", "zh-cn"], ["zht", "zh-tw"],
        // A language it has no cards in, or none given: English
        ["he", "en"], ["la", "en"], ["", "en"], [undefined, "en"],
    ];
    for (const [code, expected] of table) {
        it(`${code} → ${expected}`, () => expect(tcgdexLanguage(code)).toBe(expected));
    }
});
