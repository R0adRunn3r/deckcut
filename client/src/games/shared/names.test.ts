import { describe, expect, it } from "vitest";
import { indexNames, looseKey, nameKey, oneSlip } from "./names";

describe("a name for comparing", () => {
    it.each([
        ["Harbor Watch", "HARBOR WATCH"],
        ["Coppélia", "Coppelia"],
        ["Issun-bōshi", "Issun-boshi"],
        ["Jarl Vetreiði", "Jarl Vetreidi"],
        ["Þórr", "thorr"],
        ["Æther Œuvre", "aether oeuvre"],
        ["Smørrebrød Straße", "smorrebrod strasse"],
        ["Łódź Đuro", "lodz duro"],
        ["ﬁre ﬂow", "fire flow"],
        ["I Find ’Em, I Flatten ‘Em", "I Find 'Em, I Flatten 'Em"],
        ["Pals - “Mischievous”", "Pals - Mischievous"],
        ["Hop–o’–my—Thumb", "Hop-o'-my-Thumb"],
        ["Wait … What", "Wait ... What"],
        ["Live☆Twin", "Live★Twin"],
        ["  odd \u00a0 \u202f spaces\t", "odd spaces"],
        ["Boum\u202f!", "Boum!"],
        ["Qui va là ? Moi : ici ; vite !", "Qui va là? Moi: ici; vite!"],
        ["Zero\u200bWidth", "ZeroWidth"],
        ["ＦＵＬＬ", "full"],
    ])("%s is %s", (a, b) => {
        expect(nameKey(a)).toBe(nameKey(b));
        expect(nameKey(a)).not.toBe("");
    });

    it.each([
        ["Harbor Watch", "HarborWatch"],
        ["Rai-Mei", "Raimei"],
        ["Fortification", "Fortification!"],
        ["Snatch (red)", "Snatch (blue)"],
        ["カ", "ガ"],
        ["ハ", "パ"],
        ["Ω7", "Ω8"],
    ])("%s is not %s", (a, b) => {
        expect(nameKey(a)).not.toBe(nameKey(b));
    });

    it("has a loose form of letters and digits, of any script", () => {
        expect(looseKey("H.E.R.O. Flash!")).toBe(looseKey("Hero Flash!!"));
        expect(looseKey("30,000-Year Turtle")).toBe("30000yearturtle");
        expect(looseKey("A || B")).toBe(looseKey("A // B"));
        expect(looseKey("青眼の白龍")).toBe("青眼の白龍");
        expect(looseKey("ガ")).not.toBe(looseKey("カ"));
        expect(looseKey("???")).toBe("");
        expect(looseKey("")).toBe("");
    });
});

describe("a typing slip", () => {
    it.each([
        ["one letter left out", "oldlighthose", "oldlighthouse"],
        ["one letter added", "oldlightthouse", "oldlighthouse"],
        ["one letter changed", "oldlightmouse", "oldlighthouse"],
        ["two neighbours swapped", "oldlighthuose", "oldlighthouse"],
        ["at the start", "ldlighthouse", "oldlighthouse"],
        ["at the end", "oldlighthousee", "oldlighthouse"],
        ["with the same digits", "number39utopja", "number39utopia"],
    ])("is %s", (_what, a, b) => {
        expect(oneSlip(a, b)).toBe(true);
        expect(oneSlip(b, a)).toBe(true);
    });

    it.each([
        ["the same name", "oldlighthouse", "oldlighthouse"],
        ["two letters", "oldlighthaise", "oldlighthouse"],
        ["two letters left out", "oldlighthse", "oldlighthouse"],
        ["two letters apart swapped", "oldlighshoute", "oldlighthouse"],
        ["seven letters", "snatchs", "snatche"],
        ["seven letters and digits", "snatchx77", "snatchy77"],
        ["eight letters and seven", "snatched", "snatche"],
        ["another number", "captainnell016", "captainnell017"],
        ["a number left out", "captainnell16", "captainnell6"],
        ["two digits swapped", "captainnell16", "captainnell61"],
        ["a digit for a letter", "captainnel1", "captainnell"],
    ])("is not %s", (_what, a, b) => {
        expect(oneSlip(a, b)).toBe(false);
        expect(oneSlip(b, a)).toBe(false);
    });
});

