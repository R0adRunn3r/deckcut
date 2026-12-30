import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ListLine, Resolution } from "../types";
import { CatalogueError } from "../shared/pacedClient";
import { CatalogueUnavailable } from "../shared/failures";

vi.mock("./tcgdex", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./tcgdex")>()),
    cardsNamed: vi.fn(),
    allSets: vi.fn(),
    cardDetail: vi.fn(),
    setsAbbreviated: vi.fn(),
}));

import { pokemonModule } from "./index";
import { allSets, cardDetail, cardsNamed, setsAbbreviated, type NamedCards, type TcgdexCard } from "./tcgdex";

const card = (id: string, name: string, extra: Partial<TcgdexCard> = {}): TcgdexCard => {
    const dash = id.lastIndexOf("-");
    return {
        id, localId: id.slice(dash + 1), name, image: `https://assets.tcgdex.net/en/x/${id.slice(0, dash)}/${id.slice(dash + 1)}`,
        rarity: "Rare", category: "Pokemon", types: ["Psychic"], set: { id: id.slice(0, dash), name: `Set ${id.slice(0, dash)}` }, ...extra,
    };
};

const line = (text: string): ListLine => pokemonModule.list!.read(text).lines[0];

/** Every name gets these cards. */
function catalogueHas(byName: Record<string, TcgdexCard[] | CatalogueError>) {
    vi.mocked(cardsNamed).mockImplementation(async (names) => {
        const result = new Map<string, NamedCards>();
        for (const name of names) {
            const answer = byName[name];
            result.set(name, answer instanceof CatalogueError ? { error: answer } : { cards: answer ?? [] });
        }
        return result;
    });
}

async function resolve(lines: ListLine[], options: { excludeDigital?: boolean } = {}, lang = "en"): Promise<Resolution[]> {
    const out: Resolution[] = [];
    for await (const resolution of pokemonModule.catalogue!.resolve(lines, { lang, options, preferredSets: [] })) out.push(resolution);
    return out;
}

const idOf = (resolution: Resolution) => (resolution.status === "found" ? resolution.print.ref.id : resolution.status);

describe("the game's own way of writing a printing on a line", () => {
    const table: [string, Partial<ListLine>][] = [
        ["Mewtwo 059/159", { quantity: 1, name: "Mewtwo", number: "059" }],
        ["2x Mewtwo 059/159", { quantity: 2, name: "Mewtwo", number: "059" }],
        ["Mewtwo 059", { quantity: 1, name: "Mewtwo", number: "059" }],
        ["3 Charizard ex 199/165", { quantity: 3, name: "Charizard ex", number: "199" }],
        ["Pikachu 5/102", { name: "Pikachu", number: "5" }],
        // A short number alone could be part of a name: only three digits or more are a number
        ["Porygon 2", { name: "Porygon 2" }],
        ["Pikachu", { name: "Pikachu" }],
        ["2 Professor's Research", { quantity: 2, name: "Professor's Research" }],
        ["Mewtwo 059/159 lang:fr", { name: "Mewtwo", number: "059", lang: "fr" }],
    ];
    for (const [text, expected] of table) {
        it(`"${text}"`, () => {
            const read = line(text);
            expect(read).toMatchObject(expected);
            if (!("number" in expected)) expect(read.number).toBeUndefined();
        });
    }
});

