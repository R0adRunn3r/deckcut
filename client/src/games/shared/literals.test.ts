import { describe, expect, it, vi } from "vitest";
import { NotLiteral, readEnumLabels, readLiterals } from "./literals";

const read = (value: string, member?: Parameters<typeof readLiterals>[1]) => readLiterals(`export const x = ${value};`, member).get("x");

/** Cut down from a published file: the same forms, in the same minified writing. */
const CARDS = "import{Class as g,Foiling as n,Rarity as a,Release as t}from\"@example/types\";const A=[{artists:[\"Faizal Fikri\"],cardIdentifier:\"10000-year-reunion-red\",classes:[g.Illusionist],name:\"10,000 Year Reunion\",printings:[{foiling:n.Rainbow,identifier:\"MST131\",image:\"MST131-RF\",rarity:a.Majestic,set:t.PartTheMistveil,tcgplayer:{productId:\"551703\",url:\"https://www.example.com/product/551703?Language=English&Printing=Rainbow+Foil\"}}],cost:8,defense:3,functionalText:`You may remove three +1{p} counters from among auras you control rather than pay this card's {r} cost.\n\n**Ward 10**`,nicknames:[\"10k\"],pitch:1}],R=[{name:\"Alpha\",hero:g.A01,life:19,young:!0,old:!1,cost:-1}],F=[...A,...R];export{F as cards};\n";

const TYPES = `export var Rarity;
(function (Rarity) {
    Rarity["Majestic"] = "Majestic";
    Rarity["SuperRare"] = "Super Rare";
    Rarity["Quoted"] = "The \\"Rare\\" one";
})(Rarity || (Rarity = {}));
export var Order;
(function (Order) {
    Order[Order["First"] = 0] = "First";
})(Order || (Order = {}));
`;

