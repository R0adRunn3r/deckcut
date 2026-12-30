import { describe, it, expect } from "vitest";
import { parseDeckList, parseLineToIntent } from "@/helpers/importParsers";
import { isScryfallLanguage } from "@/data/scryfall/languages";
import { DEFAULT_GAME, gameModule } from "@/games/registry";

/** The formats the help shows for the default game: its module's */
const DECKLIST_FORMATS = gameModule(DEFAULT_GAME).list!.formats;

/** What each example in the help must parse to. */
const EXPECTED: Record<string, Record<string, unknown>> = {
    "4 Lightning Bolt": { name: "Lightning Bolt", quantity: 4 },
    "4x Lightning Bolt": { name: "Lightning Bolt", quantity: 4 },
    "Sol Ring (C21) 263": { name: "Sol Ring", set: "c21", number: "263" },
    "Sol Ring [C21] {263}": { name: "Sol Ring", set: "c21", number: "263" },
    "t:Treasure": { name: "Treasure", isToken: true },
    "Sol Ring lang:fr": { name: "Sol Ring", language: "fr" },
    "Sol Ring (C21) 263 l:ja": { name: "Sol Ring", set: "c21", number: "263", language: "ja" },
};

describe("decklist help", () => {
    const examples = DECKLIST_FORMATS.flatMap((f) => f.examples);

    it("has an expectation for every example it shows", () => {
        expect([...examples].sort()).toEqual(Object.keys(EXPECTED).sort());
    });

    it.each(examples)("parses %s as the help says", (example) => {
        expect(parseLineToIntent(example)).toEqual(expect.objectContaining(EXPECTED[example]));
    });

    it("documents the other spellings of the language tag, which parse the same way", () => {
        for (const line of ["Sol Ring language:fr", "Sol Ring l:fr", "Sol Ring lang:fr"]) {
            expect(parseLineToIntent(line)).toEqual(expect.objectContaining({ name: "Sol Ring", language: "fr" }));
        }
        expect(isScryfallLanguage("fr")).toBe(true);
        expect(isScryfallLanguage("ja")).toBe(true);
    });

    it("parses the whole help as one decklist", () => {
        const intents = parseDeckList(examples.join("\n"));
        expect(intents).toHaveLength(examples.length);
    });
});
