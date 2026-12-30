import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import type { BulkRules, Catalogue, ListLine, PictureSourceInfo, Printing, Resolution, ResolveContext } from "../types";
import { bulkCardFields, bulkCatalogue, type BulkCatalogueOptions, type CatalogueCard } from "./bulkCatalogue";
import { CatalogueUnavailable } from "./failures";
import { inPageForTests, setBulkRunnerForTests } from "./openBulk";

const GAME = "test-game";
const picture = (id: string) => `https://pictures.example.test/${id}.webp`;

const source = {
    id: "test-index", name: "Test Index", hosts: ["pictures.example.test"], owns: (id) => id.startsWith("https://pictures.example.test/"),
    // An address may end in when the file was made: the same picture
    pictureId: (url) => url.replace(/\?.*$/, ""),
} as Partial<PictureSourceInfo> as PictureSourceInfo;

const print = (name: string, id: string, extra: Partial<Printing> = {}): Printing => {
    const [set, number] = id.split("-");
    return { ref: { game: GAME, source: source.id, id }, name, set, number, lang: "en", pictures: [{ full: picture(id) }], attributes: {}, ...extra };
};
const card = (name: string, ids: string[], extra: Partial<CatalogueCard> = {}, onPrints: Partial<Printing> = {}): CatalogueCard => ({
    name, printings: ids.map((id) => print(name, id, onPrints)), ...extra,
});

const FRENCH: Record<string, string> = { "Night Market": "Marché de nuit", "Quiet Reader": "Lecteur", "Loud Reader": "Lecteur", "Sun Temple": "Temple" };

const CARDS: CatalogueCard[] = [
    card("Snatch (red)", ["AAA-1", "BBB-1"], { shared: "Snatch" }, { variant: "red" }),
    card("Snatch (yellow)", ["AAA-2"], { shared: "Snatch" }, { variant: "yellow" }),
    card("Snatch (blue)", ["AAA-3"], { shared: "Snatch" }, { variant: "blue" }),
    card("Enlightened Strike (red)", ["AAA-4"], { shared: "Enlightened Strike" }, { variant: "red" }),
    // The name alone is one card's own, a token, and shared by others
    card("Hyper Driver", ["AAA-5"], { shared: "Hyper Driver" }, { attributes: { type: "Token", token: true } }),
    card("Hyper Driver (red)", ["AAA-6"], { shared: "Hyper Driver" }, { variant: "red" }),
    card("Rai-Mei", ["CCC-1"]),
    card("Raimei", ["CCC-2"]),
    card("Night Market", ["DDD-1", "DDD-1A", "EEE-9"], { aliases: [{ text: FRENCH["Night Market"], lang: "fr" }, "The Bazaar"], codes: ["XX-EN001"], makes: ["Gull"] }),
    // One name in French, two in English
    card("Quiet Reader", ["DDD-2"], { codes: ["XX-EN002"], aliases: [{ text: "Lecteur", lang: "fr" }] }),
    card("Loud Reader", ["DDD-3"], { codes: ["XX-EN002"], aliases: [{ text: "Lecteur", lang: "fr" }] }),
    card("Sun Temple", ["DDD-4"], { codes: ["95"], aliases: [{ text: "Temple", lang: "fr" }, { text: "Temple", lang: "it" }] }),
    // Two versions with one set and number, and a number that two cards have
    { name: "Mask of Two", printings: [print("Mask of Two", "MST-95"), print("Mask of Two", "MST-95-MV", { set: "MST", number: "95", pictures: [{ full: picture("MV") }, { full: picture("MV_BACK") }] })] },
    { name: "Tuffnut", printings: [print("Tuffnut", "HER-1"), print("Tuffnut", "HER-146T", { number: "146" })] },
    { name: "Kassai", printings: [print("Kassai", "HER-146K", { number: "146" })] },
    card("Gull", ["TOK-1"], {}, { attributes: { type: "Token", token: true } }),
    // True twins: nothing tells them apart
    card("Twin", ["TWN-1"]),
    card("Twin", ["TWN-2"]),
    card("???", ["QQQ-1"]),
    card("Burn Up // Shock (red)", ["DUO-1"], { shared: "Burn Up // Shock" }, { variant: "red" }),
];

