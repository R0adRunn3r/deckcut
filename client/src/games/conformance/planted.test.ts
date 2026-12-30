/**
 * The suite every module passes finds what it is there to find: one mistake at
 * a time is planted in the invented game, and has to be named.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { inventedModule, inventedRecords } from "../invented/smallCatalogue.testutil";
import { buildInvented } from "../invented/records.testutil";
import { addGameForTests } from "../registry";
import type { GameModule, ListReading, PictureSource, Printing } from "../types";
import { leftOutProblem, minRecordsProblem } from "./bulk.testutil";
import { fieldProblems } from "./fields.testutil";
import { letThrough } from "./identity.testutil";
import { countProblems, extractProblems, passedOver, throughRules } from "./lists.testutil";
import { namesShared } from "./names.testutil";
import { pictureProblems } from "./pictures.testutil";
import { missingProofs, type ListSample } from "./setup.testutil";

const { cards, sets } = buildInvented(inventedRecords);
const prints = cards.flatMap((card) => card.printings);
const [source] = inventedModule.sources;
const withSource = (more: Partial<PictureSource>): GameModule => ({ ...inventedModule, sources: [{ ...source, ...more }] });

describe("a mistake in a module's pictures", () => {
    beforeAll(() => addGameForTests(inventedModule));
    const withPictures = (pictures: Printing["pictures"]) => prints.map((print) => (print.name === "Net Caster" ? { ...print, pictures } : print));

    it("is not found where there is none", () => {
        expect(pictureProblems(inventedModule, prints)).toEqual([]);
    });

    it.each<[what: string, pictures: Printing["pictures"], problem: RegExp]>([
        ["a card with no picture", undefined, /^Net Caster \(HB1-017\) has no picture \(full, face 0\)$/],
        ["one at a host the source does not name", [{ full: "https://elsewhere.example/cards/HB1-017.webp" }], /elsewhere\.example is not among the source's hosts/],
        ["one at an http address", [{ full: "http://pictures.lantern-tide.example/cards/HB1-017.webp" }], /not an https address/],
        ["one no relay rule takes", [{ full: "https://pictures.lantern-tide.example/cards/HB1-017.svg" }], /no relay rule for pictures takes/],
    ])("%s, on one printing among all", (_what, pictures, problem) => {
        const found = pictureProblems(inventedModule, withPictures(pictures));
        expect(found).toEqual(expect.arrayContaining([expect.stringMatching(problem)]));
        expect(found.every((text) => text.startsWith("Net Caster"))).toBe(true);
    });

    it("a second face with no picture", () => {
        const oneSided = prints.map((print) => ({ ...print, pictures: print.pictures?.slice(0, 1) }));
        expect(pictureProblems(inventedModule, oneSided)).toContain("Keeper of the Lamp (HB1-020) has no picture (full, face 1)");
    });
});

describe("a relay rule wider than the pictures", () => {
    const address = "https://pictures.lantern-tide.example/cards/HB1-012.webp";
    const withPath = (path: string, query?: Record<string, string>) => ({ relay: source.relay!.map((rule) => ({ ...rule, path, query })) });

    it("takes nothing beside them when it is as narrow as it can be", () => {
        for (const one of [address, `${address}?1709690747`, ...source.alternatives!(address)]) expect(letThrough(source, one), one).toEqual([]);
    });

    it.each<[what: string, rule: ReturnType<typeof withPath>, let_: string]>([
        ["everything", withPath("^/.+$"), "https://pictures.lantern-tide.example/cards/another/HB1-012.webp"],
        ["any folder", withPath("^/cards/.+\\.webp$"), "https://pictures.lantern-tide.example/cards/another/HB1-012.webp"],
        ["any file", withPath("^/cards/[^/]+$"), "https://pictures.lantern-tide.example/cards/HB1-012.html"],
        ["any query", withPath("^/cards/[A-Z0-9-]+\\.webp$", { another: "^.*$" }), "https://pictures.lantern-tide.example/cards/HB1-012.webp?another=1"],
    ])("lets %s through", (_what, rule, near) => {
        expect(letThrough(rule, address)).toContain(near);
    });
});

describe("a filter or a sort that reads what no card has", () => {
    it("is not found where there is none", () => {
        expect(fieldProblems(inventedModule, prints, sets)).toEqual([]);
    });

    it("is named, on the page and in the window", () => {
        const chips = { label: "X", control: "chips", options: "from-results" } as const;
        const module: GameModule = {
            ...withSource({ filters: [{ ...chips, id: "finish", field: "finnish" }], sorts: [{ id: "released", label: "X", field: "released", firstDirection: "desc" }] }),
            pageFilters: [{ ...chips, id: "inventedType", field: "tpye" }, { ...chips, id: "categories", field: "category" }],
            pageSorts: [...inventedModule.pageSorts, { id: "cost", label: "X", field: "kost", firstDirection: "asc" }],
        };
        expect(fieldProblems(module, prints, sets)).toEqual([
            "the page's filter \"inventedType\" goes by \"tpye\", which no printing has",
            "the page's sort \"cost\" goes by \"kost\", which no printing has",
            "the window's filter \"finish\" goes by \"finnish\", which no printing has",
            "the window's sort \"released\" goes by \"released\", which no printing has",
        ]);
        expect(fieldProblems(module, prints, sets.map((set) => ({ ...set, released: "2026-01-01" })))).toHaveLength(3);
    });

    it("is found when the card's fields leave out what the printings have", () => {
        const module: GameModule = { ...inventedModule, toCard: (print) => ({ ...inventedModule.toCard(print), attributes: undefined }) };
        expect(fieldProblems(module, prints, sets)).toHaveLength(3);
    });
});

describe("a rule that reduces a site's page", () => {
    const address = "https://pages.lantern-tide.example/deck/7";
    const page = "<html><script>var deck = 'HB1-001*3;HB1-020';</script></html>";
    const importer = (extract: Record<string, string>) => ({
        id: "tidepages", relay: [{ host: "pages.lantern-tide.example", path: "^/deck/\\d+$", gives: "text" as const, keep: { minutes: 10 }, maxBytes: 200_000, extract }],
    });

    it("gives the importer what it finds on the page, as the relay does, never the page", () => {
        const good = importer({ deck: "var deck = '([^']*)'" });
        expect(extractProblems(good, [{ address, page }])).toEqual([]);
        expect(throughRules(good, address, page)).toBe("{\"deck\":\"HB1-001*3;HB1-020\"}");
        // An answer that is not reduced is given as it is
        expect(throughRules({}, address, page)).toBe(page);
    });

    it("that finds nothing is named, also beside one that does", () => {
        const never = importer({ deck: "var deck = '([^']*)'", side: "^never on any page (x)$" });
        expect(extractProblems(never, [{ address, page }])).toEqual(["tidepages: \"side\" (^never on any page (x)$) is on no recorded page of pages.lantern-tide.example"]);
        expect(() => throughRules(importer({ side: "^never on any page (x)$" }), address, page)).toThrow();
    });
});

describe("names that cards share, where a setup gives none", () => {
    const one = (name: string, more: Partial<(typeof cards)[number]> = {}) => ({ name, printings: prints.slice(0, 1), ...more });

    it("are none where every name is one card's", () => {
        expect(namesShared([one("Harbor Watch"), one("Old Lighthouse", { aliases: ["Lighthouse", { text: "Vieux phare", lang: "fr" }] })])).toEqual([]);
    });

    it("are named: a name in two spellings, another name, a shared name of one card alone", () => {
        expect(namesShared([one("Harbor Watch"), one("Harbor-Watch!")])).toEqual(["Harbor Watch / Harbor-Watch!"]);
        expect(namesShared([one("Harbor Watch"), one("Old Lighthouse", { aliases: ["harbor watch"] })])).toEqual(["Harbor Watch / Old Lighthouse"]);
        expect(namesShared([one("Harbor Watch (red)", { shared: "Harbor Watch" })])).toEqual(["Harbor Watch"]);
        expect(namesShared(cards)).not.toEqual([]);
    });
});

describe("what a setup has to say", () => {
    it("a line with a shared name, when nothing but that line can show that there is one", () => {
        const live: GameModule = { ...inventedModule, catalogue: { ...inventedModule.catalogue!, bulk: undefined } };
        expect(missingProofs({ module: live, folder: "" })).toContain("names that several cards share: sharedName");
        expect(missingProofs({ module: inventedModule, folder: "" }).join()).not.toContain("sharedName");
    });

    it("the short forms of the game's name, or that there are none", () => {
        const { knownAs: _left, ...silent } = inventedModule;
        expect(missingProofs({ module: silent, folder: "" })).toEqual(expect.arrayContaining([expect.stringContaining("knownAs")]));
        expect(missingProofs({ module: { ...inventedModule, knownAs: [] }, folder: "" }).join()).not.toContain("knownAs");
    });

    it("how the addresses of two faces are told apart", () => {
        expect(missingProofs({ module: withSource({ isSecondFace: undefined }), folder: "" })).toContain("two-faced cards: isSecondFace, of the source lanternindex");
        expect(missingProofs({ module: inventedModule, folder: "" }).join()).not.toContain("isSecondFace");
    });

    it("how many records there are, with a fewest that is a little under it", () => {
        expect(minRecordsProblem(5_400, { allRecords: 5_662, records: 488 })).toBeNull();
        expect(minRecordsProblem(1, { allRecords: 5_662, records: 488 })).toMatch(/at least 4530/);
        expect(minRecordsProblem(6_000, { allRecords: 5_662, records: 488 })).toMatch(/every copy would be refused/);
        expect(minRecordsProblem(400, { allRecords: 400, records: 488 })).toMatch(/the count of the whole catalogue/);
    });

    it("how many things of the files are left out, when read counts them, and that they are few", () => {
        const allRecords = 5_662;
        expect(leftOutProblem(undefined, { allRecords })).toBeNull();
        expect(leftOutProblem(4, { allRecords, leftOut: { files: 4, all: 160 } })).toBeNull();
        expect(leftOutProblem(0, { allRecords, leftOut: { files: 0, all: 0 } })).toBeNull();
        expect(leftOutProblem(undefined, { allRecords, leftOut: { files: 4, all: 160 } })).toMatch(/does not count/);
        expect(leftOutProblem(4, { allRecords })).toMatch(/read leaves out 4: leftOut says/);
        expect(leftOutProblem(5, { allRecords, leftOut: { files: 4, all: 160 } })).toMatch(/leaves out 5 of these files, and leftOut.files is 4/);
        expect(leftOutProblem(4, { allRecords, leftOut: { files: 4, all: 3 } })).toMatch(/the count of the whole catalogue/);
        expect(leftOutProblem(4, { allRecords, leftOut: { files: 4, all: 2_000 } })).toMatch(/at most 1132 can be exceptions/);
    });
});

describe("a line passed over that nobody meant to be", () => {
    const text = "A deck of mine\nLeader: Keeper of the Lamp\n\nCrew (6)\n3x Harbor Watch (red)\n\nPlaces\n1x Old Lighthouse\nMade with Tide Decks";
    const sample: ListSample = { format: "Quantity and name", text, entries: 3, copies: 5, includes: [], leftOut: ["A deck of mine"], headings: 2, noise: ["Made with Tide Decks"] };
    const reading = inventedModule.list!.read(text);

    it("is not found where every line is accounted for", () => {
        expect(passedOver(text, reading)).toEqual(["Crew (6)", "Places", "Made with Tide Decks"]);
        expect(countProblems(sample, reading)).toEqual([]);
    });

    it("is named when a card's line is swallowed as noise or as a heading", () => {
        const swallowed: ListReading = { ...reading, lines: reading.lines.filter((line) => line.name !== "Old Lighthouse") };
        expect(countProblems({ ...sample, entries: 2, copies: 4 }, swallowed).join()).toContain("\"1x Old Lighthouse\"");
        expect(countProblems({ ...sample, headings: undefined, noise: undefined }, reading)).toHaveLength(1);
        expect(countProblems({ ...sample, headings: 1, noise: ["Made with Tide Decks", "by somebody"] }, reading)).toEqual(["said to be noise, and is not passed over: \"by somebody\""]);
    });

    it.each<[what: string, text: string, lines: string[], leftOut: string[], over: string[]]>([
        ["entries on one line", "Deck: 3 | 3 Snatch red | 2 Sink Below | Total 5", ["3 Snatch red", "2 Sink Below"], [], ["Deck: 3 |", "| Total 5"]],
        ["an entry over two lines", "Rank\n1x\nHarbor  Watch\n2x\nGull", ["1x Harbor Watch", "2x Gull"], [], ["Rank"]],
        ["a heading that begins like the card under it", "Gull tokens\nGull\nGull", ["Gull", "Gull"], [], ["Gull tokens"]],
        ["lines left out among the cards", "by me\n1 Gull\nby you\n1 Crab\nThe end", ["1 Gull", "1 Crab"], ["by me", "by you"], ["The end"]],
    ])("is told from the cards in %s", (_what, written, raws, leftOut, over) => {
        expect(passedOver(written, { lines: raws.map((raw) => ({ raw, asked: raw, name: raw, quantity: 1 })), leftOut })).toEqual(over);
    });
});
