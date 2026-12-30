import { describe, expect, it } from "vitest";
import type { Printing } from "@/games/types";
import { tellApart } from "./tellApart";

const print = (id: string, more: Partial<Printing> = {}): Printing => {
    const [set, number] = id.split("-");
    return { ref: { game: "g", source: "s", id }, name: "Snatch (red)", set, number, lang: "en", attributes: {}, ...more };
};
const wordsOf = (prints: Printing[]) => {
    const words = tellApart(prints);
    return prints.map((one) => words.get(one));
};

describe("the words that tell a card's printings apart", () => {
    it("are none where the printings are all of one version, whatever their sets", () => {
        expect(tellApart([print("ABC-1"), print("DEF-2"), print("DEF-3")]).size).toBe(0);
        expect(tellApart([print("ABC-1", { variant: "red" }), print("DEF-2", { variant: "red" })]).size).toBe(0);
    });

    it("say of each printing which it is, and its version if it has one", () => {
        expect(wordsOf([print("abc-167"), print("ABC-167-RF", { variant: "Rainbow foil" }), print("DEF-21")])).toEqual([
            { place: "ABC · 167" }, { place: "ABC · 167", version: "Rainbow foil" }, { place: "DEF · 21" },
        ]);
    });

    it("are of each card by itself in a list of several", () => {
        const other = print("ABC-5", { name: "Sink Below (red)", variant: "Cold foil" });
        expect(wordsOf([print("ABC-1"), other, print("ABC-1-RF", { variant: "Rainbow foil" })])).toEqual([{ place: "ABC · 1" }, undefined, { place: "ABC · 1", version: "Rainbow foil" }]);
    });

    it("have the id where set, number and version are the same", () => {
        const art = { variant: "Alternate Art" };
        expect(wordsOf([print("ABC-1"), print("ABC-2-A", art), print("ABC-2-B", art)])).toEqual([
            { place: "ABC · 1" }, { place: "ABC · 2", version: "Alternate Art", id: "ABC-2-A" }, { place: "ABC · 2", version: "Alternate Art", id: "ABC-2-B" },
        ]);
    });
});
