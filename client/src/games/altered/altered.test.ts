/** What is Altered's own: the whole card list as it is shipped, versions and languages, what is offered for a unique card, where pictures are, and its lines. */
import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { gameFolder } from "../recordedAnswers.testutil";
import { nameKey } from "../shared/names";
import type { Printing } from "../types";
import { bulk, isSet } from "./bulk";
import { COMMIT, alteredIdentity, pictureAddress } from "./description";
import { alteredModule, build, inLanguage, offers } from "./index";
import { alteredDb, line } from "./list";

const text = fs.readFileSync(path.join(gameFolder("altered"), "data", "cards.json"), "utf-8");
const records = bulk.read([text]);
const { cards, sets } = build(records);
const prints = cards.flatMap(({ printings }) => printings);
const card = (name: string) => cards.find((one) => one.name === name)!;
const print = (id: string) => prints.find(({ ref }) => ref.id === id)!;
const ids = (name: string) => card(name).printings.map(({ ref }) => ref.id);
const inFull = (address: string) => address.replace(/^.*\/assets\//, "");
const pictureIn = (one: Printing, lang: string) => inFull(inLanguage(one, lang).pictures![0].full);

describe("the card list that comes with the app", () => {
    it("is whole, and every record has its form", () => {
        expect(records).toHaveLength(2269);
        expect(records.filter((record) => !bulk.isRecord(record))).toEqual([]);
        expect([cards.length, prints.length, sets.length]).toEqual([2250, 3388, 19]);
        expect(JSON.stringify(records).length).toBeLessThan(bulk.maxBytes);
        expect(Math.abs(text.length / bulk.bytes - 1)).toBeLessThan(0.05);
    });

    it("is refused when it is of another state of the repository than the pictures", () => {
        expect(() => bulk.read([text.replace(COMMIT, "0123456")])).toThrow();
    });

    it("has a name for each card that no other has, and an id for each printing", () => {
        expect(new Set(cards.map(({ name }) => nameKey(name))).size).toBe(cards.length);
        expect(new Set(prints.map(({ ref }) => ref.id)).size).toBe(prints.length);
        expect(new Set(prints.map(({ pictures }) => pictures![0].full)).size).toBe(prints.length);
    });

    it("has no number that two cards share", () => {
        const byNumber = new Map<string, Set<string>>();
        for (const { name, number } of prints) byNumber.set(number, (byNumber.get(number) ?? new Set()).add(name));
        expect([...byNumber].filter(([, names]) => names.size > 1)).toEqual([]);
        expect(print("ALT_CORE_P_AX_01_C").number).toBe("AX-01-C");
    });

    it("knows every set of its printings, and every token its cards make", () => {
        expect(prints.filter(({ setName }) => !setName)).toEqual([]);
        const made = [...new Set(cards.flatMap(({ makes }) => makes ?? []))];
        expect(made.length).toBeGreaterThan(10);
        expect(made.filter((name) => card(name)?.printings[0].attributes.token !== true)).toEqual([]);
    });

    it("names only values its filters have", () => {
        for (const filter of [...alteredModule.pageFilters, ...alteredModule.sources[0].filters]) {
            if (filter.options === "from-results") continue;
            const values = new Set(prints.map(({ attributes }) => attributes[filter.field]));
            expect([...values].sort(), filter.id).toEqual(filter.options.map(({ value }) => value).sort());
        }
    });
});

describe("cards and versions", () => {
    it("stand side by side, by set, faction and number", () => {
        const names = cards.map(({ name }) => name);
        const at = names.indexOf("Kelon Elemental (C)");
        expect(names.slice(at, at + 3)).toEqual(["Kelon Elemental (C)", "Kelon Elemental (R1)", "Kelon Elemental (R2)"]);
        expect(names[0]).toBe("Sierra & Oddball");
    });

    it("are what their version says: another faction, another picture", () => {
        expect(print("ALT_CORE_B_AX_04_R2")).toMatchObject({
            name: "Kelon Elemental (R2)", set: "CORE", setName: "Beyond the Gates", number: "BTG-010-F", rarity: "Rare",
            attributes: { type: "Character - Elemental", kind: "Character", subtype: ["Elemental"], faction: "Muna", version: "R2", cost: 2, edition: "Standard" },
        });
        expect(card("Kelon Elemental (C)").printings[0].attributes.faction).toBe("Axiom");
    });

    it("have the usual printing first, numbered copies last", () => {
        expect(ids("Kelon Elemental (C)")).toEqual(["ALT_CORE_B_AX_04_C", "ALT_COREKS_B_AX_04_C", "ALT_DUSTERTOP_P_AX_04_C"]);
        const sol = ids("Sol & Halua");
        expect([sol.length, sol[0], sol.at(-1)]).toEqual([35, "ALT_CYCLONE_B_BR_65_C", "ALT_DUSTERCB_P_BR_65_C_XXX"]);
        expect(print("ALT_DUSTERCB_P_BR_65_C_007")).toMatchObject({ variant: "Numbered 007/030", promo: true });
        expect(print("ALT_ALIZE_A_MU_35_C").variant).toBe("Alternate art");
        // The same card and number, printed twice: only this tells one from the other
        expect(print("ALT_COREKS_B_AX_04_C")).toMatchObject({ set: "COREKS", number: "BTG-010-C", variant: "Kickstarter edition" });
        expect(print("ALT_CORE_B_AX_04_C").variant).toBeUndefined();
    });

    it("bring their tokens", () => {
        expect(alteredModule.toCard(print("ALT_CORE_B_AX_01_C"))).toMatchObject({ needs_token: true, token_parts: [{ name: "Brassbug", type_line: "Token Character" }] });
        expect(alteredModule.toCard(print("ALT_CORE_B_OR_31_C"))).toMatchObject({ name: "Ordis Recruit", isToken: true, needs_token: false });
    });
});

describe("a printing in another language", () => {
    it("has its name and its picture in it", () => {
        const kelon = print("ALT_CORE_B_AX_04_R1");
        expect(inLanguage(kelon, "fr")).toMatchObject({ name: "Élémentaire de Kélon (R1)", lang: "fr", ref: { id: "ALT_CORE_B_AX_04_R1" } });
        expect(pictureIn(kelon, "it")).toMatch(/^CORE\/CARDS\/ALT_CORE_B_AX_04\/it_IT\/[0-9a-f]{32}\.jpg#ALT_CORE_B_AX_04_R1$/);
        expect(inLanguage(kelon, "en")).toBe(kelon);
        expect(inLanguage(kelon, "ja")).toBe(kelon);
    });

    it("stays the English one where there is no picture in it", () => {
        const gull = print("ALT_FUGUE_B_AX_131_C");
        expect(inLanguage(gull, "it")).toBe(gull);
        expect(gull).toMatchObject({ name: "Trailing Seagull (C)", lang: "en" });
        expect(inLanguage(gull, "fr").lang).toBe("fr");
        // Its other languages have the English picture again
        for (const id of ["ALT_DUSTERTOP_P_OR_42_C", "ALT_CORE_P_OR_01_C", "ALT_WCS25_P_AX_01_C", "ALT_DUSTERCB_P_MU_86_R1"]) expect(inLanguage(print(id), "fr"), id).toBe(print(id));
    });

    it("always has a picture in the folder of its language", () => {
        const folders = { fr: "fr_FR", de: "de_DE", es: "es_ES", it: "it_IT" };
        for (const [lang, folder] of Object.entries(folders)) {
            const wrong = prints.map((one) => inLanguage(one, lang)).filter((one) => !one.pictures![0].full.includes(one.lang === lang ? `/${folder}/` : "/en_US/"));
            expect(wrong).toEqual([]);
        }
    });
});

describe("the pictures", () => {
    const [source] = alteredIdentity.sources;
    const address = (lang: string) => pictureAddress(`CORE/CARDS/ALT_CORE_B_AX_04/${lang}/4187ecad6c030eae62446f153489f11e`, "ALT_CORE_B_AX_04_R1");

    it("are at two more places: a mirror, and the publisher's site in English and French", () => {
        expect(source.alternatives!(address("en_US"))).toEqual([
            `https://cdn.jsdelivr.net/gh/AlteredEquinox/cards-nonunique@${COMMIT}/assets/CORE/CARDS/ALT_CORE_B_AX_04/en_US/4187ecad6c030eae62446f153489f11e.jpg`,
            "https://www.altered.gg/cards/CORE/en-us/ALT_CORE_B_AX_04_R1.jpg",
        ]);
        expect(source.alternatives!(address("fr_FR"))[1]).toBe("https://www.altered.gg/cards/CORE/fr-fr/ALT_CORE_B_AX_04_R1.jpg");
        expect(source.alternatives!(address("it_IT"))).toHaveLength(1);
        for (const other of source.alternatives!(address("en_US"))) expect(source.alternatives!(other)).toEqual([]);
    });

    it("are its own only in its own part of hosts that many share", () => {
        expect(source.owns(address("en_US"))).toBe(true);
        for (const other of ["https://cdn.jsdelivr.net/npm/a-package/card.jpg", "https://raw.githubusercontent.com/someone/cards/main/card.jpg", "https://www.altered.gg/en-us/cards"]) expect(source.owns(other)).toBe(false);
    });

    it("may not be given to an AI", () => expect(source.noAi).toBe(true));
});

describe("a line", () => {
    it.each([
        ["3 ALT_CORE_B_YZ_07_R1", { quantity: 3, ref: "ALT_CORE_B_YZ_07_R1", set: "CORE" }],
        ["alt_dustercb_p_br_65_c_007", { ref: "ALT_DUSTERCB_P_BR_65_C_007" }],
        ["1 ALT_CORE_B_YZ_07_U_6680", { quantity: 1, ref: "ALT_CORE_B_YZ_07_U_6680" }],
        ["1x Lyra Thespian (R,F)", { quantity: 1, name: "Lyra Thespian", variant: "R2" }],
        ["Lyra Thespian (f)", { name: "Lyra Thespian", variant: "R2" }],
        ["2 Raksha (E)", { quantity: 2, name: "Raksha", variant: "E" }],
        ["2 BTG-010-R-FR", { quantity: 2, number: "BTG-010-R", lang: "fr" }],
        ["WCS26-S-011-T", { number: "WCS26-S-011-T" }],
        ["3x X Marks the Spot (c)", { quantity: 3, name: "X Marks the Spot", variant: "C" }],
        ["1 FarFetch 2.0", { quantity: 1, name: "FarFetch 2.0" }],
    ])("%s", (written, read) => expect(line(written)).toMatchObject(read));

    it.each(["", "3", "(c)", "--"])("is no card: \"%s\"", (written) => expect(line(written)).toBeNull());

    it("reads every id and every number there is", () => {
        const { read } = alteredModule.list!;
        expect(prints.filter(({ ref }) => read(`1 ${ref.id}`).lines[0]?.ref !== ref.id)).toEqual([]);
        expect(prints.filter(({ number, ref }) => !/^ALT_CORE_P_/.test(ref.id) && line(number)?.number !== number).map(({ number }) => number)).toEqual([]);
    });

    it("under a heading in French is in the same part of the deck", () => {
        const { lines, leftOut } = alteredModule.list!.read("Héros\n1 Teija & Nauraa\nPersonnages (3)\n3 Dracaena (c)\nSorts :\n2 Nurture");
        expect(lines.map(({ section }) => section)).toEqual(["Hero", "Characters", "Spells"]);
        expect(leftOut).toEqual([]);
    });

    it("is written with the id, and with the name for a card without one", () => {
        const { write } = alteredModule.list!;
        expect(write!({ name: "Kelon Elemental (R1)", ref: "ALT_CORE_B_AX_04_R1" }, 3)).toBe("3 ALT_CORE_B_AX_04_R1");
        expect(write!({ name: "Kelon Elemental (R1)" }, 1)).toBe("1 Kelon Elemental (R1)");
    });
});

describe("what is offered for an id that is no printing", () => {
    const offered = (ref: string) => offers({ raw: ref, name: "", quantity: 1, ref }).map(({ name }) => name);

    it("is the card a unique one was made from, in its versions, and nothing for a place no card has", () => {
        expect(offered("ALT_CORE_B_YZ_07_U_6680")).toEqual(["Kadigiran Mage-Dancer (C)", "Kadigiran Mage-Dancer (R1)", "Kadigiran Mage-Dancer (R2)"]);
        expect(offered("ALT_CORE_B_AX_99_U_1")).toEqual([]);
        expect(offered("ALT_CORE_B_NE_FOILER_C")).toEqual([]);
        expect(offers({ raw: "Lightning Bolt", name: "Lightning Bolt", quantity: 1 })).toEqual([]);
    });
});

describe("a link to a deck", () => {
    const deck = "https://altered-db.com/pages/deck?id=00000000-0000-4000-8000-000000000001";

    it("is known by the deck's id", () => {
        for (const url of [deck, ` ${deck} `, deck.replace("https://", ""), `${deck}&lang=fr`]) expect(alteredDb.matches(url), url).toBe(true);
        for (const url of ["https://altered-db.com/pages/deck", "https://altered-db.com/pages/deck?id=12", deck.replace("altered-db.com", "altered-db.com.example"), "Teija & Nauraa"]) expect(alteredDb.matches(url), url).toBe(false);
    });

    it("gives no lines for an answer without cards", async () => {
        const tools = { fetchText: async () => "", fetchJson: async <T>() => ({}) as T };
        expect(await alteredDb.read(deck, tools)).toEqual({ lines: [], leftOut: [] });
    });
});

it("has sets with the names the publisher gave them", () => {
    expect(records.filter(isSet)).toHaveLength(19);
    expect(sets[0]).toEqual({ id: "CORE", name: "Beyond the Gates" });
});