describe("which printing a line gets", () => {
    beforeEach(() => {
        vi.mocked(cardsNamed).mockReset();
        vi.mocked(cardDetail).mockReset();
        vi.mocked(setsAbbreviated).mockReset().mockResolvedValue([]);
        vi.mocked(allSets).mockReset().mockResolvedValue([
            { id: "A2a", name: "Pocket set", serie: { id: "tcgp" } },
            { id: "sv07", name: "Paper set", serie: { id: "sv" } },
        ]);
    });

    it("the exact name before a name that only contains it, whatever the case, accents and apostrophes", async () => {
        catalogueHas({
            "gengar": [card("neo4-6", "Dark Gengar"), card("base3-5", "Gengar"), card("sv04-104", "Gengar ex")],
            "Poke Ball": [card("sv01-185", "Poké Ball")],
            "Professor’s Research": [card("swsh1-178", "Professor's Research")],
        });
        expect((await resolve([line("gengar"), line("Poke Ball"), line("Professor’s Research")])).map(idOf)).toEqual(["base3-5", "sv01-185", "swsh1-178"]);
    });

    it("a card with a picture; a name that has none says so", async () => {
        catalogueHas({
            "Gengar": [card("old-1", "Gengar", { image: null }), card("base3-5", "Gengar")],
            "Rare": [card("x-1", "Rare", { image: undefined })],
        });
        const [gengar, rare] = await resolve([line("Gengar"), line("Rare")]);
        expect(idOf(gengar)).toBe("base3-5");
        expect(rare).toMatchObject({ status: "not-found", reason: { kind: "no-picture", message: "No picture for this card at TCGdex." } });
    });

    it("the number the line gives, with or without its leading zeros", async () => {
        catalogueHas({ "Mewtwo": [card("swsh10-31", "Mewtwo"), card("sv07-059", "Mewtwo"), card("xy8-159", "Mewtwo"), card("sma-SV59", "Mewtwo")] });
        expect((await resolve([line("Mewtwo 059/159")])).map(idOf)).toEqual(["sv07-059"]);
        expect((await resolve([{ raw: "", quantity: 1, name: "Mewtwo", number: "59" }])).map(idOf)).toEqual(["sv07-059"]);
        expect((await resolve([{ raw: "", quantity: 1, name: "Mewtwo", number: "SV59" }])).map(idOf)).toEqual(["sma-SV59"]);
    });

    it("the set the line gives, and both together", async () => {
        catalogueHas({ "Mewtwo": [card("swsh12.5-059", "Mewtwo"), card("sv07-059", "Mewtwo"), card("sv07-150", "Mewtwo")] });
        expect((await resolve([{ raw: "", quantity: 1, name: "Mewtwo", set: "SV07" }])).map(idOf)).toEqual(["sv07-059"]);
        expect((await resolve([{ raw: "", quantity: 1, name: "Mewtwo", set: "sv07", number: "150" }])).map(idOf)).toEqual(["sv07-150"]);
        expect((await resolve([{ raw: "", quantity: 1, name: "Mewtwo", set: "swsh12.5", number: "059" }])).map(idOf)).toEqual(["swsh12.5-059"]);
    });

    it("a printing that is not there: what the name alone brings, and the word that it is another one", async () => {
        catalogueHas({ "Mewtwo": [card("A2a-033", "Mewtwo"), card("base1-10", "Mewtwo"), card("sv07-059", "Mewtwo")] });
        for (const text of ["Mewtwo 999/999", "Mewtwo (sv07) 999", "Mewtwo (zzz) 59", "Mewtwo (zzz)"]) {
            const [found] = await resolve([line(text)]);
            expect(found, text).toMatchObject({ status: "found", printingNotFound: true, print: { ref: { id: "base1-10" }, set: "base1", number: "10" } });
        }
        for (const text of ["Mewtwo", "Mewtwo 059/159", "Mewtwo (sv07) 59", "Mewtwo (sv07)"]) {
            const [found] = await resolve([line(text)]);
            expect(found, text).toMatchObject({ status: "found" });
            expect(found, text).not.toHaveProperty("printingNotFound");
        }
    });

    it("a paper printing before one of the digital game, unless told otherwise or there is no other", async () => {
        catalogueHas({
            "Gengar": [card("A2a-033", "Gengar"), card("sv07-104", "Gengar")],
            "Only digital": [card("A2a-001", "Only digital")],
        });
        expect((await resolve([line("Gengar"), line("Only digital")])).map(idOf)).toEqual(["sv07-104", "A2a-001"]);
        expect((await resolve([line("Gengar")], { excludeDigital: true })).map(idOf)).toEqual(["sv07-104"]);
        expect((await resolve([line("Gengar")], { excludeDigital: false })).map(idOf)).toEqual(["A2a-033"]);
        // A line that names the digital printing gets it
        expect((await resolve([line("Gengar 033/090")])).map(idOf)).toEqual(["A2a-033"]);
    });

    it("says which printings are digital, and still resolves when the sets cannot be read", async () => {
        catalogueHas({ "Gengar": [card("A2a-033", "Gengar"), card("sv07-104", "Gengar")] });
        const [found] = await resolve([line("Gengar")]);
        expect(found.status === "found" && found.others?.map((print) => [print.ref.id, print.digital])).toEqual([["A2a-033", true], ["sv07-104", false]]);

        vi.mocked(allSets).mockRejectedValue(new CatalogueError("network", "down"));
        expect((await resolve([line("Gengar")])).map(idOf)).toEqual(["A2a-033"]);
    });

    it("does not ask for the sets when digital printings are not excluded, or when no name has a card", async () => {
        catalogueHas({ "Gengar": [card("sv07-104", "Gengar")] });
        await resolve([line("Gengar")], { excludeDigital: false });
        await resolve([line("Nothing at all")]);
        expect(allSets).not.toHaveBeenCalled();
    });

    it("gives the card's other printings with it: every card of the same name with a picture", async () => {
        catalogueHas({ "Gengar": [card("neo4-6", "Dark Gengar"), card("base3-5", "Gengar"), card("sv07-104", "Gengar"), card("old-1", "Gengar", { image: null })] });
        const [found] = await resolve([line("Gengar")]);
        expect(found.status === "found" && found.others?.map((print) => print.ref.id)).toEqual(["base3-5", "sv07-104"]);
    });

    it("says not found, unavailable, or found, one result per line, in the lines' order", async () => {
        catalogueHas({
            "Gengar": [card("base3-5", "Gengar")],
            "Nothing": [],
            "Busy": new CatalogueError("rate-limited", "429"),
            "Down": new CatalogueError("network", "Failed to fetch"),
            "Broken": new CatalogueError("server", "503"),
        });
        const lines = [line("Gengar"), line("Nothing"), line("Busy"), line("Down"), line("Broken"), line("2 Gengar")];
        const results = await resolve(lines);
        expect(results.map((r) => r.line)).toEqual(lines);
        expect(results.map((r) => (r.status === "found" ? "found" : `${r.status}: ${(r as { reason: { message: string } }).reason.message}`))).toEqual([
            "found",
            "not-found: Card not found at TCGdex.",
            "unavailable: TCGdex is busy. Try again in a minute.",
            "unavailable: Could not reach TCGdex. Check your connection.",
            "unavailable: TCGdex had a problem. Try again later.",
            "found",
        ]);
    });

    it("asks each language once, for the lines that ask for it", async () => {
        catalogueHas({ "Gengar": [card("base3-5", "Gengar")], "Ectoplasma": [card("base3-5", "Ectoplasma")] });
        const results = await resolve([line("Gengar"), line("Ectoplasma lang:fr"), line("Gengar lang:zhs")], { excludeDigital: false });
        expect(vi.mocked(cardsNamed).mock.calls.map(([names, lang]) => [names, lang])).toEqual([
            [["Gengar"], "en"], [["Ectoplasma"], "fr"], [["Gengar"], "zh-cn"],
        ]);
        expect(results.map((r) => r.status === "found" && r.print.lang)).toEqual(["en", "fr", "zh-cn"]);
    });

    it("fills in a card that came from the plain endpoint, which has no type, rarity or set", async () => {
        const short = { id: "sv07-104", localId: "104", name: "Gengar", image: "https://assets.tcgdex.net/en/sv/sv07/104", short: true as const };
        catalogueHas({ "Gengar": [short] });
        vi.mocked(cardDetail).mockResolvedValue(card("sv07-104", "Gengar", { rarity: "Ultra Rare", types: ["Darkness"] }));
        const [found] = await resolve([line("Gengar")], { excludeDigital: false });
        expect(cardDetail).toHaveBeenCalledWith("sv07-104", "en", undefined, expect.any(Object));
        expect(found.status === "found" && pokemonModule.toCard(found.print)).toMatchObject({ rarity: "Ultra Rare", colors: ["Darkness"], type_line: "Pokemon" });

        // And gives the card as it is when its details cannot be had
        vi.mocked(cardDetail).mockRejectedValue(new CatalogueError("network", "down"));
        const [bare] = await resolve([line("Gengar")], { excludeDigital: false });
        expect(idOf(bare)).toBe("sv07-104");
    });
});

