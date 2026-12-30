import { describe, expect, it } from "vitest";
import { splitLanguage, splitQuantity } from "./listLine";

describe("how many, and the rest of the line", () => {
    const table: [string, number, string][] = [
        ["3 Card name", 3, "Card name"],
        ["3x Card name", 3, "Card name"],
        ["3X Card name", 3, "Card name"],
        ["  12   Card name  ", 12, "Card name"],
        ["Card name", 1, "Card name"],
        ["0 Card name", 1, "Card name"],
        // A number that is part of the name is not a quantity
        ["3rd Card", 1, "3rd Card"],
        ["2099", 1, "2099"],
    ];
    for (const [raw, quantity, rest] of table) {
        it(`"${raw}" → ${quantity} × "${rest}"`, () => {
            expect(splitQuantity(raw)).toEqual({ quantity, rest });
        });
    }
});

describe("a language asked for at the end of a line", () => {
    const table: [string, { rest: string; lang?: string }][] = [
        ["Card name lang:fr", { rest: "Card name", lang: "fr" }],
        ["Card name l:JA", { rest: "Card name", lang: "ja" }],
        ["Card name language:zhs  ", { rest: "Card name", lang: "zhs" }],
        ["  Card name ", { rest: "Card name" }],
        // Not a code, or not at the end
        ["Card name lang:french", { rest: "Card name lang:french" }],
        ["Card lang:fr name", { rest: "Card lang:fr name" }],
        ["Protection: Red", { rest: "Protection: Red" }],
    ];
    for (const [text, expected] of table) {
        it(`"${text}"`, () => {
            expect(splitLanguage(text)).toEqual(expected);
        });
    }
});
