/**
 * The first game's lists read through its module are the entries the import
 * has always made of them (helpers/importParsers.ts), line for line.
 */
import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { buildDecklist } from "@/helpers/decklistHelper";
import { parseDeckList, toIntent } from "@/helpers/importParsers";
import type { CardOption } from "../../../../shared/types";
import { gameFolder } from "../recordedAnswers.testutil";
import { exampleLines } from "../conformance/setup.testutil";
import { mtgModule } from "./index";

const list = mtgModule.list!;
const sixty = fs.readFileSync(path.join(gameFolder("mtg"), "fixtures", "sixty-lines.txt"), "utf-8");

const PASTES: [what: string, text: string][] = [
    ["sixty ordinary lines", sixty],
    ["every example of the list box and its help", exampleLines(mtgModule).join("\n")],
    ["quantities, blank lines and Windows line ends", "4 Sol Ring\r\n\r\n2x Lightning Bolt\r\n10 Mountain\r\n0 Shock\r\n  3   Opt  \r\n"],
    ["set and number in each form", "Sol Ring [LEA] {123}\n1 Sol Ring (C21) 263\n4 Sol Ring [2xm] {1}\nSol Ring set:c21 num:263\nSol Ring s:c21 cn:263\nSol Ring {263}\nSol Ring (C21)\nBrazen Borrower (ELD) 39a\nPlains (SLD) 1-2"],
    ["languages", "Sol Ring lang:fr\nSol Ring language:de\nSol Ring l:JA\nSol Ring   lang:zhs  \n4x Sol Ring (C21) 263 lang:it\n2 Sol Ring [C21] {263} l:fr\nSol Ring lang:ja (C21) 263\nSol Ring lang:xx"],
    ["tokens", "t:Goblin\nt:Treasure lang:fr\nt:\"Human Soldier\" l:de\nt:human_soldier lang:it\n3 t:token Clue"],
    ["pictures asked for by file id", "Sol Ring [mpc:12345]\n2 Island [mpc:1AbCdEfGhIjKlMnOpQrStUvWxYz012345]"],
    ["sections", "Commander\n1 Krenko, Mob Boss\n\nDeck\n4 Lightning Bolt\n// Sideboard\n2 Duress\nMaybeboard:\n1 Opt\nSIDE\n1 Shock\nTokens\n2 Goblin\nMAIN\n1 Mountain"],
    ["tails left by list sites", "1 Sol Ring ^Tag,#ff0000^\n1 Sol Ring [Ramp]\n1 Sol Ring (C21) 263 *F*\n1 Sol Ring (PLST) C21-263 \u2605\n1x Sol Ring (c21) 263 [Artifact] ^Have,#37d67a^"],
    ["what is no card at all", "About\nName My Deck\nhttps://example.org/decks/1\n[only this]\n???\n{12}\nCreatures (20)"],
    ["every line and list of the reader's own tests", [
        "4x Sol Ring", "Sol Ring [LEA] {123}", "t:Goblin", "1 Sol Ring (C21) 263", "Sol Ring lang:fr", "Sol Ring language:de", "Sol Ring l:JA", "Sol Ring   lang:zhs  ",
        "4x Sol Ring (C21) 263 lang:it", "2 Sol Ring [C21] {263} l:fr", "Sol Ring lang:ja (C21) 263", "t:Treasure lang:fr", "t:\"Human Soldier\" l:de", "t:human_soldier lang:it",
        "Sol Ring lang:xx", "Sol Ring", "Circle of Protection: Red", "Sol Ring [mpc:12345]",
        "4 Sol Ring\n2 Lightning Bolt\n1 Mountain", "4 Sol Ring\n\n2 Lightning Bolt\n\n", "4 Sol Ring\r\n2 Lightning Bolt\r\n", "4 Sol Ring [2xm] {1}\n1 Black Lotus [lea] {232}",
    ].join("\n")],
    ["a name with a colon, a comma, a number, two faces", "Circle of Protection: Red\nBorrowing 100,000 Arrows\n1 Fire // Ice\n1996 World Champion"],
];

describe("the first game's lists", () => {
    for (const [what, text] of PASTES) {
        it(`read as they always have: ${what}`, () => {
            const { lines, leftOut } = list.read(text);
            const always = parseDeckList(text);
            expect(always.length).toBeGreaterThan(0);
            expect(lines.map(toIntent).map(({ line: _line, ...entry }) => entry)).toStrictEqual(always);
            expect(leftOut).toEqual([]);
        });
    }

    it.each([
        // A set's code of six signs, and numbers with a star or a dagger, which are printings of their own
        ["1x Swamp (pmps08) 1", { name: "Swamp", set: "pmps08", number: "1" }],
        ["1x Sol Ring (plst) C21-263", { name: "Sol Ring", set: "plst", number: "C21-263" }],
        ["1x Plains (p02) 12★", { name: "Plains", set: "p02", number: "12★" }],
        ["1x Plains (p02) 12a★", { name: "Plains", set: "p02", number: "12a★" }],
        ["1x Plains (arn) 12†", { name: "Plains", set: "arn", number: "12†" }],
        // A star after a space says foil, and words in brackets are no set
        ["1x Sol Ring (c21) 263 ★", { name: "Sol Ring", set: "c21", number: "263" }],
        ["1x Sol Ring ★", { name: "Sol Ring" }],
        ["1x Sol Ring (Borderless)", { name: "Sol Ring (Borderless)" }],
    ])("a printing as it is written: \"%s\"", (text, expected) => {
        const [{ name, set, number }] = list.read(text).lines;
        expect({ name, set, number }).toEqual({ set: undefined, number: undefined, ...expected });
    });

    it("are nothing where there is nothing, and the entry of a line carries the very line", () => {
        for (const nothing of ["", "   \n   \n   "]) expect(list.read(nothing)).toEqual({ lines: [], leftOut: [] });
        const [line] = list.read("Sol Ring (C21) 263").lines;
        expect(toIntent(line).line).toBe(line);
    });

    it("read back the lists the app exports, card for card", () => {
        const card = (name: string, more: Partial<CardOption> = {}): CardOption => ({ uuid: name, name, order: 0, isUserUpload: false, game: "mtg", ...more });
        const exported = buildDecklist([
            card("Sol Ring", { set: "c21", number: "263" }), card("Sol Ring", { set: "c21", number: "263" }), card("Duress"), card("Treasure", { set: "tafr", number: "15", type_line: "Token Artifact — Treasure" }),
        ], { style: "withSetNum" });
        expect(list.read(exported)).toEqual({
            leftOut: [],
            lines: [
                { raw: "2x Sol Ring (c21) 263", asked: "Sol Ring (c21) 263", quantity: 2, name: "Sol Ring", set: "c21", number: "263", section: "Mainboard" },
                { raw: "1x Duress", asked: "Duress", quantity: 1, name: "Duress", section: "Mainboard" },
                { raw: "1x t:Treasure", asked: "t:Treasure", quantity: 1, name: "Treasure", token: true, section: "Tokens" },
            ],
        });
    });

    it("keep each line as written, and say what the card is called until it is found", () => {
        expect(list.read("Sideboard\n\n 2x Sol Ring (C21) 263 \nMaybeboard\nt:Treasure")).toEqual({
            leftOut: [],
            lines: [
                { raw: "2x Sol Ring (C21) 263", asked: "Sol Ring (C21) 263", quantity: 2, name: "Sol Ring", set: "c21", number: "263", section: "Sideboard" },
                { raw: "t:Treasure", asked: "t:Treasure", quantity: 1, name: "Treasure", token: true, section: "Maybeboard" },
            ],
        });
    });
});
