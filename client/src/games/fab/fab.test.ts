/** What is Flesh and Blood's own: how its published files become cards, which cards a line can mean, and how a card is written. */
import { describe, expect, it } from "vitest";
import { readFixture } from "../conformance/setup.testutil";
import { gameFolder } from "../recordedAnswers.testutil";
import { bulk, isSet, type FabCard } from "./bulk";
import { build, fabModule, offers } from "./index";
import { line } from "./list";
import { indexNames } from "../shared/names";

const text = (file: string) => readFixture({ module: fabModule, folder: gameFolder("fab") }, file);
const files = ["cards.js.txt", "releases.js.txt", "interfaces.js.txt"].map(text);
const records = bulk.read(files);
const { cards, sets } = build(records);
const card = (name: string) => cards.find((one) => one.name === name)!;
const record = (name: string, pitch?: number) => records.find((one): one is FabCard => !isSet(one) && one.name === name && one.pitch === pitch)!;
const ids = (name: string) => card(name).printings.map((print) => print.ref.id);

describe("the published files as cards", () => {
    it("has the colours of a name side by side, red first", () => {
        const names = cards.map(({ name }) => name);
        const at = names.indexOf("Snatch (red)");
        expect(names.slice(at, at + 3)).toEqual(["Snatch (red)", "Snatch (yellow)", "Snatch (blue)"]);
    });

    it("leaves out printings without a picture, and those that are only the other side of one", () => {
        expect(ids("Vigor")).not.toEqual([]);
        expect(files[0]).toContain('identifier:"SUP242"');
        expect(cards.flatMap(({ name }) => ids(name)).filter((id) => /_BACK$|^SUP24[0-2]$/.test(id))).toEqual([]);
        expect(files[0]).toContain('image:"HNT261-MV_BACK"');
    });

    it("gives the printing its source shows, unless that is foil or specially made", () => {
        expect(ids("Snatch (red)")[0]).toBe("SBA021");
        // Shown in another art; the newest plain one has white borders and a small picture
        expect(ids("Enlightened Strike (red)").slice(0, 2)).toEqual(["U-WTR159", "PEN320"]);
        expect(ids("Ira, Crimson Haze")[0]).toBe("U-CRU046");
        // Never one with a text in another language
        expect(cards.filter(({ printings }) => printings[0].lang !== "en").map(({ name }) => name)).toEqual([]);
        expect(card("Snatch (red)").printings.find(({ ref }) => ref.id === "ZH_FAB331-RF")?.lang).toBe("zh");
    });

    it("tells a printing by its set, its number, and how it is made", () => {
        expect(card("Snatch (red)").printings.find(({ ref }) => ref.id === "U-WTR167-RF")).toMatchObject({
            set: "WTR", setName: "Welcome to Rathe", number: "167", released: "2019-10-11", rarity: "Rare", variant: "Rainbow foil, Unlimited edition",
            pictures: [{ full: "https://content.fabrary.net/cards/U-WTR167-RF.webp" }],
            attributes: { type: "Generic Action - Attack", kind: ["Action"], class: ["Generic"], color: "Red", cost: 0, finish: "Rainbow", edition: "Unlimited" },
        });
        expect(sets.find(({ id }) => id === "WTR")).toEqual({ id: "WTR", name: "Welcome to Rathe", released: "2019-10-11" });
        expect(sets.find(({ id }) => id === "LGS")).toEqual({ id: "LGS", name: "Promos (LGS)" });
        expect(card("Dig for Souls (red)").printings[0].attributes.cost).toBe("X");
        expect(card("Gold").printings[0].attributes).toMatchObject({ token: true, color: "None" });
    });

    it("gives a two-faced card both its names and pictures, and its other side no card of its own", () => {
        const [front] = card("Invoke Azvolai (red)").printings;
        expect(front.faces).toEqual([{ name: "Invoke Azvolai (red)" }, { name: "Azvolai" }]);
        expect(front.pictures?.map(({ full }) => full)).toEqual(["UPR009", "UPR009_BACK"].map((image) => `https://content.fabrary.net/cards/${image}.webp`));
        expect(card("Azvolai")).toBeUndefined();
        expect(card("A Drop in the Ocean (blue)").printings[0].faces?.[1].name).toBe("Inner Chi (blue)");
        // A card that is on the back of another, and a card besides
        expect(ids("Hope Merchant's Hood")).not.toContain("LSS012_BACK");
        expect(card("Fabric of Hope (red)").printings[0].faces?.[1].name).toBe("Hope Merchant's Hood");
    });

    it("says which cards are read sideways, a side at a time", () => {
        expect(card("Burn Up // Shock (red)").printings[0].landscape).toEqual([true]);
        expect(card("Mistcloak Gully").printings[0].landscape).toEqual([true, false]);
        expect(cards.filter(({ printings }) => printings[0].landscape)).toHaveLength(15);
    });

    it("knows the cards a card brings, and says it on the card", () => {
        expect(card("Riches of Trōpal-Dhani (yellow)").makes).toEqual(["Gold"]);
        expect(record("Pouncing Paws").makes).toEqual([{ name: "Crouching Tiger" }]);
        expect(fabModule.toCard(card("Riches of Trōpal-Dhani (yellow)").printings[0])).toMatchObject({ needs_token: true, token_parts: [{ name: "Gold", type_line: "Generic Token - Item" }] });
        expect(fabModule.toCard(card("Gold").printings[0])).toMatchObject({ isToken: true, needs_token: false, token_parts: [] });
    });

    it("refuses a label it does not know, and a file with something to run", () => {
        expect(() => bulk.read([files[0], files[1], files[2].replace('Rarity["Majestic"]', 'Rarity["Mythic"]')])).toThrow("Rarity.Majestic");
        expect(() => bulk.read([files[0].replace('name:"Snatch"', "name:location.href"), files[1], files[2]])).toThrow();
    });
});

