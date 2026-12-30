/** What is this game's own: its records put right, its cards, its lines, codes and links. */
import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { gameFolder } from "../recordedAnswers.testutil";
import { build, lorcanaModule } from ".";
import { bulk } from "./bulk";
import { lorcast } from "./description";
import { dreamborn, list } from "./list";

const fixture = (name: string) => fs.readFileSync(path.join(gameFolder("lorcana"), "fixtures", name), "utf-8");
const text = fixture("cards.json");
type Row = Record<string, unknown> & { set: { code: string }; collector_number: string };
const rows = (JSON.parse(text) as { results: Row[] }).results;
const records = bulk.read([text]);
const { cards, sets } = build(records);
const at = (where: string) => records.find(({ set, number }) => `${set}/${number}` === where);
const printingsOf = (name: string) => cards.find((card) => card.name === name)!.printings.map(({ set, number }) => `${set}/${number}`);
/** The records with the first row changed. */
const withRow = (change: Record<string, unknown>) => bulk.read([JSON.stringify({ results: [{ ...rows[0], ...change }, ...rows.slice(1)] })]);

describe("the records", () => {
    it("give a card one name, however the source writes it from one printing to the next", () => {
        expect(at("4/196")?.name).toBe("I Find 'Em, I Flatten 'Em");
        expect(at("Coconut/21")).toMatchObject({ name: "Aladdin & Genie", version: "Mischievous Pals" });
        expect(at("3/94")?.name).toBe("Has Set My Heaaaaaaart . . .");
        expect(at("2/43")).toMatchObject({ name: at("11/58")!.name });
    });

    it("put the usual printing first: the newest plain one, then enchanted and the like, promotion cards, test cards", () => {
        expect(printingsOf("Elsa - Snow Queen")).toEqual(["9/53", "1/41", "9/210", "P2/38", "P1/3"]);
        expect(printingsOf("Aladdin & Genie - Mischievous Pals")).toEqual(["13/59", "13/232", "Coconut/21"]);
        // In one set, by number: the plain frame before the decorated one
        expect(printingsOf("Bolt - Superdog").slice(0, 2)).toEqual(["7/4", "7/223"]);
        expect(printingsOf("Dalmatian Puppy - Tail Wagger")).toEqual(["8/38", "3/4a", "3/4b", "3/4c", "3/4d", "3/4e"]);
        expect(printingsOf("The Vine Maw - Final Foe")).toEqual(["Q3/6"]);
    });

    it("say what sets a printing apart", () => {
        const variants = Object.fromEntries(["9/53", "1/41", "9/210", "P1/3", "Coconut/21", "7/4", "7/223", "3/4c", "8/125", "8/125f", "P1/25ja", "P2/24B", "14/242"].map((where) => [where, at(where)?.variant]));
        expect(variants).toEqual({
            "9/53": undefined, "1/41": undefined, "9/210": "Epic", "P1/3": "Promo", "Coconut/21": "Beta test card", "7/4": undefined, "7/223": "Decorated frame",
            "3/4c": "Artwork C", "8/125": undefined, "8/125f": "Foil version", "P1/25ja": "Promo, Japanese", "P2/24B": "Enchanted", "14/242": "Iconic",
        });
    });

    it("have both inks of a card of two, wherever the source says them, and none for a card without", () => {
        expect(at("7/54")?.ink).toEqual(["Amethyst", "Ruby"]);
        expect(at("9/53")?.ink).toEqual(["Amethyst"]);
        expect(at("1/41")?.ink).toEqual(["Amethyst"]);
        expect(at("Q3/6")?.ink).toBeUndefined();
    });

    it("tell a song from an action", () => {
        expect(at("1/128")?.type).toBe("Song");
        expect(at("1/130")?.type ?? at("13/201")?.type).toBe("Action");
    });

    it("leave out a card without a picture, or with one that is not named by its id, and refuse what is not the list", () => {
        expect(withRow({ image_uris: undefined })).toHaveLength(records.length - 1);
        expect(withRow({ id: "crd_00000000000000000000000000000000" })).toHaveLength(records.length - 1);
        expect(() => bulk.read(["{}"])).toThrow();
        expect(() => bulk.read(["<html>"])).toThrow();
        expect(withRow({ type: ["Vehicle"] }).every(bulk.isRecord)).toBe(false);
    });
});

