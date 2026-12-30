/** What is this game's own: its records put right, its cards, and its lines. */
import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { gameFolder } from "../recordedAnswers.testutil";
import { build } from ".";
import { bulk } from "./bulk";
import { CARD_LISTS } from "./description";
import { list } from "./list";

type Row = Record<string, unknown>;
const texts = CARD_LISTS.map((address) => fs.readFileSync(path.join(gameFolder("onepiece"), "fixtures", `${/([^/]+)\/$/.exec(address)![1]}.json`), "utf-8"));
const rows = texts.map((text) => JSON.parse(text) as Row[]);
const records = bulk.read(texts);
const { cards, sets } = build(records);
const printingsOf = (number: string) => records.filter((record) => record.number === number);
const nameOf = (number: string) => printingsOf(number)[0]?.name;

/** The records with a row of the first list changed. */
const withRow = (change: Row) => bulk.read([JSON.stringify([...rows[0], { ...rows[0].find((row) => row.card_set_id === "OP01-016"), ...change }]), ...texts.slice(1)]);

describe("the records", () => {
    it("are every row with a picture, and no other", () => {
        const all = rows.flat();
        const without = all.filter((row) => row.card_image === null);
        expect(without.length).toBeGreaterThan(5);
        expect(records).toHaveLength(all.length - without.length);
        expect(printingsOf("ST14-004")).toEqual([]);
    });

    it("have the card's name without the version, the number or the set the source writes behind it", () => {
        expect(nameOf("P-001")).toBe("Monkey.D.Luffy");
        expect(nameOf("OP05-119")).toBe("Monkey.D.Luffy");
        expect(nameOf("OP14-034")).toBe("Monkey.D.Luffy");
        expect(nameOf("PRB02-004")).toBe("Jewelry Bonney");
        expect(nameOf("PRB02-007")).toBe("Jinbe");
        expect(nameOf("OP14-119")).toBe("Dracule Mihawk");
        expect(nameOf("OP14-087")).not.toContain("Dash Pack");
    });

    it("keep what stands in brackets and is part of the name, written one way for every card of the name", () => {
        expect(nameOf("OP04-072")).toBe(nameOf("OP14-094"));
        expect(nameOf("OP06-074")).toMatch(/^Zephyr ?\(Navy\)$/);
        expect(new Set(["OP02-063", "OP14-090", "OP01-083", "EB01-027"].map(nameOf)).size).toBe(1);
        expect(new Set(["OP01-085", "OP14-092", "P-148"].map(nameOf))).toEqual(new Set(["Mr.3(Galdino)"]));
    });

    it("say what version a printing is", () => {
        expect(printingsOf("OP01-016").map(({ id, variant, version }) => [id, variant, version])).toEqual(expect.arrayContaining([
            ["OP01-016", undefined, "Standard"],
            ["OP01-016_p1", "Parallel", "Alternate art"],
            ["OP01-016_p2", "SP", "SP"],
            ["OP01-016_p8", "Manga", "Manga"],
            ["OP01-016_pr2", "Gift Collection 2023", "Promotion"],
        ]));
        expect(printingsOf("OP08-084").map(({ variant }) => variant)).toContain("Parallel");
        // The name says nothing, the code does
        expect(printingsOf("OP04-095").find(({ id }) => id === "OP04-095_r1")?.variant).toBe("Reprint");
    });

    it("put the usual printing first: the one of the set the number is of, and promotion cards last", () => {
        for (const number of ["OP03-070", "OP03-081", "OP12-034", "ST10-001", "OP02-063"]) {
            const [usual, ...others] = printingsOf(number);
            expect(usual).toMatchObject({ id: number, version: "Standard" });
            expect(usual.set.replace("-", "")).toContain(number.split("-")[0]);
            const promos = others.map(({ promo }) => !!promo);
            expect(promos).toEqual([...promos].sort());
        }
        // A promotion card is at home among them, not in the deck it was printed in again
        expect(printingsOf("P-030")[0]).toMatchObject({ set: "P" });
    });

    it("have a value that stands in the wrong column from another printing of the card, or not at all", () => {
        for (const print of printingsOf("OP04-095")) expect(print.color).toEqual(["Black"]);
        for (const print of printingsOf("OP10-042")) expect(print).toMatchObject({ type: "Leader", life: 4, power: 5000, color: ["Blue", "Black"] });
        for (const print of printingsOf("OP06-051")) expect(print.counter).toBeLessThanOrEqual(2000);
        expect(printingsOf("OP18-005")[0].power).toBeUndefined();
    });

    it("file a picture under the card it shows", () => {
        expect(printingsOf("OP09-051").map(({ id }) => id)).toContain("OP09-051_p2");
        // Named and numbered as another card, with the picture of this one
        expect(printingsOf("OP10-103").map(({ id }) => id)).toContain("OP10-103_r1_QmckfUc");
        expect(printingsOf("OP05-067").map(({ file, id }) => file ?? id)).not.toContain("OP09-051_p2.jpg");
    });

    it("leave out a row that cannot be read, and refuse files that are not the lists", () => {
        for (const change of [{ card_set_id: "?" }, { card_name: null }, { card_image: "https://example.invalid/a.jpg" }]) {
            expect(withRow({ card_image_id: "?", card_image: "https://optcgapi.com/media/static/Card_Images/new.jpg", ...change })).toHaveLength(records.length);
        }
        expect(withRow({ card_image_id: "OP01-016_p50", card_image: "https://optcgapi.com/media/static/Card_Images/new.jpg" })).toHaveLength(records.length + 1);
        expect(() => bulk.read([texts[3], texts[1], texts[2], texts[0]])).toThrow();
        expect(() => bulk.read(texts.map(() => "[]"))).toThrow();
        expect(() => bulk.read(texts.slice(1))).toThrow();
    });
});