const rules: BulkRules<number> = {
    game: GAME, shape: 1, version: { fixed: "1" }, addresses: () => ["https://data.example.test/x.json"], bytes: 10,
    read: ([text]) => JSON.parse(text) as number[], isRecord: (record): record is number => typeof record === "number", minRecords: 1, maxBytes: 1_000,
};

const build = vi.fn(() => ({ cards: CARDS, sets: [{ id: "AAA", name: "Set A" }] }));
const make = (extra: Partial<BulkCatalogueOptions<number>> = {}): Catalogue => bulkCatalogue<number>({
    rules, source, build,
    line: (text) => {
        const variant = /\s*\((red|yellow|blue|purple)\)$/.exec(text)?.[1];
        const name = text.replace(/\s*\((red|yellow|blue|purple)\)$/, "");
        return name ? { name, ...(variant ? { variant } : {}) } : null;
    },
    narrow: (line, among) => (line.variant ? among.filter((one) => one.printings[0].variant === line.variant) : among),
    offers: (line, names) => (line.name ? names.containing(line.name, 50).filter((one) => one.name.toLowerCase().split(" // ").includes(line.name.toLowerCase())) : []),
    inLanguage: (one, lang) => (lang === "fr" && FRENCH[one.name] ? { ...one, name: FRENCH[one.name], lang } : one),
    tokens: true,
    ...extra,
});

const context = (extra: Partial<ResolveContext> = {}): ResolveContext => ({ lang: "en", options: {}, preferredSets: [], ...extra });
const line = (extra: Partial<ListLine>): ListLine => ({ raw: "x", quantity: 1, name: "", ...extra });
const short = (result: Resolution) => (result.status === "found" ? { found: result.print.ref.id, ...(result.readAs ? { readAs: result.readAs } : {}), ...(result.printingNotFound ? { printingNotFound: true } : {}) }
    : result.status === "ambiguous" ? { [result.why]: result.candidates.map((one) => one.ref.id) } : { [result.status]: result.reason.kind });

let catalogue: Catalogue;
const ask = async (extra: Partial<ListLine>, ctx: Partial<ResolveContext> = {}): Promise<Resolution> => {
    const results: Resolution[] = [];
    for await (const result of catalogue.resolve([line(extra)], context(ctx))) results.push(result);
    expect(results).toHaveLength(1);
    return results[0];
};

beforeEach(async () => {
    await Promise.all([db.catalogues.clear(), db.catalogueParts.clear()]);
    setBulkRunnerForTests(inPageForTests);
    vi.mocked(fetch).mockReset();
    vi.mocked(fetch).mockImplementation(async () => new Response("[1]", { headers: { "Content-Type": "application/json" } }));
    build.mockClear();
    catalogue = make();
});
afterEach(() => setBulkRunnerForTests());

