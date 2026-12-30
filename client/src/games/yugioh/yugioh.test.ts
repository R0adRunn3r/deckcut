/** What is this game's own: how its source's cards are reduced, and the odd corners of its lists. */
import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { gameFolder } from "../recordedAnswers.testutil";
import { bulk } from "./bulk";
import { build, yugiohModule } from "./index";
import { deckPages, line, list } from "./list";

const fixture = (file: string) => fs.readFileSync(path.join(gameFolder("yugioh"), "fixtures", file), "utf-8");
const records = bulk.read([fixture("cardinfo.json"), fixture("cardsets.json")]);
const record = (name: string) => records.find((one) => one.name === name)!;
const { cards, sets } = build(records);
const printing = (name: string) => cards.find((card) => card.name === name)!.printings[0];

describe("the source's cards", () => {
    it("are kept without their texts, with the first set they were in and the tokens they make", () => {
        expect(record("Dark Magician")).toMatchObject({ frame: "normal", type: "Spellcaster / Normal", race: "Spellcaster", attribute: "DARK", stars: 7, atk: 2500, def: 2100, set: ["LOB", "Legend of Blue Eyes White Dragon", "2002-03-08"] });
        expect(record("Scapegoat").makes).toEqual(["Sheep Token"]);
        expect(record("Sheep Token").makes).toBeUndefined();
        expect(JSON.stringify(records)).not.toContain("Special Summon");
    });

    it("have a form of their own even when the source knows nothing but the name", () => {
        expect(record("Ilios the Black Sun Dragon")).toEqual({ ids: [19438484], name: "Ilios the Black Sun Dragon", frame: "effect", type: "Monster" });
        expect(printing("Ilios the Black Sun Dragon")).toMatchObject({ set: "none", setName: "No set", number: "19438484" });
    });

    it("say a Level, a Rank or a Link, never two of them, and none for a Spell", () => {
        const starsOf = (name: string) => {
            const { level, rank, link } = printing(name).attributes;
            return { level, rank, link };
        };
        expect(starsOf("Stardust Dragon")).toEqual({ level: 8 });
        expect(starsOf("Number 39: Utopia")).toEqual({ rank: 4 });
        expect(starsOf("Decode Talker")).toEqual({ link: 3 });
        expect(starsOf("Monster Reborn")).toEqual({});
        expect(printing("Decode Talker").attributes.def).toBeUndefined();
    });

    it("are of a kind, and a Pendulum card of two; a Spell's kind is not a monster's type", () => {
        expect(printing("Odd-Eyes Pendulum Dragon").attributes).toMatchObject({ kind: ["Effect", "Pendulum"], monsterType: "Dragon" });
        expect(printing("Monster Reborn").attributes).toMatchObject({ kind: ["Spell"], spellTrapType: "Normal", monsterType: undefined });
        expect(printing("Aroma Strategy (Skill Card)").attributes).toMatchObject({ kind: ["Skill"], type: "Skill Card", monsterType: undefined });
    });

    it("have a printing for each artwork, the first one with nothing said of it", () => {
        const { printings } = cards.find((card) => card.name === "Dark Magician")!;
        expect(printings).toHaveLength(9);
        expect(printings.slice(0, 3).map(({ number, variant }) => [number, variant])).toEqual([["46986414", undefined], ["46986415", "Artwork 2"], ["46986416", "Artwork 3"]]);
    });

    it("say on the page which tokens they make, and which of them is one", () => {
        expect(yugiohModule.toCard(printing("Scapegoat"))).toMatchObject({ needs_token: true, token_parts: [{ name: "Sheep Token", type_line: "Beast / Token" }] });
        expect(yugiohModule.toCard(printing("Dark Magician"))).toMatchObject({ needs_token: false, token_parts: [] });
        expect(yugiohModule.toCard(printing("Sheep Token"))).toMatchObject({ isToken: true, needs_token: false });
    });

    it("have sets with a code each", () => {
        const codes = sets.map((set) => set.id);
        expect(new Set(codes).size).toBe(codes.length);
        expect(sets).toContainEqual({ id: "LOB", name: "Legend of Blue Eyes White Dragon", released: "2002-03-08" });
    });
});

describe("its lists", () => {
    it("give every card of the source back by its name, with a quantity", () => {
        expect(cards.filter(({ name }) => {
            const [read, ...more] = list.read(`2 ${name}`).lines;
            return more.length > 0 || read?.name !== name || read.quantity !== 2 || !!read.number || !!read.ref;
        }).map(({ name }) => name)).toEqual([]);
    });

    it("read a link that is not whole as no card", () => {
        for (const text of ["ydke://", "ydke://!!!", "ydke://abc!!!", "ydke://r+PeAA==", "https://example.com/deck/1"]) {
            expect(list.read(text), text).toEqual({ lines: [], leftOut: [text] });
        }
    });

    it("read a link that a chat broke into lines", () => {
        const text = fixture("example-deck.ydke.txt");
        expect(list.read(`${text.slice(0, 60)}\n${text.slice(60)}`)).toEqual(list.read(text));
    });

    it("tell headings from cards", () => {
        for (const text of ["#main", "#EXTRA ", "!side", "Main Deck (40)", "Main:", "Side Deck: 15", "extra deck", "Monsters:", "Spell Cards (12)", "Traps", "== SPELL CARDS (9 cards) =="]) {
            expect(list.read(text), text).toEqual({ lines: [], leftOut: [] });
        }
        for (const text of ["Monster Reborn", "Spell of Mask", "Trap Hole", "Extra Net"]) expect(list.read(text).lines, text).toHaveLength(1);
    });

    it("say nothing of numbers that are no passcode", () => {
        for (const text of ["40", "0", "000", "1234567890", "-----"]) expect(line(text), text).toBeNull();
    });

    it("write an artwork's passcode only where the name does not give it", () => {
        const card = { name: "Dark Magician", set: "LOB", number: "46986414", lang: "en", ref: "46986414" };
        expect(list.write!(card, 3)).toBe("3 Dark Magician");
        expect(list.write!({ ...card, ref: "46986415", variant: "Artwork 2" }, 1)).toBe("1 Dark Magician [46986415]");
    });
});

describe("its deck pages", () => {
    const address = "https://ygoprodeck.com/deck/an-example-deck-1";

    it("are asked for by one address, however the link is written", async () => {
        const asked: string[] = [];
        const tools = { fetchText: async () => "", fetchJson: async <T,>(url: string) => { asked.push(url); return { main: "\"483\",\"483\"" } as T; } };
        for (const url of [address, `${address}/`, `${address}?utm=1`, `${address}#comments`, "http://www.ygoprodeck.com/deck/An-Example-Deck-1", "ygoprodeck.com/deck/an-example-deck-1"]) {
            expect(deckPages.matches(url), url).toBe(true);
            expect((await deckPages.read(url, tools)).lines).toMatchObject([{ ref: "483", quantity: 2, section: "Main" }]);
        }
        expect(new Set(asked)).toEqual(new Set([address]));
    });

    it("are no other pages of the site", () => {
        for (const url of ["https://ygoprodeck.com/card/raimei-1", "https://ygoprodeck.com/deck/", "https://ygoprodeck.com.example.com/deck/a-1", `${address}/edit`]) expect(deckPages.matches(url), url).toBe(false);
    });
});
