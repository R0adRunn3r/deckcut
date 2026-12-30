/**
 * The second game's lists. The first table is the record of how its lines were
 * read before its reader had a function of its own: what the catalogue is
 * asked with, and what a card that is not found is called. It does not change.
 */
import { describe, expect, it } from "vitest";
import { exampleLines } from "../conformance/setup.testutil";
import { pokemonModule } from "./index";

const list = pokemonModule.list!;

const ALWAYS: [text: string, called: string, quantity: number, name: string, printing: { set?: string; number?: string; lang?: string }][] = [
    ["1x Gengar", "Gengar", 1, "Gengar", {}],
    ["2x Pikachu", "Pikachu", 2, "Pikachu", {}],
    ["Mewtwo 059/159", "Mewtwo 059/159", 1, "Mewtwo", { number: "059" }],
    ["2 Pikachu", "Pikachu", 2, "Pikachu", {}],
    ["Mewtwo 059", "Mewtwo 059", 1, "Mewtwo", { number: "059" }],
    ["4 Pikachu", "Pikachu", 4, "Pikachu", {}],
    ["2x Farfetch'd", "Farfetch'd", 2, "Farfetch'd", {}],
    ["3 Mewtwo 059", "Mewtwo 059", 3, "Mewtwo", { number: "059" }],
    ["Mewtwo 59", "Mewtwo 59", 1, "Mewtwo 59", {}],
    ["Mewtwo 059/159 lang:fr", "Mewtwo 059/159", 1, "Mewtwo", { number: "059", lang: "fr" }],
    ["Ectoplasma lang:fr", "Ectoplasma", 1, "Ectoplasma", { lang: "fr" }],
    ["2 Porygon2", "Porygon2", 2, "Porygon2", {}],
    ["Porygon2 137/165", "Porygon2 137/165", 1, "Porygon2", { number: "137" }],
    ["Charizard (SV3) 125", "Charizard", 1, "Charizard", { set: "sv3", number: "125" }],
    ["Charizard [OBF] {125}", "Charizard", 1, "Charizard", { set: "obf", number: "125" }],
    ["Charizard ex 006/165 lang:de", "Charizard ex 006/165", 1, "Charizard ex", { number: "006", lang: "de" }],
    ["Luxray GL 009", "Luxray GL 009", 1, "Luxray GL", { number: "009" }],
    ["Staraptor FB 147/147", "Staraptor FB 147/147", 1, "Staraptor FB", { number: "147" }],
    ["Unown [A] 001", "Unown [A] 001", 1, "Unown [A]", { number: "001" }],
    ["Pikachu 058/102 [Base]", "Pikachu 058/102", 1, "Pikachu", { number: "058" }],
    ["Mr. Mime", "Mr. Mime", 1, "Mr. Mime", {}],
    ["Nidoran♀ 029", "Nidoran♀ 029", 1, "Nidoran♀", { number: "029" }],
    ["Type: Null", "Type: Null", 1, "Type: Null", {}],
    ["0 Pikachu", "Pikachu", 0, "Pikachu", {}],
    ["Luxray GL 9", "Luxray GL 9", 1, "Luxray GL 9", {}],
    ["Staraptor FB 147", "Staraptor FB 147", 1, "Staraptor FB", { number: "147" }],
    ["Gengar ex 104", "Gengar ex 104", 1, "Gengar ex", { number: "104" }],
    ["2 Charizard V 017", "Charizard V 017", 2, "Charizard V", { number: "017" }],
    ["Arceus VSTAR 123", "Arceus VSTAR 123", 1, "Arceus VSTAR", { number: "123" }],
    ["Pikachu 25 063", "Pikachu 25 063", 1, "Pikachu 25", { number: "063" }],
];

/** Lines as the game itself exports them */
const EXPORTED: [text: string, called: string, quantity: number, name: string, set: string, number: string][] = [
    ["4 Charmander MEW 4", "Charmander MEW 4", 4, "Charmander", "MEW", "4"],
    ["2 Charizard ex OBF 125", "Charizard ex OBF 125", 2, "Charizard ex", "OBF", "125"],
    ["1 Arceus VSTAR CRZ GG70", "Arceus VSTAR CRZ GG70", 1, "Arceus VSTAR", "CRZ", "GG70"],
    ["3 Pikachu PR-SV 27", "Pikachu PR-SV 27", 3, "Pikachu", "PR-SV", "27"],
    ["1 Zacian V PR-SW SWSH076", "Zacian V PR-SW SWSH076", 1, "Zacian V", "PR-SW", "SWSH076"],
    ["1 N FCO 105", "N FCO 105", 1, "N", "FCO", "105"],
    ["2 Professor's Research SVI 189", "Professor's Research SVI 189", 2, "Professor's Research", "SVI", "189"],
];