describe("a line as the game itself exports it", () => {
    const SETS: Record<string, string[]> = { MEW: ["sv03.5"], SVI: ["sv01"], XY: ["xy1"] };

    beforeEach(() => {
        vi.mocked(cardsNamed).mockReset();
        vi.mocked(allSets).mockReset().mockResolvedValue([]);
        vi.mocked(setsAbbreviated).mockReset().mockImplementation(async (code) => SETS[code] ?? []);
    });

    const askedNames = () => vi.mocked(cardsNamed).mock.calls.map(([names]) => names);

    it("gets the printing its set and number say, with or without leading zeros", async () => {
        catalogueHas({
            "Charmander": [card("base1-46", "Charmander"), card("sv03.5-004", "Charmander"), card("sv03.5-168", "Charmander"), card("mew-4", "Charmander")],
            "Pikachu": [card("swsh9-TG05", "Pikachu"), card("sv01-063", "Pikachu"), card("sv01-101", "Pikachu"), card("sv01-064", "Pikachu ex")],
        });
        const lines = pokemonModule.list!.read("Pokémon: 7\n4 Charmander MEW 168\n1 Pikachu SVI 63\n1 Pikachu SVI 101\n1 Pikachu SVI 101").lines;
        const results = await resolve([...lines]);
        expect(results.map(idOf)).toEqual(["sv03.5-168", "sv01-063", "sv01-101", "sv01-101"]);
        expect(results.map((result) => result.line)).toEqual(lines);
        expect(askedNames()).toEqual([["Charmander", "Pikachu", "Pikachu", "Pikachu"]]);
    });

    it("says so when the card has no such printing, and gives the one its name alone brings", async () => {
        catalogueHas({ "Mewtwo": [card("sv01-010", "Mewtwo")], "Mewtwo SVI 9": [], "Pikachu": [card("base1-58", "Pikachu"), card("sv01-063", "Pikachu")] });
        const results = await resolve([line("Mewtwo SVI 9"), line("Pikachu SVI 999"), line("Pikachu PR-SV 27"), line("Pikachu SVI 63")]);
        expect(results.map((result) => [idOf(result), result.status === "found" && !!result.printingNotFound])).toEqual([["sv01-010", true], ["base1-58", true], ["base1-58", true], ["sv01-063", false]]);
    });

    it("may have the abbreviation of its set in brackets", async () => {
        catalogueHas({ "Pikachu": [card("base1-63", "Pikachu"), card("sv01-063", "Pikachu")] });
        const [found] = await resolve([line("Pikachu (SVI) 063")]);
        expect(idOf(found)).toBe("sv01-063");
        expect(found).not.toHaveProperty("printingNotFound");
    });

    it("may write the set by its id", async () => {
        catalogueHas({ "Mewtwo": [card("base1-10", "Mewtwo"), card("xy8-10", "Mewtwo")] });
        expect((await resolve([line("Mewtwo XY8 10")])).map(idOf)).toEqual(["xy8-10"]);
        expect(setsAbbreviated).not.toHaveBeenCalled();
    });

    it.each([
        // The code is no set's; it is one, but has no card of that name, or of that number
        ["Luxray AB 109", "Luxray AB", { "Luxray": [card("dp1-7", "Luxray")], "Luxray AB": [card("pl2-9", "Luxray AB"), card("pl2-109", "Luxray AB")] }, "pl2-109"],
        ["Mewtwo XY 054", "Mewtwo XY", { "Mewtwo": [card("xy1-11", "Mewtwo")], "Mewtwo XY": [card("xy8-54", "Mewtwo XY"), card("xy8-1", "Mewtwo XY")] }, "xy8-54"],
        ["Unknown SVI 63", "Unknown SVI 63", { "Unknown": [card("sv01-063", "Unknown friend")] }, "not-found"],
        // Nothing of the first way is left: neither the number nor the set chooses among the cards of the whole name
        ["Unown AB 9", "Unown AB 9", { "Unown": [], "Unown AB 9": [card("x-1", "Unown AB 9"), card("x-9", "Unown AB 9"), card("ab-9", "Unown AB 9")] }, "x-1"],
    ] as [string, string, Record<string, TcgdexCard[]>, string][])("gives a code that brings no card back to the name: \"%s\"", async (text, name, cards, expected) => {
        catalogueHas(cards);
        expect((await resolve([line(text)])).map(idOf)).toEqual([expected]);
        expect(askedNames().at(-1)).toEqual([name]);
    });

    it.each(["Luxray GL 009", "Luxray GL 9", "Staraptor FB 147", "Luxray GL 109/111"])("a name that ends in capitals gets what it always got, and nothing more is asked: \"%s\"", async (text) => {
        const cards = { "Luxray GL": [card("pl2-9", "Luxray GL"), card("pl2-109", "Luxray GL")], "Luxray GL 9": [], "Staraptor FB": [card("pl3-11", "Staraptor FB"), card("pl3-147", "Staraptor FB")] };
        catalogueHas(cards);
        const always: Record<string, string> = { "Luxray GL 009": "pl2-9", "Luxray GL 9": "not-found", "Staraptor FB 147": "pl3-147", "Luxray GL 109/111": "pl2-109" };
        expect((await resolve([line(text)])).map(idOf)).toEqual([always[text]]);
        expect(askedNames()).toHaveLength(1);
        expect(setsAbbreviated).not.toHaveBeenCalled();
    });

    it("says the catalogue could not be asked, not that there is no card, when it does not say which set a code is", async () => {
        catalogueHas({ "Charmander": [card("sv03.5-004", "Charmander")], "Gengar": [card("base3-5", "Gengar")] });
        vi.mocked(setsAbbreviated).mockRejectedValue(new CatalogueError("network", "down"));
        const results = await resolve([line("Charmander MEW 4"), line("Gengar")]);
        expect(results[0]).toMatchObject({ status: "unavailable", reason: { kind: "network" } });
        expect(idOf(results[1])).toBe("base3-5");
    });

    it("asks for no set when the names could not be asked for", async () => {
        catalogueHas({ "Charmander": new CatalogueError("server", "503") });
        expect((await resolve([line("Charmander MEW 4")]))[0].status).toBe("unavailable");
        expect(setsAbbreviated).not.toHaveBeenCalled();
    });

    it("gives the card in the language the line asks for", async () => {
        catalogueHas({ "Salamèche": [card("sv03.5-004", "Salamèche"), card("base1-46", "Salamèche")] });
        const [found] = await resolve([line("Salamèche MEW 4 lang:fr")]);
        expect(found).toMatchObject({ status: "found", print: { lang: "fr", ref: { id: "sv03.5-004" } } });
    });
});

