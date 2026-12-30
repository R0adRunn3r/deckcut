/** What is this game's own: which printing is the usual one, what tells its printings apart, their pictures, the tokens of a card. */
import { describe, expect, it } from "vitest";
import { parseImageIdFromUrl } from "@/helpers/imageHelper";
import { tellApart } from "@/components/common/tellApart";
import type { ListLine } from "../types";
import { build, narrow, sorceryModule } from ".";
import { bulk, type SorceryCard } from "./bulk";
import { curiosa, pictureAddress } from "./description";
import { line } from "./list";
import list from "./fixtures/cards.json?raw";
import somePictures from "./fixtures/pictures.json?raw";
import everyPicture from "./data/pictures.json";
import { ruleAccepts } from "../../../../shared/relay/match";
import { RELAY_RULES } from "../../../../shared/relay/rules.generated";

const records = bulk.read([list, somePictures]);
const { cards, sets } = build(records);
const cardOf = (name: string) => cards.find((card) => card.name === name)!;
const ids = (name: string) => cardOf(name).printings.map(({ ref }) => ref.id);

type Pictures = Record<string, [file: string, width: number]>;
type Row = { name: string; slug: string; engine: object; printings: { slug: string; meta: object }[] };
const rows = JSON.parse(list) as Row[];
const abundance = rows.find(({ name }) => name === "Abundance")!;
/** The first printing of a card that has these, with these widths of their pictures */
const firstOf = (widths: Record<string, number>, finishes: Record<string, string> = {}): string => {
    const [first] = abundance.printings;
    const row = {
        ...abundance,
        printings: Object.keys(widths).map((slug) => ({ ...first, slug, set: { code: slug.slice(0, 3), name: "A set" }, meta: { ...first.meta, finish: finishes[slug] ?? "Standard" } })),
    };
    const pictures = Object.fromEntries(Object.entries(widths).map(([slug, width]) => [slug, ["x".repeat(33), width]]));
    return (bulk.read([JSON.stringify([row]), JSON.stringify(pictures)])[0] as SorceryCard).prints[0].id;
};

describe("the usual printing of a card", () => {
    it("has a picture that prints sharp, where one has", () => {
        expect(firstOf({ "001-abundance-b-s": 380, "004-abundance-b-s": 744 })).toBe("004-abundance-b-s");
        expect(firstOf({ "001-abundance-b-s": 380, "999-abundance-op-f": 744 }, { "999-abundance-op-f": "Foil" })).toBe("999-abundance-op-f");
    });

    it("is no foil and no promotion card where another is as sharp", () => {
        expect(firstOf({ "006-abundance-b-f": 744, "999-abundance-d-s": 744, "006-abundance-b-s": 744 }, { "006-abundance-b-f": "Foil" })).toBe("006-abundance-b-s");
    });

    it("is a rainbow foil, which shows no rules, only when the card has nothing else", () => {
        expect(firstOf({ "999-abundance-op-rf": 744, "001-abundance-b-s": 380 }, { "999-abundance-op-rf": "Rainbow" })).toBe("001-abundance-b-s");
        expect(ids("Avatar of Air").at(-1)).toBe("999-avatar_of_air-op-rf");
    });
});

describe("a card's printings", () => {
    it("are left out without a picture", () => {
        expect(ids("Persecutor")).toEqual(expect.arrayContaining(["006-persecutor-b-s", "006-persecutor-b-f"]));
        expect(ids("Persecutor")).not.toContain("999-persecutor-d-f");
    });

    it("say their set, product and finish, and the picture where there are several", () => {
        const variants = (name: string) => cardOf(name).printings.map(({ variant }) => variant);
        expect(variants("Abundance")).toEqual(["Beta, Booster", "Alpha, Booster", "Beta, Booster foil", "Alpha, Booster foil"]);
        expect(variants("Sorcerer")).toEqual(expect.arrayContaining(["Beta, Box topper foil", "Promo, Organized play rainbow foil", "Promo, Kickstarter"]));
        expect(variants("Frog")).toEqual(expect.arrayContaining(["Gothic, Box topper", "Beta, Box topper, blue", "Alpha, Box topper, red"]));
    });

    it("are told apart under their pictures by that alone", () => {
        for (const { name, printings } of cards) {
            const versions = printings.map(({ variant }) => variant);
            expect(new Set(versions).size, name).toBe(versions.length);
        }
        const words = tellApart(cardOf("Abundance").printings);
        expect(words.get(cardOf("Abundance").printings[0])).toEqual({ place: "002 · abundance-b-s", version: "Beta, Booster" });
    });

    it("of one finish are those a line that says a finish means", () => {
        const asked = (variant?: string): ListLine => ({ raw: "", name: "Abundance", quantity: 1, variant });
        const abundance = cardOf("Abundance");
        expect(narrow(asked("foil"), [abundance])[0].printings.map(({ ref }) => ref.id)).toEqual(["002-abundance-b-f", "001-abundance-b-f"]);
        expect(narrow(asked("rainbow"), [abundance])).toEqual([]);
        expect(narrow(asked(), [abundance])).toEqual([abundance]);
    });

    it("of a card read sideways say so, though their files lie upright", () => {
        expect(cardOf("Arid Desert").printings.every(({ landscape }) => landscape?.[0])).toBe(true);
        expect(cardOf("Abundance").printings.some(({ landscape }) => landscape)).toBe(false);
        expect(curiosa.turnsLandscape).toBeUndefined();
    });
});

