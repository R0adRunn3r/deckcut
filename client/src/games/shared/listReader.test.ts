import { describe, expect, it } from "vitest";
import { listReader, takeQuantity, type ListRules } from "./listReader";

/** A name, or a printed number like "OP01-016" alone or in brackets after a name */
const line: ListRules["line"] = (text) => {
    const { quantity, rest } = takeQuantity(text);
    const number = /(?:^|\s*\()([A-Z]{2,3}\d{2}-\d{3})\)?$/.exec(rest);
    const name = number ? rest.slice(0, number.index).trim() : rest;
    return /^[\d\W]*$/.test(name) && !number ? null : { quantity, name, ...(number ? { number: number[1] } : {}) };
};

describe("how many a line says", () => {
    it.each([
        ["3x Snatch (red)", 3, "Snatch (red)"],
        ["3 Snatch (red)", 3, "Snatch (red)"],
        ["3X Snatch", 3, "Snatch"],
        ["3 x Snatch", 3, "Snatch"],
        ["3× Snatch", 3, "Snatch"],
        ["  12   Snatch ", 12, "Snatch"],
        ["1xOP11-041", 1, "OP11-041"],
        ["4 OP01-001", 4, "OP01-001"],
        ["3 X-Saber Airbellum", 3, "X-Saber Airbellum"],
        ["3x X-Saber Airbellum", 3, "X-Saber Airbellum"],
        ["2xÉlise", 2, "Élise"],
        ["2 7 Colored Fish", 2, "7 Colored Fish"],
        ["1x 4-Starred Ladybug of Doom", 1, "4-Starred Ladybug of Doom"],
    ])("\"%s\" is %d of \"%s\"", (text, quantity, rest) => {
        expect(takeQuantity(text)).toEqual({ quantity, rest });
    });

    it.each(["30,000-Year White Turtle", "4-Starred Ladybug of Doom", "14558127", "Snatch", "3x", "0 Snatch", "2024-10-24", "1st Movement Solo", "OP01-016", "100000 Arrows", "x3 Snatch"])(
        "\"%s\" does not say", (text) => {
            expect(takeQuantity(text)).toEqual({ rest: text });
        });
});