describe("a printing as a card", () => {
    it("says its game and source, keeps set and number as the two halves of the catalogue's id, and points at the WebP pictures", async () => {
        catalogueHas({ "Mewtwo": [card("swsh12.5-059", "Mewtwo", { rarity: "Rare Holo", category: "Pokemon", types: ["Psychic"] })] });
        vi.mocked(allSets).mockResolvedValue([]);
        const [found] = await resolve([line("Mewtwo")]);
        if (found.status !== "found") throw new Error("not found");
        expect(found.print).toMatchObject({
            ref: { game: "pokemon", source: "tcgdex", id: "swsh12.5-059" },
            name: "Mewtwo", set: "swsh12.5", number: "059", lang: "en", setName: "Set swsh12.5", rarity: "Rare Holo",
        });
        const source = pokemonModule.sources[0];
        expect(source.pictureUrl(found.print, "full")).toBe("https://assets.tcgdex.net/en/x/swsh12.5/059/high.webp");
        expect(source.pictureUrl(found.print, "thumb")).toBe("https://assets.tcgdex.net/en/x/swsh12.5/059/low.webp");
        expect(source.pictureUrl(found.print, "full", 1)).toBeNull();
        expect(pokemonModule.toCard(found.print)).toEqual({
            name: "Mewtwo", set: "swsh12.5", number: "059", lang: "en", rarity: "Rare Holo",
            type_line: "Pokemon", colors: ["Psychic"], game: "pokemon", source: "tcgdex", ref: "swsh12.5-059",
        });
    });
});