describe("a line", () => {
    it.each<[what: string, line: Partial<ListLine>, answer: object]>([
        // By what points at one printing
        ["a picture is its printing, whatever the card is called now", { name: "Rai-Mei", set: "MST", number: "95", picture: picture("MV") }, { found: "MST-95-MV" }],
        ["a picture is the same with another time on it", { name: "Mask of Two", picture: `${picture("MV")}?123` }, { found: "MST-95-MV" }],
        ["a picture of the other side is its printing's", { picture: picture("MV_BACK") }, { found: "MST-95-MV" }],
        ["a picture nobody has says nothing", { name: "Raimei", picture: picture("nothing") }, { found: "CCC-2" }],
        ["an id is its printing, in any case", { ref: "bbb-1" }, { found: "BBB-1" }],
        ["an id comes before a number", { ref: "BBB-1", set: "AAA", number: "2" }, { found: "BBB-1" }],
        ["a code is its card", { ref: "xx-en001" }, { found: "DDD-1" }],
        ["a code given as a number too", { number: "XX-EN001" }, { found: "DDD-1" }],
        ["an id nobody has leaves it to the name, and it is told", { ref: "ZZZ-1", name: "Raimei" }, { found: "CCC-2", printingNotFound: true }],
        ["an id nobody has leaves it to the number, and it is told", { ref: "AAA-2_p99", set: "AAA", number: "2" }, { found: "AAA-2", printingNotFound: true }],
        ["an id that is only the set and number is not told", { ref: "HER146", set: "HER", number: "146", name: "Tuffnut" }, { found: "HER-146T" }],
        ["nor with its zeros left out, or put in", { ref: "MST-0095", set: "MST", number: "95" }, { found: "MST-95" }],
        ["an id nobody has, of a name several cards share, asks", { ref: "ZZZ-1", name: "Snatch" }, { "same-name": ["AAA-1", "AAA-2", "AAA-3"] }],
        ["an id nobody has, and a slip in the name: both are told", { ref: "ZZZ-1", name: "Night Makret" }, { found: "DDD-1", readAs: "Night Market", printingNotFound: true }],
        ["a set and number are their printing, in any case", { set: "aaa", number: "2" }, { found: "AAA-2" }],
        ["a set and number that two versions have are the usual one", { set: "MST", number: "95" }, { found: "MST-95" }],
        ["a set and number that two cards have ask, with both", { set: "HER", number: "146" }, { "same-number": ["HER-146T", "HER-146K"] }],
        ["a number alone that two cards have asks too", { number: "146" }, { "same-number": ["HER-146T", "HER-146K"] }],
        ["a number alone that cards of several sets have asks, each with its printing of that number", { number: "2" }, { "same-number": ["AAA-2", "CCC-2", "DDD-2", "TWN-2"] }],
        ["a code that two cards have asks, given as an id", { ref: "xx-en002" }, { "same-number": ["DDD-2", "DDD-3"] }],
        ["a code that two cards have asks, given as a number", { number: "XX-EN002" }, { "same-number": ["DDD-2", "DDD-3"] }],
        ["a code that two cards have is the named card's", { ref: "XX-EN002", name: "Loud Reader" }, { found: "DDD-3" }],
        ["a code of two cards, with a name they share", { ref: "XX-EN002", name: "Lecteur" }, { "same-number": ["DDD-2", "DDD-3"] }],
        ["a code of two cards, and the name of another", { ref: "XX-EN002", name: "Raimei" }, { "none-exact": ["DDD-2", "DDD-3", "CCC-2"] }],
        ["a number of one card that is a code of another asks", { number: "95" }, { "same-number": ["MST-95", "DDD-4"] }],
        ["a set and number that two cards have are the named card's", { set: "HER", number: "146", name: "Tuffnut" }, { found: "HER-146T" }],
        ["a number nobody has leaves it to the name, and it is told", { set: "CCC", number: "9", name: "Raimei" }, { found: "CCC-2", printingNotFound: true }],
        ["so does a number without a set", { number: "9999", name: "Raimei" }, { found: "CCC-2", printingNotFound: true }],
        // By name
        ["a telling name is its card, by its usual printing", { name: "Snatch (red)" }, { found: "AAA-1" }],
        ["a card's whole name that others share asks, that card first", { name: "hyper driver" }, { "same-name": ["AAA-5", "AAA-6"] }],
        ["unless the line asks for a token", { name: "Hyper Driver", token: true }, { found: "AAA-5" }],
        ["or gives its number", { name: "Hyper Driver", ref: "AAA-5" }, { found: "AAA-5" }],
        ["unless the line says which of them", { name: "Hyper Driver", variant: "red" }, { found: "AAA-6" }],
        ["a shared name asks", { name: "Snatch" }, { "same-name": ["AAA-1", "AAA-2", "AAA-3"] }],
        ["a shared name that one card has today is that card", { name: "Enlightened Strike" }, { found: "AAA-4" }],
        ["a shared name with what tells it apart is that card", { name: "Snatch", variant: "blue" }, { found: "AAA-3" }],
        ["another name is its card", { name: "the bazaar" }, { found: "DDD-1" }],
        ["a name as it is written comes before one with its letters", { name: "Raimei" }, { found: "CCC-2" }],
        ["the letters alone find it", { name: "NightMarket" }, { found: "DDD-1" }],
        ["the letters of two names ask", { name: "Rai Mei" }, { "same-name": ["CCC-1", "CCC-2"] }],
        ["a slip is corrected, and told", { name: "Night Makret" }, { found: "DDD-1", readAs: "Night Market" }],
        ["a slip in a shared name, told by what the card is", { name: "Enlightend Strike", variant: "red" }, { found: "AAA-4", readAs: "Enlightened Strike (red)" }],
        ["a slip in a short name is not", { name: "Snatc" }, { "not-found": "not-found" }],
        ["two cards with nothing to tell them apart ask", { name: "Twin" }, { "same-name": ["TWN-1", "TWN-2"] }],
        ["a name of signs alone", { name: "???" }, { found: "QQQ-1" }],
        // Together
        ["a number and its card's name agree", { set: "BBB", number: "1", name: "Snatch (red)" }, { found: "BBB-1" }],
        ["a number and a name its card shares agree", { set: "AAA", number: "3", name: "Snatch" }, { found: "AAA-3" }],
        ["a number with a name nobody has is the number's (a language we do not have)", { set: "AAA", number: "3", name: "Schnappen" }, { found: "AAA-3" }],
        ["a number and the name of another card ask, with both", { set: "CCC", number: "1", name: "Snatch", variant: "red" }, { "none-exact": ["CCC-1", "AAA-1"] }],
        ["a number and a name several others share ask, with all", { set: "CCC", number: "1", name: "Snatch" }, { "none-exact": ["CCC-1", "AAA-1", "AAA-2", "AAA-3"] }],
        ["an id and the name of another card ask, with both", { ref: "DDD-1", name: "Raimei" }, { "none-exact": ["DDD-1", "CCC-2"] }],
        ["a number, and a card of that name in no such variant", { ref: "AAA-2", name: "Snatch", variant: "purple" }, { found: "AAA-2" }],
        ["a number of another card, and a name in no such variant", { ref: "CCC-1", name: "Snatch", variant: "purple" }, { "none-exact": ["CCC-1", "AAA-1", "AAA-2", "AAA-3"] }],
        ["a name in no such variant offers all that have the name", { name: "Snatch", variant: "purple" }, { "none-exact": ["AAA-1", "AAA-2", "AAA-3"] }],
        ["a name nobody has offers what the module says comes near", { name: "Burn Up", variant: "red" }, { "none-exact": ["DUO-1"] }],
        ["and otherwise is not found", { name: "Lightning Bolt" }, { "not-found": "not-found" }],
        ["a number nobody has is not found", { number: "9999" }, { "not-found": "not-found" }],
        // Sets
        ["a set alone chooses among the card's printings", { name: "Snatch (red)", set: "BBB" }, { found: "BBB-1" }],
        ["a set the card is not in says nothing", { name: "Snatch (red)", set: "CCC" }, { found: "AAA-1" }],
    ])("%s", async (_what, asked, answer) => {
        const result = await ask(asked);
        expect(short(result)).toEqual(answer);
    });

    it("of a preferred set gets the printing there, unless it names one", async () => {
        const preferredSets = ["QQQ", "EEE", "BBB"];
        expect(short(await ask({ name: "Night Market" }, { preferredSets }))).toEqual({ found: "EEE-9" });
        expect(short(await ask({ name: "Night Market", set: "DDD" }, { preferredSets }))).toEqual({ found: "DDD-1" });
        expect(short(await ask({ name: "Snatch" }, { preferredSets }))).toEqual({ "same-name": ["BBB-1", "AAA-2", "AAA-3"] });
    });

    it("comes back as the same object, one answer for each, in order", async () => {
        const lines = [line({ name: "Snatch" }), line({ name: "Nobody" }), line({ name: "Raimei" }), line({ name: "Raimei" })];
        const results: Resolution[] = [];
        for await (const result of catalogue.resolve(lines, context())) results.push(result);
        expect(results.map((result) => result.line)).toEqual(lines);
        results.forEach((result, i) => expect(result.line).toBe(lines[i]));
    });

    it("that is not found says so with the source's name", async () => {
        const result = await ask({ name: "Nobody" });
        expect(result).toMatchObject({ status: "not-found", reason: { message: "Card not found at Test Index." } });
    });

    it.each<[what: string, line: Partial<ListLine>, lang: string, answer: [string, string]]>([
        ["found by its name in a language is given in it", { name: "marche de nuit" }, "en", ["Marché de nuit", "fr"]],
        ["found by a name of no language is given in the list's", { name: "The Bazaar" }, "fr", ["Marché de nuit", "fr"]],
        ["found by its own name is given in the list's", { name: "Night Market" }, "fr", ["Marché de nuit", "fr"]],
        ["asks for a language itself", { name: "Night Market", lang: "fr" }, "en", ["Marché de nuit", "fr"]],
        ["asks for another than the name's", { name: "Marché de nuit", lang: "en" }, "fr", ["Night Market", "en"]],
        ["with a number, by the name's language", { name: "Marché de nuit", ref: "EEE-9" }, "en", ["Marché de nuit", "fr"]],
        ["in a language the card does not have", { name: "Raimei", lang: "fr" }, "en", ["Raimei", "en"]],
        ["named the same in two languages, in the list's when it is one of them", { name: "Temple" }, "it", ["Sun Temple", "en"]],
    ])("%s", async (_what, asked, lang, [name, given]) => {
        const result = await ask(asked, { lang });
        expect(result.status === "found" && [result.print.name, result.print.lang]).toEqual([name, given]);
    });

    it("of a name two cards have in one language only asks, with both in it", async () => {
        const result = await ask({ name: "Lecteur" });
        expect(result.status === "ambiguous" && result.candidates.map((one) => [one.ref.id, one.name, one.lang])).toEqual([["DDD-2", "Lecteur", "fr"], ["DDD-3", "Lecteur", "fr"]]);
    });

    it("is unavailable when no copy can be had, every one of them, and nothing when it is told to stop", async () => {
        vi.mocked(fetch).mockRejectedValue(new TypeError("Failed to fetch"));
        const lines = [line({ name: "Snatch" }), line({ name: "Raimei" })];
        const results: Resolution[] = [];
        for await (const result of catalogue.resolve(lines, context())) results.push(result);
        expect(results).toEqual(lines.map((asked) => ({ line: asked, status: "unavailable", reason: { kind: "network", message: "Could not reach Test Index. Check your connection." } })));

        const stopped = new AbortController();
        stopped.abort();
        for await (const result of catalogue.resolve(lines, context({ signal: stopped.signal }))) expect(result).toBeUndefined();
        for (const call of [catalogue.search!("snatch", context()), catalogue.printings("Snatch", context()), catalogue.choices!("Snatch", context()), catalogue.sets!("en"), catalogue.suggest!("sna")]) {
            await expect(call).rejects.toBeInstanceOf(CatalogueUnavailable);
        }
    });

    it("stops in the middle of a list when it is told to", async () => {
        const stop = new AbortController();
        let answered = 0;
        for await (const _ of catalogue.resolve(Array.from({ length: 5 }, () => line({ name: "Raimei" })), context({ signal: stop.signal }))) if (++answered === 2) stop.abort();
        expect(answered).toBe(2);
    });
});