describe("its pictures", () => {
    it("of a two-faced card are two files, told apart by their addresses", () => {
        const [front, back] = cardOf("Druid").printings[0].pictures!;
        expect([front, back].map(({ full }) => curiosa.isSecondFace!(full))).toEqual([false, true]);
        const files = Object.entries(everyPicture as unknown as Pictures);
        for (const [name, [file]] of files) expect(curiosa.isSecondFace!(pictureAddress("full", file)), name).toBe(name.endsWith("-r"));
        // The folder calls this one "foot_soldiers"
        expect(cardOf("Foot Soldier").printings.find(({ ref }) => ref.id === "004-foot_soldier-bt-s")?.pictures).toHaveLength(2);
        expect(cardOf("Foot Soldier").printings.filter(({ faces }) => faces)).toHaveLength(1);
    });

    it("are known for every file of the folder, each at an address that a card can store", () => {
        const files = Object.entries(everyPicture as unknown as Pictures);
        expect(files.length).toBeGreaterThan(3_200);
        for (const [name, [file, width]] of files) {
            const address = pictureAddress("full", file);
            expect(curiosa.owns(address), name).toBe(true);
            expect(parseImageIdFromUrl(address)).toBe(address);
            expect(width).toBeGreaterThan(300);
        }
    });

    it("are all the relay fetches of their host: no other file there, though its address is like theirs", () => {
        const taken = (address: string) => RELAY_RULES.some((rule) => ruleAccepts(rule, address));
        for (const [name, [file]] of Object.entries(everyPicture as unknown as Pictures)) {
            expect(taken(pictureAddress("full", file)) && taken(pictureAddress("thumb", file)), name).toBe(true);
        }
        const [[, [file]]] = Object.entries(everyPicture as unknown as Pictures);
        for (const other of ["x".repeat(33), `${file.slice(0, -1)}${file.endsWith("a") ? "b" : "a"}`, file.toLowerCase()]) {
            expect(curiosa.owns(pictureAddress("full", other)), "the app would ask for it").toBe(true);
            expect(taken(pictureAddress("full", other)), other).toBe(false);
        }
    });

    it("are no other addresses of the same host", () => {
        for (const other of ["https://lh3.googleusercontent.com/a/picture=s0", `https://lh3.googleusercontent.com/d/${"x".repeat(33)}=w2000`, `https://drive.google.com/uc?id=${"x".repeat(33)}`]) {
            expect(curiosa.owns(other), other).toBe(false);
        }
    });
});

it("the tokens of a card are those its rules or its picture name, and not one that is only given up", () => {
    const made = (name: string) => cardOf(name).makes;
    expect(made("Border Militia")).toEqual(["Foot Soldier"]);
    expect(made("Blue Knight")).toEqual(["Lance"]);
    expect(made("Druid")).toEqual(["Bruin", "Tawny"]);
    expect(made("Bone Jumble")).toEqual([]);
    expect(made("Lance")).toEqual([]);
    expect(sorceryModule.toCard(cardOf("Lance").printings[0])).toMatchObject({ isToken: true, type_line: "Artifact" });
});

it("its sets are dated by their first cards, oldest first", () => {
    expect(sets.map(({ id, name, released }) => `${id} ${name} ${released}`)).toEqual([
        "999 Promo 2022-03-15", "001 Alpha 2023-06-22", "002 Beta 2023-10-06", "004 Arthurian Legends 2024-10-04", "005 Dragonlord 2025-07-31", "006 Gothic 2025-12-05",
        "008 Frost Mage Vs. Lavamancer 2026-11-12",
    ]);
});

describe("a line", () => {
    it("says a set by its name or its number", () => {
        for (const set of ["Alpha", "ALPHA", "001"]) expect(line(`4 Arid Desert (${set})`)).toMatchObject({ quantity: 4, name: "Arid Desert", set: "001" });
        expect(line("1 A Yeti So Shy (Frost Mage vs. Lavamancer) [foil]")).toMatchObject({ set: "008", variant: "foil" });
    });

    it("has the name of its printing in small letters, whatever it was typed in", () => {
        expect(line("006-BEGONE-B-F")).toMatchObject({ ref: "006-begone-b-f", name: "BEGONE" });
        expect(line("Begone! [006-Begone-B-F]")).toMatchObject({ ref: "006-begone-b-f", name: "Begone!" });
    });

    it("is written with its printing only when the name brings another one", () => {
        const write = (name: string, id: string) => sorceryModule.list!.write!(sorceryModule.toCard(cardOf(name).printings.find(({ ref }) => ref.id === id)!) as Parameters<NonNullable<NonNullable<typeof sorceryModule.list>["write"]>>[0], 2);
        expect(write("Begone!", "006-begone-b-s")).toBe("2 Begone!");
        expect(write("Begone!", "006-begone-b-f")).toBe("2 Begone! [006-begone-b-f]");
    });
});