describe("search and printings", () => {
    beforeEach(() => {
        vi.mocked(cardsNamed).mockReset();
    });

    it("search gives every card with a picture whose name contains the words; printings only the card itself", async () => {
        catalogueHas({ "Gengar": [card("neo4-6", "Dark Gengar"), card("base3-5", "Gengar"), card("old-1", "Gengar", { image: null })] });
        const context = { lang: "en", options: {}, preferredSets: [] };
        expect((await pokemonModule.catalogue!.search!("Gengar", context)).map((print) => print.ref.id)).toEqual(["neo4-6", "base3-5"]);
        expect((await pokemonModule.catalogue!.printings("Gengar", context)).map((print) => print.ref.id)).toEqual(["base3-5"]);
    });

    it("search of less than two letters asks nothing; a catalogue that cannot be reached is an error, not an empty result", async () => {
        const context = { lang: "en", options: {}, preferredSets: [] };
        expect(await pokemonModule.catalogue!.search!("g", context)).toEqual([]);
        expect(cardsNamed).not.toHaveBeenCalled();
        catalogueHas({ "Gengar": new CatalogueError("network", "down") });
        await expect(pokemonModule.catalogue!.search!("Gengar", context)).rejects.toMatchObject({ kind: "network" });
    });

    it("a search that cannot reach the catalogue says so in words ready to show; any other error is passed on as it is", async () => {
        const context = { lang: "en", options: {}, preferredSets: [] };
        catalogueHas({ "Gengar": new CatalogueError("server", "HTTP 503", 503), "Mew": new CatalogueError("bad-request", "HTTP 400", 400) });
        const outage: unknown = await pokemonModule.catalogue!.search!("Gengar", context).catch((error: unknown) => error);
        expect(outage).toBeInstanceOf(CatalogueUnavailable);
        expect((outage as CatalogueUnavailable).message).toBe("TCGdex had a problem. Try again later.");
        const other: unknown = await pokemonModule.catalogue!.search!("Mew", context).catch((error: unknown) => error);
        expect(other).not.toBeInstanceOf(CatalogueUnavailable);
        expect(other).toMatchObject({ kind: "bad-request" });
    });

    it("lists what a card can take by its name: every card the name brings", () => {
        expect(pokemonModule.catalogue!.cardPictures).toBe("name-search");
    });

    it("the closest card for a name that is no card's: the one of that name, else the first the words bring; none when nothing is found or reachable", async () => {
        const context = { lang: "en", options: {}, preferredSets: [] };
        catalogueHas({ "gengar": [card("neo4-6", "Dark Gengar"), card("base3-5", "Gengar")], "Geng": [card("neo4-6", "Dark Gengar"), card("base3-5", "Gengar")] });
        expect((await pokemonModule.catalogue!.closest!("gengar", context))?.ref.id).toBe("base3-5");
        expect((await pokemonModule.catalogue!.closest!("Geng", context))?.ref.id).toBe("neo4-6");
        expect(await pokemonModule.catalogue!.closest!("Xyzzy", context)).toBeNull();
        catalogueHas({ "Gengar": new CatalogueError("network", "down") });
        expect(await pokemonModule.catalogue!.closest!("Gengar", context)).toBeNull();
    });

    it("completes a printing a plain list gave (no category, types or rarity) from the card's own answer, keeping its picture", async () => {
        const context = { lang: "en", options: {}, preferredSets: [] };
        vi.mocked(cardDetail).mockReset();
        catalogueHas({ "Gengar": [card("base3-5", "Gengar", { rarity: undefined, category: undefined, types: undefined, short: true })] });
        const [light] = await pokemonModule.catalogue!.search!("Gengar", context);
        expect(pokemonModule.toCard(light)).toMatchObject({ type_line: undefined, rarity: undefined });

        vi.mocked(cardDetail).mockResolvedValue(card("base3-5", "Gengar", { image: null }));
        const full = await pokemonModule.catalogue!.complete!(light, context);
        expect(vi.mocked(cardDetail).mock.calls[0].slice(0, 2)).toEqual(["base3-5", "en"]);
        expect(full.ref).toEqual(light.ref);
        expect(full.pictures).toEqual(light.pictures);
        expect(pokemonModule.toCard(full)).toMatchObject({ name: "Gengar", set: "base3", number: "5", game: "pokemon", source: "tcgdex", ref: "base3-5", type_line: "Pokemon", colors: ["Psychic"], rarity: "Rare" });

        // A printing that already says them is not asked for again; one whose answer cannot be had is given back as it is
        vi.mocked(cardDetail).mockClear();
        expect(await pokemonModule.catalogue!.complete!(full, context)).toBe(full);
        expect(cardDetail).not.toHaveBeenCalled();
        vi.mocked(cardDetail).mockRejectedValue(new CatalogueError("network", "down"));
        expect(await pokemonModule.catalogue!.complete!(light, context)).toBe(light);
    });
});