describe("the printings of a card", () => {
    it.each<[what: string, name: string, known: Parameters<Catalogue["printings"]>[2], ids: string[]]>([
        ["by its name", "Night Market", undefined, ["DDD-1", "DDD-1A", "EEE-9"]],
        ["by the letters of its name", "NIGHT-MARKET", {}, ["DDD-1", "DDD-1A", "EEE-9"]],
        ["by its id, whatever it is called now", "My own thing", { ref: "eee-9" }, ["DDD-1", "DDD-1A", "EEE-9"]],
        ["by its id rather than its name", "Snatch", { ref: "AAA-2" }, ["AAA-2"]],
        ["by its set and number, when its name is shared", "Snatch", { set: "AAA", number: "1" }, ["AAA-1", "BBB-1"]],
        ["by its set and number, when nobody has its name", "Élémentaire", { ref: "gone", set: "DDD", number: "1" }, ["DDD-1", "DDD-1A", "EEE-9"]],
        ["by its name, when its set and number are another card's", "Raimei", { set: "DDD", number: "1" }, ["CCC-2"]],
        ["by its name, of the cards that have its set and number", "Kassai", { set: "HER", number: "146" }, ["HER-146K"]],
        ["none for a set and number two cards have, under a name nobody has", "My own thing", { set: "HER", number: "146" }, []],
        ["none for a name several share", "Snatch", undefined, []],
        ["none for a card's whole name that others share, unless its id is known", "Hyper Driver", undefined, []],
        ["by its id, when others share its whole name", "Hyper Driver", { ref: "AAA-5" }, ["AAA-5"]],
        ["none for a name nobody has", "Nobody", { set: "ZZZ", number: "1" }, []],
    ])("%s", async (_what, name, known, ids) => {
        expect((await catalogue.printings(name, context(), known)).map((one) => one.ref.id)).toEqual(ids);
    });

    it("are in the language of the card's name, or the one asked for", async () => {
        const names = async (name: string, lang: string) => [...new Set((await catalogue.printings(name, context({ lang }))).map((one) => one.lang))];
        expect(await names("Marché de nuit", "en")).toEqual(["fr"]);
        expect(await names("Night Market", "fr")).toEqual(["fr"]);
        expect(await names("Night Market", "en")).toEqual(["en"]);
    });
});