describe("an index of names", () => {
    const index = (...names: (string | string[])[]) => indexNames(names.map((name) => ({ item: [name].flat()[0], names: [name].flat() })));

    it("gives everything with exactly a name, in the order given, each once", () => {
        const names = index(["Nell (1)", "Nell"], ["Nell (2)", "Nell", "NELL"], "Åse");
        expect(names.exact("nell")).toEqual(["Nell (1)", "Nell (2)"]);
        expect(names.exact("ase")).toEqual(["Åse"]);
        expect(names.exact("Nel")).toEqual([]);
        expect(names.exact("")).toEqual([]);
    });

    it("gives everything with the same letters, whatever is between them", () => {
        const names = index("Rai-Mei", "Raimei", "???");
        expect(names.loose("rai mei")).toEqual(["Rai-Mei", "Raimei"]);
        expect(names.loose("???")).toEqual([]);
        expect(names.loose("!")).toEqual([]);
        expect(names.exact("???")).toEqual(["???"]);
    });

    it("corrects a slip only when one name is that near", () => {
        const names = index("Runic Reaping", "Runic Reaving", "Old Lighthouse", "Snatch");
        expect(names.corrected("Old Lighthuose")).toEqual({ name: "Old Lighthouse", items: ["Old Lighthouse"] });
        expect(names.corrected("OLD LIGHT-HOUS")).toEqual({ name: "Old Lighthouse", items: ["Old Lighthouse"] });
        expect(names.corrected("Runic Reaing")).toBeNull();
        expect(names.corrected("Snatc")).toBeNull();
        expect(names.corrected("Old Light")).toBeNull();
        expect(names.corrected("???")).toBeNull();
        // Two names with the same letters are two names
        expect(index("Hero Flash!!", "H.E.R.O. Flash!").corrected("Hero Flsh")).toBeNull();
    });

    // Pairs of real names one slip apart: what is typed between the two is neither
    it.each([
        ["Ball Breaker", "Wall Breaker", "Hall Breaker"],
        ["Cracked Bauble", "Cracker Bauble", "Crackep Bauble"],
        ["Flow Through", "Plow Through", "Slow Through"],
        ["Grasp of the Arknight", "Grasp of the Darknight", "Grasp of the Marknight"],
        ["Runic Reaping", "Runic Reaving", "Runic Reading"],
        ["Singing Steelblade", "Singeing Steelblade", "Singing Steeblade"],
        ["Magical Aid", "Magical Maid", "Magical Raid"],
        ["Mr. Incredible", "Mrs. Incredible", "Mrz. Incredible"],
        ["Clockwork Night", "Clockwork Knight", "Clockwork Bnight"],
    ])("%s and %s stay apart, and %s is not made one of them when it is near both", (a, b, typed) => {
        const names = index(a, b);
        expect(oneSlip(looseKey(a), looseKey(b))).toBe(true);
        expect(names.exact(a)).toEqual([a]);
        expect(names.exact(b)).toEqual([b]);
        const near = [a, b].filter((name) => oneSlip(looseKey(typed), looseKey(name)));
        expect(near.length).toBeGreaterThan(0);
        expect(names.corrected(typed)?.items ?? null).toEqual(near.length === 1 ? near : null);
    });

    it("corrects to the name several share, not to the longer name of one of them", () => {
        const names = index(["Harbor Watch (C)", "Harbor Watch"], ["Harbor Watch (R1)", "Harbor Watch"]);
        expect(names.corrected("Harbor Watcg")).toEqual({ name: "Harbor Watch", items: ["Harbor Watch (C)", "Harbor Watch (R1)"] });
        expect(names.corrected("Harbor Watchh")?.name).toBe("Harbor Watch");
    });

    it("finds names by their words, the nearest first", () => {
        const names = index("The Night Market", "Fortnight", "Night Marketeer", "Market by Night", "Night Market", "Åse's Boat", "H.E.R.O. Flash!", "???");
        expect(names.containing("night market", 10)).toEqual(["Night Market", "Night Marketeer", "The Night Market", "Market by Night"]);
        expect(names.containing("night", 10)).toEqual(["Night Marketeer", "Night Market", "The Night Market", "Market by Night", "Fortnight"]);
        expect(names.containing("night", 2)).toEqual(["Night Marketeer", "Night Market"]);
        expect(names.containing("ases boat", 10)).toEqual(["Åse's Boat"]);
        expect(names.containing("hero", 10)).toEqual(["H.E.R.O. Flash!"]);
        expect(names.containing("??", 10)).toEqual(["???"]);
        expect(names.containing("night boat", 10)).toEqual([]);
        expect(names.containing(" ", 10)).toEqual([]);
    });

    it("finds each thing once, by its nearest name", () => {
        const names = index(["Market (red)", "Market"], ["Old Market"], ["Market (blue)", "Market"]);
        expect(names.containing("market", 10)).toEqual(["Market (red)", "Market (blue)", "Old Market"]);
    });

    it("suggests names that start so, as they are written, each once", () => {
        const names = index(["Nell (1)", "Nell"], ["Nell (2)", "nell"], "Nëlly", "Old Nell");
        expect(names.startingWith("nel", 10)).toEqual(["Nell (1)", "Nell", "Nell (2)", "Nëlly"]);
        expect(names.startingWith("nel", 2)).toEqual(["Nell (1)", "Nell"]);
        expect(names.startingWith("", 10)).toEqual([]);
        expect(names.startingWith("?", 10)).toEqual([]);
    });
});
