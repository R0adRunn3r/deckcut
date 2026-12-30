/** What is this game's own: how its source's pages become cards, the odd corners of its lists, and deck codes. */
import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { gameFolder } from "../recordedAnswers.testutil";
import { bulk, pageAddress } from "./bulk";
import { deckIn } from "./deckCode";
import { build, riftboundModule } from "./index";
import { line, list } from "./list";

const fixture = (file: string) => fs.readFileSync(path.join(gameFolder("riftbound"), "fixtures", file), "utf-8");
const sets = fixture("sets.json");
const pages = [1, 2, 3].map((page) => fixture(`cards-${page}.json`));
/** The files as they are fetched: the first page, the sets, the other pages */
const filesOf = ([first, ...others]: readonly string[]) => [first, sets, ...others];
const records = bulk.read(filesOf(pages));
const { cards } = build(records);
const card = (name: string) => cards.find((one) => one.name === name)!;
const codes = (name: string) => card(name).printings.map((print) => print.ref.id);

interface Page { items: Record<string, unknown>[]; total: number; page: number; pages: number }
/** One page with these cards and nothing else, each like the first card of the fixtures but for what is said */
function read(...rows: Record<string, unknown>[]) {
    const { items: [like] } = JSON.parse(pages[0]) as Page;
    const items = rows.map((row, i) => ({ ...like, id: String(i), media: { image_url: `https://cmsassets.rgpub.io/sanity/images/dsfx7636/game_data_live/${String(i).padStart(40, "0")}-744x1039.png` }, ...row }));
    return bulk.read([JSON.stringify({ items, total: items.length, page: 1, pages: 1 }), sets]);
}

describe("the pages of the source", () => {
    it("are as many as the first one says", () => {
        expect(bulk.more!(pages[0])).toEqual([pageAddress(2), pageAddress(3)]);
        expect(bulk.more!(JSON.stringify({ items: [], total: 0, page: 1, pages: 1 }))).toEqual([]);
        for (const count of [0, -1, 1.5, 1e9, "3", undefined]) expect(() => bulk.more!(JSON.stringify({ items: [], total: 0, page: 1, pages: count })), String(count)).toThrow();
    });

    it("are no card list when one is missing, there twice or in another's place, or when the list changed between them", () => {
        const [first, second, third] = pages;
        expect(() => bulk.read(filesOf([first, second]))).toThrow();
        expect(() => bulk.read(filesOf([first, second, second]))).toThrow();
        expect(() => bulk.read(filesOf([first, third, second]))).toThrow();
        const later = JSON.parse(third) as Page;
        expect(() => bulk.read(filesOf([first, second, JSON.stringify({ ...later, total: later.total + 1 })]))).toThrow();
        // A card came in before the others: the last of a page is the first of the next as well
        const { items: [again] } = JSON.parse(second) as Page;
        expect(() => bulk.read(filesOf([first, second, JSON.stringify({ ...later, items: [again, ...later.items.slice(1)] })]))).toThrow();
    });
});