/** Printings by the id of their set, as this app writes them */
const BY_ID: [text: string, quantity: number, name: string, set: string, number: string][] = [
    ["2x Professor's Research (swsh10.5) 078", 2, "Professor's Research", "swsh10.5", "078"],
    ["1x Mew ex (sv03.5) 151", 1, "Mew ex", "sv03.5", "151"],
    ["1x Pikachu (P-A) 009", 1, "Pikachu", "p-a", "009"],
    ["1x Latias (tk-ex-latia) 1", 1, "Latias", "tk-ex-latia", "1"],
    ["1x Arceus VSTAR (swsh12.5gg) GG70", 1, "Arceus VSTAR", "swsh12.5gg", "GG70"],
    ["1x Pikachu (2021swsh) 25", 1, "Pikachu", "2021swsh", "25"],
    ["1x Unown (exu) !", 1, "Unown", "exu", "!"],
    ["1x Unown [A] (neo2) 14", 1, "Unown [A]", "neo2", "14"],
    ["1x Espeon ★ (pop5) 16", 1, "Espeon ★", "pop5", "16"],
    ["1x Professor's Research (Professor Oak) (cel25) 24", 1, "Professor's Research (Professor Oak)", "cel25", "24"],
];

const HEADINGS = [
    "Pokémon: 12", "Trainer: 30", "Energy: 8", "Total Cards: 60", "Pokémon:", "Trainer", "energy", "Pokemon Cards: 12", "Trainer Cards (30)", "Energy (8)", "Poke\u0301mon: 12",
];

describe("the second game's lists", () => {
    it.each(ALWAYS)("read as they always have: \"%s\"", (text, called, quantity, name, printing) => {
        expect(list.read(text)).toEqual({ leftOut: [], lines: [{ raw: text, asked: called, quantity, name, ...printing, section: "Mainboard" }] });
    });

    it("have every example of the list box and its help in that table", () => {
        expect(exampleLines(pokemonModule).filter((example) => !ALWAYS.some(([text]) => text === example))).toEqual([]);
    });

    it.each(EXPORTED)("in the form the game exports them: \"%s\"", (text, called, quantity, name, set, number) => {
        expect(list.read(text)).toEqual({ leftOut: [], lines: [{ raw: text, asked: called, quantity, name, set, number, section: "Mainboard" }] });
    });

    it.each(BY_ID)("by the id of the set, dots and all: \"%s\"", (text, quantity, name, set, number) => {
        expect(list.read(text)).toEqual({ leftOut: [], lines: [{ raw: text, asked: name, quantity, name, set, number, section: "Mainboard" }] });
        expect(list.read(`${text} lang:fr`).lines).toEqual([expect.objectContaining({ name, set, number, lang: "fr" })]);
    });

    it.each(["Charizard V 017", "Charizard VMAX 020", "Mewtwo EX 054", "Mewtwo GX 072", "Greninja BREAK 041", "Mew LEGEND 097", "Luxray GL 109", "Staraptor FB 147"])("a word that ends names is no set's code: \"%s\"", (text) => {
        const [, name, number] = /^(.+) (\d+)$/.exec(text)!;
        expect(list.read(text).lines).toEqual([expect.objectContaining({ asked: text, name, number })]);
        expect(list.read(text).lines[0].set).toBeUndefined();
    });

    it.each(HEADINGS)("pass over a heading of an exported list: \"%s\"", (text) => {
        expect(list.read(text)).toEqual({ lines: [], leftOut: [] });
        const { lines } = list.read(`2 Mew MEW 151\r\n${text}\r\n1 Mewtwo`);
        expect(lines.map((line) => [line.quantity, line.name])).toEqual([[2, "Mew"], [1, "Mewtwo"]]);
    });

    it("do not take a card for a heading", () => {
        for (const name of ["Energy Search", "2 Energy Retrieval", "Trainers' Mail", "Pokémon Catcher", "Total Eclipse"]) expect(list.read(name).lines).toHaveLength(1);
    });

    it("keep the sections every list can have, and a language after the number", () => {
        expect(list.read("Sideboard\n1 Mew MEW 151 lang:fr").lines).toEqual([
            { raw: "1 Mew MEW 151 lang:fr", asked: "Mew MEW 151", quantity: 1, name: "Mew", set: "MEW", number: "151", lang: "fr", section: "Sideboard" },
        ]);
    });

    it("name a card nothing could be read of by the line itself", () => {
        expect(list.read("[only this]").lines).toEqual([{ raw: "[only this]", asked: "[only this]", quantity: 1, name: "[only this]", section: "Mainboard" }]);
    });
});