describe("a line", () => {
    it.each([
        ["Snatch (red)", { name: "Snatch", variant: "red" }],
        ["3x Snatch (YEL)", { quantity: 3, name: "Snatch", variant: "yellow" }],
        ["1 Soul of Existence (pur)", { quantity: 1, name: "Soul of Existence", variant: "purple" }],
        ["2x Absorb in Aether (3)", { quantity: 2, name: "Absorb in Aether", variant: "blue" }],
        ["1x 10,000 Year Reunion (red)", { quantity: 1, name: "10,000 Year Reunion", variant: "red" }],
        ["10,000 Year Reunion", { name: "10,000 Year Reunion" }],
        ["1x Burn Up || Shock (red)", { quantity: 1, name: "Burn Up // Shock", variant: "red" }],
        ["1 Backup Protocol: RED red", { quantity: 1, name: "Backup Protocol: RED red" }],
        ["1x Scar for a Scar (red) [ja_fab443-rf]", { name: "Scar for a Scar", variant: "red", ref: "JA_FAB443-RF", set: "FAB", number: "443" }],
        ["Hero: Dash I/O", { name: "Dash I/O", section: "Hero", asked: "Dash I/O" }],
    ])("%s", (written, read) => expect(line(written)).toMatchObject(read));

    it.each(["", "3", "(red)", "--", "12 / 60"])("is no card: \"%s\"", (written) => expect(line(written)).toBeNull());
});

describe("a paste", () => {
    const { read } = fabModule.list!;

    it("without headings puts only the hero under one", () => {
        expect(read("Hero: Dash I/O\n1x Edge of Autumn").lines.map(({ name, section }) => [name, section])).toEqual([["Dash I/O", "Hero"], ["Edge of Autumn", undefined]]);
    });

    it("from an official page can have its numbers on lines of their own", () => {
        const apart = text("official-page.txt").replace(/^(\d+x) /gm, "$1\n");
        const [a, b] = [read(apart), read(text("official-page.txt"))];
        expect(a.lines).toEqual(b.lines);
        expect(a.leftOut).toEqual([]);
    });

    it("from an official page keeps a hero that is not among the cards, and a heading after a fact without a value", () => {
        const page = "Rank\nHero\nDash I/O\nHero / Weapon / Equipment (1)\n1x Edge of Autumn\nPitch 1\n2x Snatch (red)";
        expect(read(page).lines.map(({ name, section }) => [name, section])).toEqual([["Dash I/O", "Hero"], ["Edge of Autumn", "Arena cards"], ["Snatch", "Deck cards"]]);
        expect(read("Format\nHero / Weapon / Equipment\n1x Edge of Autumn").lines[0].section).toBe("Arena cards");
    });

    it("says what it leaves out", () => {
        expect(read("Sideboard plan\n3x Snatch (red)\nFormat\nHero").leftOut).toEqual(["Sideboard plan"]);
    });

    it("of both sides of a card is that card", () => {
        const names = indexNames(cards.map((one) => ({ item: one, names: [one.name, ...(one.aliases as string[])] })));
        for (const { name } of read("3 Invoke Azvolai // Azvolai red | 1 Invoke Azvolai // Azvolai | 1 Azvolai |").lines) {
            expect((names.exact(name)[0] ?? names.loose(name)[0]).name, name).toBe("Invoke Azvolai (red)");
        }
    });
});

describe("what is offered for a line that is no card", () => {
    const names = indexNames(cards.map((one) => ({ item: one, names: [one.name, ...(one.shared ? [one.shared] : [])] })));
    const offered = (written: string) => offers({ raw: written, quantity: 1, name: "", ...line(written) }, names).map(({ name }) => name);

    it("is the name in the colours it has, or the cards with it on one half, in the colour asked for if there are any", () => {
        expect(offered("Snatch purple")).toEqual(["Snatch (red)", "Snatch (yellow)", "Snatch (blue)"]);
        expect(offered("Burn Up (red)")).toEqual(["Burn Up // Shock (red)"]);
        expect(offered("Burn Up (blue)")).toEqual(["Burn Up // Shock (red)"]);
        expect(offered("Burn Up red")).toEqual(["Burn Up // Shock (red)"]);
        expect(offered("Shock (blue)")).toEqual(["Regrowth // Shock (blue)"]);
        expect(offered("Shock")).toHaveLength(6);
        expect(offered("Lightning Bolt")).toEqual([]);
    });
});

describe("a card written as a line", () => {
    const write = (name: string, id = ids(name)[0]) => {
        const { ref, set, number } = card(name).printings.find((print) => print.ref.id === id)!;
        return fabModule.list!.write!({ name, set, number, lang: "en", ref: ref.id }, 2);
    };

    it("names its printing only when the name alone would bring another", () => {
        expect(write("Snatch (red)")).toBe("2x Snatch (red)");
        expect(write("Snatch (red)", "U-WTR167-RF")).toBe("2x Snatch (red) [U-WTR167-RF]");
        // A token whose name is shared by cards with a colour
        expect(write("Hyper Driver")).toBe("2x Hyper Driver [AMX028]");
        expect(write("Hyper Driver (red)")).toBe("2x Hyper Driver (red)");
    });

    it("names the printing of a card the person renamed", () => {
        expect(fabModule.list!.write!({ name: "My Snatch", set: "SBA", number: "021", ref: "SBA021" }, 1)).toBe("1x My Snatch [SBA021]");
        expect(fabModule.list!.write!({ name: "Snatch (red)", set: "SBA", number: "021" }, 1)).toBe("1x Snatch (red) [SBA021]");
    });
});
