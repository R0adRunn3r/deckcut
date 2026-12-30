import { describe, expect, it } from "vitest";
import { games } from "@/games/registry";
import type { ReadLine } from "@/games/types";
import { listOf } from "./listOf";

const line = (raw: string, more: Partial<ReadLine> = {}): ReadLine => ({ raw, asked: raw, quantity: 1, name: raw, ...more });

describe("lines of a list as a list again", () => {
    it("are as they were written", () => {
        const lines = [line("2 Sol Ring (C21) 263", { asked: "Sol Ring (C21) 263", quantity: 2, name: "Sol Ring", set: "c21", number: "263" }), line("Mewtwo (swsh12.5) 59", { asked: "Mewtwo", name: "Mewtwo", set: "swsh12.5", number: "59" })];
        expect(listOf(lines, lines)).toBe("2 Sol Ring (C21) 263\nMewtwo (swsh12.5) 59");
    });

    it("say how many and which printing where what was written does not", () => {
        expect(listOf([line("Sol Ring", { quantity: 3, set: "c21", number: "263" }), line("97268402", { quantity: 2, name: "", ref: "97268402" })], [])).toBe("3x Sol Ring (c21) 263\n2x 97268402");
    });

    it("have their headings when the list had several sections", () => {
        const lines = [line("Opt", { section: "Mainboard" }), line("Shock", { section: "Mainboard" }), line("Duress", { section: "Sideboard" })];
        expect(listOf([lines[1], lines[2]], lines)).toBe("Mainboard\nShock\n\nSideboard\nDuress");
        expect(listOf([lines[1]], lines.slice(0, 2))).toBe("Shock");
    });

    it("read back in the section they were in, in every game", () => {
        for (const { id, list } of games()) {
            for (const section of list?.sections ?? []) {
                expect(list!.read(`${section}\n1 Any Name`).lines, `${id}: ${section}`).toMatchObject([{ section }]);
            }
        }
    });
});
