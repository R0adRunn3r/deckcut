/** What is this game's own: its records put in order, its printings' ids and pictures, and its lines. */
import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { gameFolder } from "../recordedAnswers.testutil";
import { build, swuModule } from "./index";
import { bulk, isSet, type SwuCard } from "./bulk";
import { pictureAddress, swuapi } from "./description";
import { list } from "./list";

const fixture = (name: string) => fs.readFileSync(path.join(gameFolder("swu"), "fixtures", name), "utf-8");
const [cardsText, picturesText] = [fixture("cards.json"), fixture("pictures.json")];
type Row = Record<string, unknown> & { id: string; variantType: string };
const answer = JSON.parse(cardsText) as { cards: Row[]; sets: unknown[] };
const pictureList = JSON.parse(picturesText) as { dates: Record<string, string>; pictures: Record<string, string | string[]> };

const cardsOf = (rows: readonly Row[], pictures: typeof pictureList = pictureList) =>
    bulk.read([JSON.stringify({ ...answer, cards: rows }), JSON.stringify(pictures)]).filter((record): record is SwuCard => !isSet(record));
const records = bulk.read([cardsText, picturesText]);
const { cards, sets } = build(records);
const cardNamed = (name: string) => cards.find((card) => card.name === name)!;
const idsOf = (name: string) => cardNamed(name).printings.map(({ ref }) => ref.id);
const print = (id: string) => cards.flatMap(({ printings }) => printings).find(({ ref }) => ref.id === id)!;

describe("the printings of a card", () => {
    it("begin with the plain one of the newest set, then foils and other frames, then promos", () => {
        expect(idsOf("Darth Vader | Might of the Empire")).toEqual(["HMW_007", "HMW_279-Hyperspace", "HMW_789-Showcase"]);
        expect(idsOf("Han Solo | Worth the Risk").slice(0, 1)).toEqual(["SHD_013"]);
        const kinds = cardNamed("Padmé Amidala | Pursuing Peace").printings.map(({ attributes }) => attributes.version);
        expect(kinds.slice(0, 2)).toEqual(["Standard", "Foil"]);
        for (const { printings } of cards) {
            const plain = printings.filter(({ attributes }) => attributes.version === "Standard");
            expect(printings.slice(0, plain.length)).toEqual(plain);
        }
    });

    it("begin with one that has a large picture, whatever is newer", () => {
        const both = [
            { ...answer.cards.find(({ id }) => id === "HMW_024")!, id: "SOR_900", externalUid: "older" },
            { ...answer.cards.find(({ id }) => id === "HMW_024")!, id: "ZZZ_024", externalUid: "newer" },
        ];
        const large = { ...pictureList, pictures: { older: "older", newer: "newer" } };
        expect(cardsOf(both, large)[0].prints.map(({ id }) => id)).toEqual(["ZZZ_024", "SOR_900"]);
        expect(cardsOf(both, { ...large, pictures: { older: "older" } })[0].prints.map(({ id }) => id)).toEqual(["SOR_900", "ZZZ_024"]);
    });

    it("have an id each, the same in whatever order the source gives them", () => {
        const ids = (of: readonly SwuCard[]) => of.flatMap(({ prints }) => prints.map(({ id }) => id));
        const all = ids(cardsOf(answer.cards));
        expect(new Set(all).size).toBe(answer.cards.length);
        expect(cardsOf([...answer.cards].reverse())).toEqual(cardsOf(answer.cards));
        // One number, three pictures; and one number, two cards
        expect(all.filter((id) => id.startsWith("SEC_1125"))).toEqual(["SEC_1125-Serialized-Prestige", "SEC_1125-Serialized-Prestige-2", "SEC_1125-Serialized-Prestige-3"]);
        expect(print("SEC_571-Standard-Foil").name).not.toBe(print("SEC_571-Standard-Foil-2").name);
    });

    it("say what sets them apart, but for the standard one", () => {
        expect(print("HMW_007").variant).toBeUndefined();
        expect(print("TWI_192-Standard-Foil")).toMatchObject({ variant: "Foil", number: "192" });
        expect(print("SOR_001-Prerelease-Promo")).toMatchObject({ variant: "Prerelease Promo", promo: true, attributes: { version: "Promo" } });
        expect(print("SEC_1125-Serialized-Prestige")).toMatchObject({ variant: "Serialized Prestige", attributes: { version: "Prestige" } });
    });

    it("of a card that the source once files under another type are one card's", () => {
        expect(cards.filter(({ name }) => name === "Hardpoint Heavy Blaster")).toHaveLength(1);
        expect(cardNamed("Hardpoint Heavy Blaster").printings.every(({ attributes }) => attributes.kind === "Upgrade")).toBe(true);
    });

    it("are left out without a picture, and what is not the card data is refused", () => {
        const [first, ...rest] = answer.cards;
        expect(cardsOf([{ ...first, frontImageUrl: null }, ...rest]).flatMap(({ prints }) => prints)).toHaveLength(answer.cards.length - 1);
        expect(() => bulk.read(["{}", picturesText])).toThrow();
        expect(() => bulk.read([cardsText, "{}"])).toThrow();
        expect(() => bulk.read(["<html>", picturesText])).toThrow();
    });
});