describe("the cards", () => {
    it("are asked about by the name alone, and an action's name is all of it", () => {
        expect(cards.filter(({ shared }) => shared === "Elsa")).toHaveLength(13);
        expect(cards.find(({ name }) => name === "Be Prepared")?.shared).toBeUndefined();
    });

    it("have their sets, the oldest first", () => {
        expect(sets[sets.length - 1]).toMatchObject({ released: "2026-10-16" });
        expect(sets).toContainEqual({ id: "1", name: "The First Chapter", released: "2023-08-18" });
        expect(new Set(sets.map(({ id }) => id)).size).toBe(sets.length);
    });

    it("say which are read sideways", () => {
        const print = cards.find(({ name }) => name === "Agrabah - Marketplace")!.printings[0];
        expect(print.landscape).toEqual([true]);
        expect(lorcanaModule.sources[0].turnsLandscape).toBeUndefined();
    });
});

describe("the pictures", () => {
    const picture = (name: string, size: "full" | "thumb") => lorcanaModule.sources[0].pictureUrl(cards.find((card) => card.name === name)!.printings[0], size)!;

    it("are the largest there is, which the card list does not name, then the one it does", () => {
        const full = picture("Elsa - Snow Queen", "full");
        expect(full).toMatch(/^https:\/\/cards\.lorcast\.io\/card\/digital\/full\/crd_[0-9a-f]{32}\.jpg\?\d+$/);
        const large = lorcast.alternatives!(full);
        expect(large).toEqual([full.replace("/full/", "/large/").replace(".jpg", ".avif")]);
        expect(text).toContain(large[0]);
        expect(lorcast.alternatives!(large[0])).toEqual([]);
    });

    it("are small ones in the window, or large ones for a card that has no small one", () => {
        expect(text).toContain(picture("Elsa - Snow Queen", "thumb"));
        expect(picture("Elsa - Snow Queen", "thumb")).toContain("/normal/");
        const challenge = cards.flatMap(({ printings }) => printings).find(({ set, number }) => set === "cp" && number === "42")!;
        expect(lorcanaModule.sources[0].pictureUrl(challenge, "thumb")).toContain("/large/");
    });
});

describe("a line", () => {
    it("is written with the printing's set and number, and reads back", () => {
        const written = list.write!({ name: "Elsa - Snow Queen", set: "1", number: "41" }, 4);
        expect(written).toBe("4 Elsa - Snow Queen (1-41)");
        expect(list.read(written).lines).toMatchObject([{ quantity: 4, name: "Elsa - Snow Queen", set: "1", number: "41" }]);
        expect(list.write!({ name: "Elsa - Snow Queen" }, 1)).toBe("1 Elsa - Snow Queen");
    });

    it("has a printing of any set", () => {
        for (const [set, number] of [["P1", "25ja"], ["Coconut", "7"], ["D23", "1"], ["8", "125f"], ["P2", "24B"]]) {
            expect(list.read(`1 Mickey Mouse - True Friend (${set}-${number})`).lines, set).toMatchObject([{ name: "Mickey Mouse - True Friend", set, number }]);
        }
    });

    it("can begin with a number that is part of the name", () => {
        expect(list.read("99 Puppies").lines).toMatchObject([{ quantity: 1, name: "99 Puppies" }]);
        expect(list.read("2 99 Puppies\n1 4*TOWN - Made by the Vine").lines).toMatchObject([{ quantity: 2, name: "99 Puppies" }, { quantity: 1, name: "4*TOWN - Made by the Vine" }]);
    });
});