describe("choices, search, suggestions, sets, tokens", () => {
    it.each<[asked: string, why: string, ids: string[]]>([
        ["Snatch", "same-name", ["AAA-1", "AAA-2", "AAA-3"]],
        ["Snatch (purple)", "none-exact", ["AAA-1", "AAA-2", "AAA-3"]],
        ["Burn Up", "none-exact", ["DUO-1"]],
        ["Raimei", "same-name", ["CCC-2"]],
        ["Nobody", "same-name", []],
        ["", "same-name", []],
    ])("the cards \"%s\" can stand for", async (asked, why, ids) => {
        const choices = await catalogue.choices!(asked, context());
        expect([choices.why, choices.candidates.map((one) => one.ref.id)]).toEqual([why, ids]);
    });

    it("a search lists each card once, then their other printings, and nothing for one letter", async () => {
        const search = async (query: string) => (await catalogue.search!(query, context())).map((one) => one.ref.id);
        expect(await search("snatch")).toEqual(["AAA-1", "AAA-2", "AAA-3", "BBB-1"]);
        expect(await search("market night")).toEqual(["DDD-1", "DDD-1A", "EEE-9"]);
        expect(await search("bazaar")).toEqual(["DDD-1", "DDD-1A", "EEE-9"]);
        expect(await search("s")).toEqual([]);
        expect(await search(" ")).toEqual([]);
        expect(await search("nobody")).toEqual([]);
    });

    it("a search ends at 400 printings, with no card crowded out by another's printings", async () => {
        const many = Array.from({ length: 300 }, (_, i) => card(`Dragon ${i}`, [`D-${i}a`, `D-${i}b`]));
        build.mockReturnValueOnce({ cards: many, sets: [] });
        const found = await catalogue.search!("dragon", context());
        expect(found).toHaveLength(400);
        expect(new Set(found.map((one) => one.name)).size).toBe(300);
    });

    it("suggests names, and lists the sets", async () => {
        expect(await catalogue.suggest!("sna")).toEqual(["Snatch (red)", "Snatch", "Snatch (yellow)", "Snatch (blue)"]);
        expect(await catalogue.suggest!("mar")).toEqual(["Marché de nuit"]);
        expect(await catalogue.suggest!(" ")).toEqual([]);
        expect(await catalogue.sets!("en")).toEqual([{ id: "AAA", name: "Set A" }]);
    });

    it("gives the id of a printing with a set and number, the usual one of several, once the records are there", async () => {
        expect(catalogue.printingId("MST", "95")).toBe("MST/95");
        await catalogue.sets!("en");
        expect(catalogue.printingId("mst", "95")).toBe("MST-95");
        expect(catalogue.printingId("ZZZ", "1")).toBe("ZZZ/1");
    });

    it("names the tokens cards make, under the name each was asked with", async () => {
        const asked = [{ name: "Marché de nuit" }, { name: "Raimei" }, { name: "Nobody" }, { name: "My own", set: "DDD", number: "1" }];
        const gull = [{ name: "Gull", type_line: "Token" }];
        expect(await catalogue.tokens!(asked)).toEqual([{ name: "Marché de nuit", token_parts: gull }, { name: "Raimei", token_parts: [] }, { name: "My own", token_parts: gull }]);
        expect(await catalogue.related!(asked)).toEqual([{ raw: "Gull", asked: "Gull", quantity: 1, name: "Gull", token: true }]);
        const without = make({ tokens: undefined });
        expect([without.tokens, without.related]).toEqual([undefined, undefined]);
    });

    it("leaves out what would guess or ask live", () => {
        for (const member of ["closest", "cardData", "identify", "enrich", "resolveList", "complete", "unfinished", "cardPictures"] as const) expect(catalogue[member], member).toBeUndefined();
        expect(catalogue).toMatchObject({ sharedNames: "ask", offline: "whole-catalogue" });
    });

    it("knows its cards again from the copy on this device, and asks nobody for one", async () => {
        await catalogue.recall!();
        expect(build).not.toHaveBeenCalled();
        expect(fetch).not.toHaveBeenCalled();
        await catalogue.sets!("en");
        // The page was opened again: nothing of the catalogue is in memory
        const again = make();
        expect(again.printingId("MST", "95")).toBe("MST/95");
        vi.mocked(fetch).mockClear();
        await again.recall!();
        expect(again.printingId("MST", "95")).toBe("MST-95");
        expect(build).toHaveBeenCalledTimes(2);
        await again.recall!();
        expect(build).toHaveBeenCalledTimes(2);
        expect(fetch).not.toHaveBeenCalled();
    });

    it("builds its cards once for a copy, and again when it was forgotten", async () => {
        await Promise.all([catalogue.search!("snatch", context()), catalogue.sets!("en")]);
        await ask({ name: "Raimei" });
        expect(build).toHaveBeenCalledTimes(1);
        await catalogue.forget!();
        expect(await db.catalogues.count()).toBe(0);
        await ask({ name: "Raimei" });
        expect(build).toHaveBeenCalledTimes(2);
        expect(fetch).toHaveBeenCalledTimes(2);
    });
});

describe("the fields of a card", () => {
    it("come from the printing", () => {
        const fields = bulkCardFields(print("Snatch (red)", "AAA-1", { variant: "Rainbow foil", rarity: "rare", attributes: { type: "Action", cost: 0, text: undefined, classes: ["Ninja"] } }), [{ name: "Gull" }]);
        expect(fields).toEqual({
            name: "Snatch (red)", set: "AAA", number: "1", lang: "en", rarity: "rare", type_line: "Action", ref: "AAA-1", variant: "Rainbow foil", game: GAME, source: "test-index",
            token_parts: [{ name: "Gull" }], needs_token: true, attributes: { type: "Action", cost: 0, classes: ["Ninja"] },
        });
        expect(Object.keys(fields.attributes!)).toEqual(["type", "cost", "classes"]);
    });

    it("of a token say so, and no more is said of tokens than is known", () => {
        const fields = bulkCardFields(print("Gull", "TOK-1", { attributes: { type: "Token", token: true } }));
        expect(fields.isToken).toBe(true);
        expect("token_parts" in fields || "needs_token" in fields).toBe(false);
        expect("isToken" in bulkCardFields(print("X", "A-1"))).toBe(false);
    });
});