describe("the cards", () => {
    it("are one for each number, told apart by it", () => {
        expect(cards.map(({ name }) => name)).toEqual([...new Set(cards.map(({ name }) => name))]);
        expect(cards.filter(({ shared }) => shared === "Nami")).toHaveLength(35);
        expect(cards.find(({ name }) => name === "Nami (OP01-016)")?.printings.length).toBeGreaterThan(8);
    });

    it("have one name for each set, the promotion cards a set of their own", () => {
        expect(sets).toContainEqual({ id: "P", name: "Promotion Cards" });
        expect(sets).toContainEqual({ id: "OP14-EB04", name: "The Azure Sea's Seven" });
        expect(sets.map(({ id }) => id)).not.toContain("OP-14");
        expect(new Set(sets.map(({ name }) => name)).size).toBe(sets.length);
    });
});

describe("a line", () => {
    const read = (text: string) => list.read(text).lines[0];

    it("is written as the lists write it, and tells the version", () => {
        const write = (card: { name: string; number?: string; ref?: string }) => list.write!(card, 4);
        expect(write({ name: "Nami (OP01-016)", number: "OP01-016", ref: "OP01-016" })).toBe("4xOP01-016");
        expect(write({ name: "Nami (OP01-016)", number: "OP01-016", ref: "OP01-016_p1" })).toBe("4xOP01-016_p1");
        expect(write({ name: "Nami (OP01-016)", number: "OP01-016", ref: "Nami_Judge_Pack_img" })).toBe("4xOP01-016 [Nami_Judge_Pack_img]");
        expect(write({ name: "DON!! Card (Ace)", number: "don_7", ref: "DON_Card_Ace_img" })).toBe("4x DON!! Card (Ace)");
    });

    it("has a number wherever it stands, and a name beside it", () => {
        expect(read("4 OP01-016 Nami")).toMatchObject({ quantity: 4, number: "OP01-016", name: "Nami" });
        expect(read("4 Nami [OP01-016]")).toMatchObject({ number: "OP01-016", name: "Nami" });
        expect(read("4 Nami (016)")).toMatchObject({ name: "Nami", asked: "Nami (016)" });
        expect(read("1 Mr.2.Bon.Kurei (Bentham)")).toMatchObject({ name: "Mr.2.Bon.Kurei (Bentham)" });
    });

    it("is no card when it is a heading, and is told when it is anything else", () => {
        for (const text of ["Leader", "Character (49)", "Characters: 49", "Event:", "Stage 2", "DON!!"]) expect(list.read(text), text).toEqual({ lines: [], leftOut: [] });
        expect(list.read("My deck\n4xOP01-016\n51 / 51")).toMatchObject({ lines: [{ number: "OP01-016" }], leftOut: ["My deck", "51 / 51"] });
    });

    it("of a link or a code is a whole list only when every part of it is a card", () => {
        expect(list.read("4xOP08-051;hello").lines).toHaveLength(1);
        expect(list.read("https://onepiecetopdecks.com/deck-list/deckgen?dg=4nOP01-016a1nP-001").lines.map(({ quantity, number }) => [quantity, number])).toEqual([[4, "OP01-016"], [1, "P-001"]]);
    });
});