describe("the pictures", () => {
    it("are the publisher's large ones, with their small copies", () => {
        const [front, back] = print("HMW_007").pictures!;
        expect(front.full).toMatch(/^https:\/\/cdn\.svc\.asmodee\.net\/production-payload-swu\/card_medias\/[^/]+_EN(-1)?\.png#HMW_007$/);
        expect(front.thumb).toMatch(/_EN(-1)?-400x(286|557|559)\.webp#HMW_007$/);
        expect(back.full).toMatch(/_EN(-1)?\.png#HMW_007\/back$/);
        expect([front.full, back.full].map(swuapi.isSecondFace!)).toEqual([false, true]);
    });

    it("are the small ones for tokens and for a printing newer than the list of the large ones", () => {
        expect(print("HMW_T001").pictures).toEqual([{ full: expect.stringMatching(/^https:\/\/cdn\.starwarsunlimited\.com\/\/card_[^/]+\.png#HMW_T001$/) }]);
        const row = answer.cards.filter(({ id }) => id === "HMW_007");
        const [vader] = cardsOf(row, { ...pictureList, pictures: {} });
        expect(vader.prints[0].pics).toEqual([expect.stringMatching(/^\/card_.*\.png$/), expect.stringMatching(/^\/card_.*\.png$/)]);
        // One face alone, too
        const [other] = cardsOf(row, { ...pictureList, pictures: { [String(row[0].externalUid)]: "only-the-front" } });
        expect(other.prints[0].pics).toEqual(["only-the-front", vader.prints[0].pics[1]]);
    });

    it("may be named by the card data itself, then without a small copy", () => {
        const [rey] = cardNamed("Rey | All the Jedi").printings[0].pictures!;
        expect(rey.full).toMatch(/card_medias\/[^/]+\.png#SKY_014$/);
        expect(rey.thumb).toBeUndefined();
        expect(swuModule.sources[0].pictureUrl(cardNamed("Rey | All the Jedi").printings[0], "thumb")).toBe(rey.full);
    });

    it("have the names of their files written as an address has them", () => {
        expect(pictureAddress("0001a_SWHA_SBVLX_Darth Vader_EN-1.png", "IC27_001", 0, "large")).toBe("https://cdn.svc.asmodee.net/production-payload-swu/card_medias/0001a_SWHA_SBVLX_Darth%20Vader_EN-1.png#IC27_001");
        expect(swuapi.owns("https://cdn.svc.asmodee.net/another-game/card_medias/1.png")).toBe(false);
    });

    it("say which faces are read sideways: a leader's first, a base's, and that of one token", () => {
        expect(print("HMW_007").landscape).toEqual([true, false]);
        expect(print("HMW_024").landscape).toEqual([true]);
        expect(print("IBH_002").landscape).toEqual([true, true]);
        expect(print("LOF_T003").landscape).toEqual([true]);
        expect(print("HMW_T001").landscape).toBeUndefined();
        expect(print("SEC_080").landscape).toBeUndefined();
    });

    it("of two faces have names that differ from their first words: the card is asked for by its first, and a name is cut where it is long", () => {
        expect(print("HMW_007").faces).toEqual([{ name: "Darth Vader | Might of the Empire" }, { name: "Leader Unit: Darth Vader | Might of the Empire" }]);
        expect(print("IBH_002").faces?.[1].name).toBe("Other side: Echo Caverns");
        expect(print("HMW_024").faces).toBeUndefined();
    });
});

describe("the cards", () => {
    it("are called by name and subtitle, with straight quotes, and are asked about by the name alone", () => {
        expect(cardNamed("Benthic \"Two Tubes\" | The War Has Just Begun").shared).toBe("Benthic \"Two Tubes\"");
        expect(cardNamed("Origin Tree").shared).toBeUndefined();
    });

    it("say the tokens they make", () => {
        expect(cardNamed("Dedra Meero | With Verifiable Data").makes).toEqual(["Spy"]);
        expect(cardNamed("Shield").makes).toEqual([]);
        expect(cardNamed("Shield").printings[0].attributes).toMatchObject({ kind: "Token", token: true, type: "Token Upgrade - Armor" });
    });

    it("have their sets, the oldest first", () => {
        expect(sets[0]).toEqual({ id: "SOR", name: "Spark of Rebellion", released: "2024-03-01" });
        expect(sets.find(({ id }) => id === "HMW")).toEqual({ id: "HMW", name: "Homeworlds", released: "2026-10-09" });
    });
});

describe("a line", () => {
    const written = (id: string) => swuModule.list!.write!({ ...swuModule.toCard(print(id)) }, 2);

    it("is written as the deck builders write it, with the printing where the name alone brings another", () => {
        expect(written("HMW_007")).toBe("2 | Darth Vader | Might of the Empire");
        expect(written("HMW_279-Hyperspace")).toBe("2 | Darth Vader | Might of the Empire [HMW_279-Hyperspace]");
        // The whole name of this one is the beginning of others
        const darksaber = cardNamed("The Darksaber").printings[0].ref.id;
        expect(written(darksaber)).toBe(`2 | The Darksaber [${darksaber}]`);
    });

    it("keeps the names that look like a printing or begin with a number", () => {
        for (const name of ["BB-8", "IG-88", "IG-2000", "HK-47", "0-0-0", "2-1B Surgical Droid", "97th Legion", "4-LOM", "GR-75 Medium Transport"]) {
            expect(list.read(name).lines, name).toMatchObject([{ quantity: 1, name }]);
            expect(list.read(`2 | ${name}`).lines, name).toMatchObject([{ quantity: 2, name }]);
        }
    });

    it("in a picklist has as many copies as boxes, ticked or not", () => {
        const { lines, leftOut } = list.read("[x] [ ]  General Veers | Prepared\n   IC27 058, G26 2\n[ ]Origin Tree\nHMW 024");
        expect(lines).toMatchObject([{ quantity: 2, name: "General Veers | Prepared" }, { quantity: 1, name: "Origin Tree" }]);
        expect(leftOut).toEqual([]);
        // Elsewhere such a line is a card
        expect(list.read("3 | Haymaker\nHMW 024").lines).toHaveLength(2);
    });
});

describe("the JSON of a deck builder", () => {
    it("may have two leaders, and parts that are missing or empty", () => {
        const { lines } = list.read("{\"leader\":{\"id\":\"SOR_005\",\"count\":1},\"secondLeader\":{\"id\":\"SHD_013\",\"count\":1},\"base\":null,\"deck\":[{\"id\":\"JTL_112\",\"count\":1},null,{\"id\":\"SEC_1125\"}]}");
        expect(lines.map(({ ref, section }) => [ref, section])).toEqual([["SOR_005", "Leader"], ["SHD_013", "Leader"], ["JTL_112", "Deck"]]);
    });

    it("is no list of cards when it is cut short", () => {
        const { lines, leftOut } = list.read("{\n  \"leader\": {\n    \"id\": \"HMW_007\",\n    \"count\": 1\n  },");
        expect(lines).toEqual([]);
        expect(leftOut).toHaveLength(5);
    });
});