describe("a code", () => {
    it("is every card of a list", () => {
        const code = "RGFzaCBQYXJyX0RvZGdlYmFsbCBEeW5hbW8kNHxCZWFzdCdzIENhc3RsZV9XaW50ZXIgR2FyZGVucyQyfA==";
        const two = [{ quantity: 4, name: "Dash Parr - Dodgeball Dynamo" }, { quantity: 2, name: "Beast's Castle - Winter Gardens" }];
        expect(list.read(code)).toMatchObject({ lines: two, leftOut: [] });
        expect(list.read(atob(code)).lines).toMatchObject(two);
        expect(list.read(`https://inktable.net/lor/import?id=${encodeURIComponent(code)}`).lines).toMatchObject(two);
    });

    it("has letters with accents, in either way of writing them", () => {
        const plain = "Te Kā_Elemental Terror$1|Mamá Coco_Visiting the Park$2|";
        const code = btoa(String.fromCharCode(...new TextEncoder().encode(plain)));
        expect(list.read(code).lines).toMatchObject([{ name: "Te Kā - Elemental Terror" }, { quantity: 2, name: "Mamá Coco - Visiting the Park" }]);
        expect(list.read(btoa("Mamá Coco_Visiting the Park$2|")).lines).toMatchObject([{ quantity: 2, name: "Mamá Coco - Visiting the Park" }]);
    });

    it("is not a name that could be one", () => {
        for (const name of ["Overwhelm", "Regenerate", "Uproot12"]) expect(list.read(name).lines, name).toMatchObject([{ quantity: 1, name }]);
        expect(list.read(btoa("Elsa_Snow Queen$4|and more")).lines).toHaveLength(1);
    });
});

describe("a deck's page", () => {
    const page = fixture("deck.html");
    const read = (answer: string, url = "https://dreamborn.ink/decks/abcdeabcdeabcdeabcde") => {
        const asked: string[] = [];
        const reading = dreamborn.read(url, {
            fetchText: async (address) => { asked.push(address); return answer; },
            fetchJson: async () => { throw new Error("not asked"); },
        });
        return { asked, reading };
    };

    it("gives the printings of the deck", async () => {
        const { asked, reading } = read(page, "www.dreamborn.ink/fr/decks/abcdeabcdeabcdeabcde?view=list");
        const { lines, leftOut } = await reading;
        expect(asked).toEqual(["https://dreamborn.ink/decks/abcdeabcdeabcdeabcde"]);
        expect(leftOut).toEqual([]);
        expect(lines).toHaveLength(5);
        expect(lines[1]).toEqual({ raw: "2 Elsa - Snow Queen (1-41)", asked: "Elsa - Snow Queen (1-41)", quantity: 2, name: "Elsa - Snow Queen", set: "1", number: "41" });
        expect(lines[2]).toMatchObject({ quantity: 3, name: "Be Prepared", set: "1", number: "128" });
    });

    it("gives its cards by name when it no longer says their printings", async () => {
        const { lines } = await read(page.replace("\"cardModels\"", "\"models\"")).reading;
        expect(lines).toHaveLength(5);
        expect(lines[0]).toEqual({ raw: "4 Elsa - Snow Queen", asked: "Elsa - Snow Queen", quantity: 4, name: "Elsa - Snow Queen" });
    });

    it("says so when there is no list on it", async () => {
        for (const answer of ["<html></html>", page.replace("[{\"data\"", "[[{\"data\""), page.replace("\"pbCode\"", "\"code\"")]) {
            await expect(read(answer).reading).rejects.toThrow("No list was found on this page of Dreamborn");
        }
    });

    it("is known by its address", () => {
        for (const url of ["https://dreamborn.ink/decks/abcdeabcdeabcdeabcde", "dreamborn.ink/decks/abcdeabcdeabcdeabcde#top"]) expect(dreamborn.matches(url), url).toBe(true);
        for (const url of ["https://dreamborn.ink/decks", "https://dreamborn.ink/cards/elsa", "https://dreamborn.ink.example/decks/abcdeabcdeabcdeabcde", "4 Elsa - Snow Queen"]) expect(dreamborn.matches(url), url).toBe(false);
    });
});