describe("the source's cards", () => {
    it("have no printing twice: by its code, or by its picture", () => {
        for (const of of [(one: (typeof records)[number]) => one.code, (one: (typeof records)[number]) => one.file]) {
            const all = records.map(of);
            expect(all.filter((one, i) => all.indexOf(one) !== i)).toEqual([]);
        }
        // The whole list has them: "ven-158-166" twice, and one legend with and without its name
        expect(codes("Heisho, Shell of the World")).toEqual(["VEN-158"]);
        expect(codes("Mel, Soul's Reflection")).toEqual(["VEN-151", "VEN-195"]);
        expect(cards.filter(({ name }) => name === "Soul's Reflection")).toEqual([]);
    });

    it("have the plain printing of the first set first, then the others by their version", () => {
        expect(codes("Kai'Sa, Survivor")).toEqual(["OGN-039", "VEN-SP1", "OGN-039a"]);
        expect(codes("Kai'Sa, Daughter of the Void")).toEqual(["OGN-247", "OGN-299", "OGN-299*"]);
        expect(codes("Fury Rune")).toEqual(["OGN-007", "VEN-R01", "OGN-007a"]);
        expect(card("Kai'Sa, Daughter of the Void").printings.map(({ variant }) => variant)).toEqual([undefined, "Overnumbered", "Signature"]);
        expect(card("Recruit").printings.map(({ variant }) => variant)).toEqual([undefined, "Artwork 2", "Artwork 3"]);
    });

    it("are called by a champion and a title however the source writes them, and by one spelling", () => {
        expect(cards.filter(({ name }) => / - |\(|\/\//.test(name)).map(({ name }) => name)).toEqual([]);
        // The source has only the title of this one, and of that one all its tags
        expect(codes("Jayce, Defender of Tomorrow")).toEqual(["VEN-149", "VEN-194"]);
        expect(codes("Kennen, Heart of the Tempest")).toEqual(["VEN-155", "VEN-197"]);
        expect(cards.flatMap(({ name }) => (/^rek/i.test(name) ? [name.split(",")[0]] : []))).toEqual(["Rek'Sai", "Rek'Sai", "Rek'Sai"]);
        expect(card("Heisho, Shell of the World").shared).toBeUndefined();
        expect(card("Jinx, Rebel").shared).toBe("Jinx");
    });

    it("lie when they are battlefields, and say as their type what the card says", () => {
        expect(card("Zaun Warrens").printings[0]).toMatchObject({ landscape: [true], attributes: { type: "Battlefield", kind: ["Battlefield"] } });
        expect(card("Jinx, Rebel").printings[0]).toMatchObject({ set: "OGN", setName: "Origins", number: "202", released: "2025-10-31", attributes: { type: "Champion Unit", domain: ["Chaos"], energy: 5, might: 5 } });
        expect(card("Fury Rune").printings[0].attributes).toMatchObject({ type: "Rune", energy: undefined });
        expect(cards.filter(({ printings: [first] }) => first.attributes.token).map(({ name }) => name)).toEqual(["Gold", "Recruit", "Sprite"]);
    });

    it("have the publisher's clean picture where the source's has a stamp on it, and so have the promotion cards that show it", () => {
        const stamped = "f382c2c2442959f2a8905de2be7d202458918a04-1040x744";
        expect(pages.join()).toContain(stamped);
        expect(records.map(({ file }) => file)).not.toContain(stamped);
        expect(card("The Dreaming Tree").printings[0].pictures![0].full).toBe("https://cmsassets.rgpub.io/sanity/images/dsfx7636/game_data_live/82a30070a1461db889539b4b4b3c678990e19b6c-1038x744.png?accountingTag=RB");
    });

    it("say on the page which tokens they make, of those the source has", () => {
        const made = (name: string) => riftboundModule.toCard(card(name).printings[0]).token_parts;
        expect(made("Bushwhack")).toEqual([{ name: "Gold", type_line: "Token Gear" }]);
        expect(made("Viktor, Innovator")).toEqual([{ name: "Recruit", type_line: "Token Unit" }]);
        expect(made("Cleave")).toEqual([]);
    });

    it("may be new: a legend without its name, a promotion card with a picture of its own, one with none", () => {
        const legend = { type: "Legend", supertype: null, rarity: "Rare", domain: ["Mind"] };
        const promo = { set_id: "OPP", label: "Promos" };
        expect(read({ name: "Curious Chameleon", riftbound_id: "rad-101-167", set: { set_id: "RAD", label: "Radiance" }, classification: legend, tags: ["Yordle", "Neeko"] }))
            .toMatchObject([{ code: "RAD-101", name: "Neeko", title: "Curious Chameleon" }]);
        expect(read({ name: "One Card", riftbound_id: "opp-001-219", set: promo }, { name: "Another", riftbound_id: "opp-001-298", set: promo }).map(({ code, number }) => [code, number]))
            .toEqual([["OPP-001/298", "001"], ["OPP-001/219", "001"]]);
        expect(read({ name: "No Picture", riftbound_id: "rad-001-167", media: { image_url: null } })).toEqual([]);
    });
});

describe("its lists", () => {
    it("give every printing back by the line that is written of it, with its code only where the name brings another", () => {
        const { write } = riftboundModule.list!;
        const lineOf = (name: string, at: number) => {
            const { ref, ...print } = card(name).printings[at];
            return write!({ ...print, ref: ref.id }, 2);
        };
        expect(lineOf("Kai'Sa, Survivor", 0)).toBe("2 Kai'Sa, Survivor");
        expect(lineOf("Kai'Sa, Survivor", 1)).toBe("2 Kai'Sa, Survivor (VEN-SP1)");
        expect(lineOf("Kai'Sa, Daughter of the Void", 2)).toBe("2 Kai'Sa, Daughter of the Void (OGN-299*)");
    });

    it("read a code in every way it is written, and no name as one", () => {
        for (const text of ["OGN-202a", "ogn-202a-298", "OGN-202A/298", "OGN \u2022 202a/298", "OGN 202a", "OGN-202a-1"]) expect(line(text), text).toMatchObject({ ref: "OGN-202a", set: "OGN", number: "202a" });
        for (const text of ["OGN-299*", "OGN-299s", "OGN-299-star-298"]) expect(line(text)?.ref, text).toBe("OGN-299*");
        for (const text of ["VEN-SP1/006", "ven-sp01"]) expect(line(text)?.ref, text).toBe("VEN-SP1");
        expect(line("OGN-7")?.ref).toBe("OGN-007");
        expect(line("SFD-T3")?.ref).toBe("SFD-T03");
        expect(cards.filter(({ name }) => line(name)?.name !== name || line(name)?.ref || line(name)?.variant).map(({ name }) => name)).toEqual([]);
    });

    it("read a name with what stands around it", () => {
        const read = { quantity: 1, name: "Jinx, Rebel", ref: "OGN-202a" };
        for (const text of ["1 Jinx, Rebel (OGN-202a/298)", "1 Jinx, Rebel [ogn-202a]", "1 OGN-202a Jinx, Rebel", "1 OGN-202a: Jinx, Rebel", "1 Jinx, Rebel OGN-202a", "1 Jinx, Rebel (Alternate Art) (OGN-202a)", "1 Jinx, Rebel (OGN-202a) (Foil)", "- Jinx, Rebel (OGN-202a)", "Jinx, Rebel (OGN-202a) x1"]) {
            expect(line(text), text).toMatchObject(read);
            // (the code has said which version it is)
            expect(line(text)?.variant, text).toBeUndefined();
        }
        expect(line("2 Kai'Sa, Survivor (Alt Art) (Metal)")).toMatchObject({ name: "Kai'Sa, Survivor", variant: "Alternate art" });
        for (const text of ["12", "-", "- 3", "0 Cleave", "https://example.com/deck/1"]) expect(line(text)?.name, text).toBeUndefined();
    });

    it("put the cards under other sites' headings where they belong", () => {
        const sections = list.read("Chosen Champion: Jinx, Rebel\nUnits (3)\n3 Teemo, Scout\nSpells:\n3 Cleave\nRune Deck\n7 Fury Rune\nSide Deck: 8\n2 Gust\nBench\n1 Charm").lines.map(({ name, section }) => [name, section]);
        expect(sections).toEqual([["Jinx, Rebel", "Champion"], ["Teemo, Scout", "Main Deck"], ["Cleave", "Main Deck"], ["Fury Rune", "Runes"], ["Gust", "Sideboard"], ["Charm", "Bench"]]);
    });
});

describe("deck codes", () => {
    const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    /** Bytes as the text of a code */
    const code = (...bytes: number[]) => {
        const bits = bytes.map((byte) => byte.toString(2).padStart(8, "0")).join("");
        return (bits.match(/.{1,5}/g) ?? []).map((five) => LETTERS[parseInt(five.padEnd(5, "0"), 2)]).join("");
    };
    const none = (count: number) => Array<number>(count).fill(0);

    it("are read in every version there is", () => {
        const kaisa = { code: "OGN-039", quantity: 3 };
        // 1: a main deck of 12 copies down to 1. 2: a side deck of 3 down to 1 after it. 3: the champion after that.
        expect(deckIn(code(0x11, ...none(9), 1, 1, 0, 0, 39, 0, 1, 1, 0, 2, 0xab, 2))).toEqual({ main: [kaisa, { code: "OGN-299*", quantity: 1 }], side: [], legends: [] });
        expect(deckIn(code(0x12, ...none(9), 1, 1, 0, 0, 39, 0, 0, 0, 1, 2, 1, 1, 10, 11, 0))).toEqual({ main: [kaisa], side: [{ code: "OGS-010a", quantity: 2 }, { code: "OGS-011a", quantity: 2 }], legends: [] });
        expect(deckIn(code(0x13, ...none(9), 1, 1, 0, 0, 39, 0, 0, ...none(3), 1, 0, 0, 39))).toEqual({ main: [kaisa], side: [], champion: "OGN-039", legends: [] });
        // 4: every number says whether it is a rune's
        expect(deckIn(code(0x14, ...none(5), 1, 1, 5, 0, 1, 1, ...none(3), 1, 1, 0, 0, 0, 39, 0, 0, ...none(3), 1, 0, 0, 0, 39)))
            .toEqual({ main: [{ code: "VEN-R01", quantity: 7 }, kaisa], side: [], champion: "OGN-039", legends: [] });
        // 5: only the numbers of copies there are; and special cards
        expect(deckIn(code(0x15, 0, 1, 20, 1, 1, 4, 0, 101, 0, 0))).toEqual({ main: [{ code: "UNL-101", quantity: 20 }], side: [], legends: [] });
        expect(deckIn(code(0x15, 1, 1, 3, 1, 1, 5, 0, 2, 1, 1, 2, 1, 1, 0, 0, 0, 39, 1, 5, 0, 2, 1)))
            .toEqual({ main: [{ code: "VEN-SP1", quantity: 3 }], side: [{ code: "OGN-039", quantity: 2 }], champion: "VEN-SP1", legends: [] });
        // 6: more legends at the end
        expect(deckIn(code(0x16, 0, 1, 3, 1, 1, 0, 0, 39, 0, 0, 2, 6, 0, 101, 0, 0, 0xfb, 1))).toEqual({ main: [kaisa], side: [], legends: ["RAD-101", "OGN-251"] });
    });

    it("that are cut short, or of a set, a version or a kind nobody knows, are no deck, and are left out rather than looked up", () => {
        const whole = code(0x15, 0, 1, 3, 1, 1, 0, 0, 39, 0, 0);
        expect(deckIn(whole)).not.toBeNull();
        for (const text of [whole.slice(0, -4), whole.toLowerCase(), code(0x17, 0, 1, 3, 1, 1, 0, 0, 39, 0, 0, 0), code(0x15, 0, 1, 3, 1, 1, 60, 0, 39, 0, 0), code(0x15, 0, 1, 3, 1, 1, 0, 9, 39, 0, 0), code(0x15, 0, 1, 3, 1, 1, 0, 0, 39, 0, 0, 7, 7), "CLEAVE", ""]) {
            expect(deckIn(text), text).toBeNull();
        }
        const ofNewerSet = code(0x15, 0, 1, 3, 1, 1, 60, 0, 39, 0, 0);
        expect(list.read(ofNewerSet)).toEqual({ lines: [], leftOut: [ofNewerSet] });
    });

    it("name the champion as one of the main deck's copies", () => {
        const { lines } = list.read(code(0x13, ...none(9), 1, 1, 0, 0, 39, 0, 0, ...none(3), 1, 0, 0, 39));
        expect(lines.map(({ ref, quantity, section }) => [ref, quantity, section])).toEqual([["OGN-039", 1, "Champion"], ["OGN-039", 2, undefined]]);
    });
});