describe("reading a list by a game's rules", () => {
    const read = listReader({
        heading: (text) => {
            const hero = /^Hero:\s*(.+)$/.exec(text)?.[1];
            if (hero) return { section: "Hero", card: hero };
            const section = /^(Character|Event|Leader|Arena cards|Deck cards)(?:\s*\(\d+\))?$/.exec(text)?.[1];
            return section ? { section } : null;
        },
        noise: /^(?:Name:|Format:|See the full deck)/,
        line,
    });

    it("a deck with a title, a card in a heading, sections and a credit", () => {
        const { lines, leftOut } = read([
            "Name: Sweden National Championship 2025 1st", "Hero: Cindra, Dracai of Retribution", "Format: Classic Constructed", "",
            "Arena cards", "1x Blood Splattered Vest", "", "Deck cards", "3x Ancestral Empowerment (red)", "1x Salt the Wound (yellow)", "",
            "See the full deck @ https://example.org/decks/1",
        ].join("\n"));
        expect(leftOut).toEqual([]);
        expect(lines).toEqual([
            { raw: "Hero: Cindra, Dracai of Retribution", asked: "Cindra, Dracai of Retribution", quantity: 1, name: "Cindra, Dracai of Retribution", section: "Hero" },
            { raw: "1x Blood Splattered Vest", asked: "Blood Splattered Vest", quantity: 1, name: "Blood Splattered Vest", section: "Arena cards" },
            { raw: "3x Ancestral Empowerment (red)", asked: "Ancestral Empowerment (red)", quantity: 3, name: "Ancestral Empowerment (red)", section: "Deck cards" },
            { raw: "1x Salt the Wound (yellow)", asked: "Salt the Wound (yellow)", quantity: 1, name: "Salt the Wound (yellow)", section: "Deck cards" },
        ]);
    });

    it("in a list with quantities, a line that is only words is left out and named, in its place", () => {
        const { lines, leftOut } = read("Evan Rice, Calling: Portland\n***\n1x Ira, Crimson Haze\nCountry/Region\nEvent\n2x Tiger Eye Reflex\nOP01-016\n3rd");
        expect(lines.map((one) => [one.quantity, one.name, one.number, one.section])).toEqual([
            [1, "Ira, Crimson Haze", undefined, undefined], [2, "Tiger Eye Reflex", undefined, "Event"], [1, "", "OP01-016", "Event"],
        ]);
        expect(leftOut).toEqual(["Evan Rice, Calling: Portland", "***", "Country/Region", "3rd"]);
    });

    it("a list with no quantity at all is a list of single cards", () => {
        const { lines, leftOut } = read("Snatch\nSink Below\nNami (OP11-041)");
        expect(lines.map((one) => [one.quantity, one.asked])).toEqual([[1, "Snatch"], [1, "Sink Below"], [1, "Nami (OP11-041)"]]);
        expect(leftOut).toEqual([]);
        // A card named by a heading says that it is one without saying how many
        expect(read("Hero: Ira\nSnatch").lines.map((one) => one.name)).toEqual(["Ira", "Snatch"]);
        // A heading whose card cannot be read is not dropped without a word
        const unread = read("Hero: ???\n1 Snatch");
        expect(unread.leftOut).toEqual(["Hero: ???"]);
        expect(unread.lines).toEqual([{ raw: "1 Snatch", asked: "Snatch", quantity: 1, name: "Snatch" }]);
    });

    it("the section of a heading that names a card is that card's alone: what follows stands where it stood before", () => {
        const sections = (text: string) => read(text).lines.map((one) => [one.name, one.section]);
        expect(sections("Hero: Ira\n1x Edge of Autumn\nArena cards\n1x Tunic")).toEqual([["Ira", "Hero"], ["Edge of Autumn", undefined], ["Tunic", "Arena cards"]]);
        expect(sections("Deck cards\n1x Snatch\nHero: Ira\n1x Sink Below")).toEqual([["Snatch", "Deck cards"], ["Ira", "Hero"], ["Sink Below", "Deck cards"]]);
        // A heading that says no section of its own for its card leaves it under the one that is open
        const leader = listReader({ heading: (text) => (text.startsWith("Leader: ") ? { card: text.slice(8) } : /^Main$/.test(text) ? { section: "Main" } : null), line });
        expect(leader("Main\nLeader: Nami\n1 Snatch").lines.map((one) => one.section)).toEqual(["Main", "Main"]);
    });

    it("numbers alone, with sections and without", () => {
        expect(read("1xOP11-041\n4xOP14-102\n2 OP06-104\r\nOP06-104").lines.map((one) => [one.quantity, one.number, one.asked])).toEqual([
            [1, "OP11-041", "OP11-041"], [4, "OP14-102", "OP14-102"], [2, "OP06-104", "OP06-104"], [1, "OP06-104", "OP06-104"],
        ]);
        expect(read("Leader\n1 Nami (OP11-041)\n\nCharacter (49)\n4 Mr.3(Galdino) (OP16-056)\n2 Marshall.D.Teach (OP16-119)").lines).toEqual([
            { raw: "1 Nami (OP11-041)", asked: "Nami (OP11-041)", quantity: 1, name: "Nami", number: "OP11-041", section: "Leader" },
            { raw: "4 Mr.3(Galdino) (OP16-056)", asked: "Mr.3(Galdino) (OP16-056)", quantity: 4, name: "Mr.3(Galdino)", number: "OP16-056", section: "Character" },
            { raw: "2 Marshall.D.Teach (OP16-119)", asked: "Marshall.D.Teach (OP16-119)", quantity: 2, name: "Marshall.D.Teach", number: "OP16-119", section: "Character" },
        ]);
    });

    it("a list that is one line, split as its game writes it", () => {
        const cardmarket = listReader({ split: (text) => text.split(" | "), line });
        const { lines, leftOut } = cardmarket("3 Snatch red | 2 Sink Below blue | 1 Arcane Seeds // Life red |");
        expect(lines.map((one) => [one.raw, one.quantity])).toEqual([["3 Snatch red", 3], ["2 Sink Below blue", 2], ["1 Arcane Seeds // Life red |", 1]]);
        expect(leftOut).toEqual([]);
    });

    it("one thing that holds a whole list is asked first, and nothing else is looked for", () => {
        const withCode = listReader({
            whole: (text) => (/^code:/.test(text) ? text.slice(5).split(";").map(takeQuantity).map(({ quantity, rest }) => ({ quantity, ref: rest, section: "Main" })) : null),
            line,
        });
        expect(withCode("  code:4xOP08-051;1xOP17-045\n").lines).toEqual([
            { raw: "OP08-051", asked: "OP08-051", quantity: 4, name: "", ref: "OP08-051", section: "Main" },
            { raw: "OP17-045", asked: "OP17-045", quantity: 1, name: "", ref: "OP17-045", section: "Main" },
        ]);
        expect(withCode("Snatch").lines).toHaveLength(1);
        // A code with nothing in it is still what the paste was
        expect(listReader({ whole: () => [], line })("x")).toEqual({ lines: [], leftOut: [] });
    });

    it("the same card twice is two lines", () => {
        expect(read("1 Snatch\n1 Snatch").lines).toHaveLength(2);
    });
});