describe("a published file read as text", () => {
    it("gives the data it exports, with the members of its enumerations", () => {
        const member = vi.fn((enumeration: string, name: string) => `${enumeration}/${name}`);
        const files = readLiterals(CARDS, member);
        expect([...files.keys()]).toEqual(["cards"]);
        expect(files.get("cards")).toEqual([
            {
                artists: ["Faizal Fikri"], cardIdentifier: "10000-year-reunion-red", classes: ["Class/Illusionist"], name: "10,000 Year Reunion",
                printings: [{
                    foiling: "Foiling/Rainbow", identifier: "MST131", image: "MST131-RF", rarity: "Rarity/Majestic", set: "Release/PartTheMistveil",
                    tcgplayer: { productId: "551703", url: "https://www.example.com/product/551703?Language=English&Printing=Rainbow+Foil" },
                }],
                cost: 8, defense: 3, nicknames: ["10k"], pitch: 1,
                functionalText: "You may remove three +1{p} counters from among auras you control rather than pay this card's {r} cost.\n\n**Ward 10**",
            },
            { name: "Alpha", hero: "Class/A01", life: 19, young: true, old: false, cost: -1 },
        ]);
        expect(member).toHaveBeenCalledWith("Class", "Illusionist");
    });

    it.each<[string, unknown]>([
        ["[1, 2.5, .5, 5., 1e3, 0x1F, -0.5]", [1, 2.5, 0.5, 5, 1000, 31, -0.5]],
        ["[true, false, null, undefined, void 0, !0, !1]", [true, false, null, undefined, undefined, true, false]],
        ["{ a: 1, 'b c': 2, \"d\": 3, 4: 5, if: 6, }", { a: 1, "b c": 2, d: 3, 4: 5, if: 6 }],
        ["'it\\'s \\u00e9 \\x41 \\u{1F600} \\n \\\n.'", "it's é A 😀 \n ."],
        ["\"\\\\\"", "\\"],
        ["`line\r\none \\` \\${x} $ {`", "line\none ` ${x} $ {"],
        ["[ /* one */ 1, // two\n 2 ]", [1, 2]],
        ["[]", []],
        ["{}", {}],
    ])("reads %s", (text, value) => {
        expect(read(text)).toEqual(value);
    });

    it("reads earlier names, alone, spread and in short, in files with and without semicolons", () => {
        const file = "\"use strict\"\nconst n = ['a']\nlet m = { n, b: n }\n// a comment\nexport const x = { ...m, c: [...n, 'd'] }\nexport default n\n//# sourceMappingURL=x.js.map";
        expect(Object.fromEntries(readLiterals(file))).toEqual({ x: { n: ["a"], b: ["a"], c: ["a", "d"] }, default: ["a"] });
        expect(readLiterals("import \"./x.js\";export{};").size).toBe(0);
        expect(readLiterals("").size).toBe(0);
    });

    it("reads a member written as a text, and asks about each member once", () => {
        const member = vi.fn(() => 7);
        expect(readLiterals("import { A } from \"x\"; export const x = [A[\"one\"], A.one];", member).get("x")).toEqual([7, 7]);
        expect(member).toHaveBeenCalledTimes(1);
    });

    // Everything that would have to be run to know its value
    it.each([
        ["a call", "fetch(\"https://x.example\")"],
        ["a call of a known name", "A.one()"],
        ["a call at the end of a value", "[1](0)"],
        ["a member of a value", "[1].length"],
        ["a function", "function () { return 1; }"],
        ["an arrow function", "() => 1"],
        ["a new object", "new Date()"],
        ["a template with a value in it", "`a ${1} b`"],
        ["a tagged template", "String.raw`x`"],
        ["an operator", "1 + 1"],
        ["an operator between texts", "\"a\" + \"b\""],
        ["a choice", "true ? 1 : 2"],
        ["a negation", "!true"],
        ["an assignment", "{ a: b = 1 }"],
        ["a computed key", "{ [\"a\"]: 1 }"],
        ["a method", "{ a() { return 1; } }"],
        ["a getter", "{ get a() { return 1; } }"],
        ["a prototype", "{ __proto__: { a: 1 } }"],
        ["a regular expression", "/a/"],
        ["a value in brackets", "(1)"],
        ["a name nobody declared", "window"],
        ["a spread of nothing known", "[...document.cookie]"],
        ["an enumeration as a whole", "A"],
        ["a big number", "10n"],
        ["an old character code", "\"\\07\""],
        ["a text that does not end", "\"abc\n\""],
        ["a list that does not end", "[1, 2"],
        ["an object that does not end", "{ a: 1"],
        ["a hole in a list", "[1,,2]"],
        ["void of something else", "void run()"],
    ])("refuses %s", (_what, text) => {
        expect(() => readLiterals(`import { A } from "x"; export const x = ${text};`, () => 1)).toThrow(NotLiteral);
    });

    it.each([
        ["a statement", "alert(1);"],
        ["an import that runs", "import(\"https://x.example\");"],
        ["an import of everything", "import * as x from \"x\";"],
        ["an exported function", "export function x() {}"],
        ["a class", "class X {}"],
        ["a web page", "<!DOCTYPE html><html></html>"],
        ["an export of a name nobody declared", "export { x };"],
        ["a declaration without a value", "let x;"],
        ["a second value after a value", "const a = 1 \"b\";"],
    ])("refuses a file with %s", (_what, text) => {
        expect(() => readLiterals(text)).toThrow(NotLiteral);
    });

    it("refuses the file wherever it is cut", () => {
        const member = () => 1;
        // Up to the last bracket: what is cut after it is only the end of the last statement
        for (let end = 1; end < CARDS.lastIndexOf("}"); end += 7) {
            const cut = CARDS.slice(0, end);
            let cards: unknown;
            try {
                cards = readLiterals(cut, member).get("cards");
            } catch (error) {
                expect(error).toBeInstanceOf(NotLiteral);
            }
            expect(cards, `cut at ${end}`).toBeUndefined();
        }
    });

    it("refuses a member nobody gives a value for", () => {
        expect(() => readLiterals("import { A } from \"x\"; export const x = A.one;")).toThrow(/A\.one/);
    });
});

describe("the labels of an enumeration", () => {
    it("are read from the compiled file", () => {
        expect(Object.fromEntries(readEnumLabels(TYPES))).toEqual({ "Rarity.Majestic": "Majestic", "Rarity.SuperRare": "Super Rare", "Rarity.Quoted": "The \"Rare\" one" });
        expect(readEnumLabels("").size).toBe(0);
    });
});
