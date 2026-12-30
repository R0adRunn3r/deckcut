/**
 * Parses the literal data in a published JavaScript file without running it, and refuses everything else.
 *
 * Accepted: `import {…} from "…"`, declarations of values, `export`; objects, arrays, strings, templates without
 * substitutions, numbers, true, false, null, undefined and their minified forms (!0, !1, void 0); an earlier name of the
 * file, alone or spread; a member of an imported enumeration.
 */

export class NotLiteral extends Error {
    constructor(what: string, source: string, at: number) {
        super(`Not plain data at ${at}: ${what} (${JSON.stringify(source.slice(at, at + 40))})`);
        this.name = "NotLiteral";
    }
}

const SPACE = /(?:\s+|\/\/[^\n\r]*|\/\*[^]*?\*\/)*/y;
const NAME = /[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*/uy;
const NUMBER = /0[xX][\da-fA-F]+|0[oO][0-7]+|0[bB][01]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const RESERVED = new Set(["function", "class", "new", "typeof", "delete", "await", "async", "yield", "this", "super", "import", "in", "instanceof", "if", "for", "while", "return", "throw", "NaN", "Infinity"]);
const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", "\n": "", "\r": "", "\u2028": "", "\u2029": "" };

/**
 * The values a file exports, by exported name ("default" for the default export). Throws NotLiteral.
 *
 * @param member the value of a member of an imported enumeration, called with the enumeration's original exported name;
 * without it such a member throws
 */
export function readLiterals(source: string, member?: (enumeration: string, name: string) => unknown): Map<string, unknown> {
    let at = 0;
    const values = new Map<string, unknown>();
    const imported = new Map<string, string>();
    const exported = new Map<string, unknown>();
    const members = new Map<string, unknown>();

    const refuse = (what: string): never => { throw new NotLiteral(what, source, at); };
    const space = () => {
        SPACE.lastIndex = at;
        SPACE.test(source);
        at = SPACE.lastIndex;
    };
    /** Consumes `text` and the space after it, if it is next */
    const take = (text: string): boolean => {
        if (!source.startsWith(text, at)) return false;
        at += text.length;
        space();
        return true;
    };
    const expect = (text: string) => { if (!take(text)) refuse(`"${text}" expected`); };
    const peekName = (): string | null => {
        NAME.lastIndex = at;
        return NAME.exec(source)?.[0] ?? null;
    };
    const name = (): string => {
        const found = peekName() ?? refuse("a name expected");
        at += found.length;
        space();
        return found;
    };
    /** Like `take`, but not for the start of a longer name */
    const takeWord = (word: string): boolean => {
        if (peekName() !== word) return false;
        name();
        return true;
    };

    const escaped = (): string => {
        const sign = source[++at];
        at++;
        if (sign === undefined) return refuse("the text does not end");
        if (sign === "u" || sign === "x") {
            const code = (sign === "x" ? /[\da-fA-F]{2}/y : /[\da-fA-F]{4}|\{[\da-fA-F]{1,6}\}/y);
            code.lastIndex = at;
            const digits = code.exec(source)?.[0] ?? refuse("a character code expected");
            at += digits.length;
            const value = parseInt(digits.replace(/[{}]/g, ""), 16);
            return value <= 0x10ffff ? String.fromCodePoint(value) : refuse("no such character");
        }
        if (sign === "\r" && source[at] === "\n") at++;
        if (sign === "0" && !/\d/.test(source[at] ?? "")) return "\0";
        if (/\d/.test(sign)) return refuse("an old character code");
        return ESCAPES[sign] ?? sign;
    };

    const text = (): string => {
        const quote = source[at];
        let read = "";
        let from = ++at;
        for (; ;) {
            const sign = source[at];
            if (sign === undefined) refuse("the text does not end");
            if (sign === quote) break;
            if (sign === "\\") {
                read += source.slice(from, at) + escaped();
                from = at;
            } else if (quote === "`" && sign === "$" && source[at + 1] === "{") {
                refuse("a template with a value in it");
            } else if (quote !== "`" && (sign === "\n" || sign === "\r")) {
                refuse("the text does not end");
            } else {
                at++;
            }
        }
        read += source.slice(from, at);
        at++;
        space();
        // Line breaks in templates are "\n" in JavaScript, even in a CRLF file
        return quote === "`" ? read.replace(/\r\n?/g, "\n") : read;
    };

    const number = (): number => {
        NUMBER.lastIndex = at;
        const digits = NUMBER.exec(source)?.[0] ?? refuse("a number expected");
        at += digits.length;
        if (/[\p{ID_Continue}$]/u.test(source[at] ?? "")) refuse("not a plain number");
        space();
        return Number(digits);
    };

    const named = (): unknown => {
        const start = at;
        const used = name();
        if (used === "true") return true;
        if (used === "false") return false;
        if (used === "null") return null;
        if (used === "undefined") return undefined;
        if (used === "void") return take("0") ? undefined : refuse("void of something other than 0");
        const enumeration = imported.get(used);
        if (enumeration !== undefined) {
            let of: string;
            if (take(".")) of = name();
            else if (take("[")) {
                of = source[at] === "\"" || source[at] === "'" ? text() : refuse("a member's name expected");
                expect("]");
            } else return refuse(`${enumeration} as a whole`);
            const known = `${enumeration}.${of}`;
            if (!members.has(known)) members.set(known, member ? member(enumeration, of) : refuse(`nobody says what ${known} is`));
            return members.get(known);
        }
        if (values.has(used)) return values.get(used);
        at = start;
        return refuse(RESERVED.has(used) ? "something to run" : `${used} is not known`);
    };

    const list = (): unknown[] => {
        const items: unknown[] = [];
        expect("[");
        while (!take("]")) {
            if (take("...")) {
                const spread = named();
                if (!Array.isArray(spread)) refuse("a spread of something that is not a list");
                for (const item of spread as unknown[]) items.push(item);
            } else {
                items.push(value());
            }
            if (!take(",") && source[at] !== "]") refuse("\",\" or \"]\" expected");
        }
        return items;
    };

    const object = (): Record<string, unknown> => {
        const read: Record<string, unknown> = {};
        expect("{");
        while (!take("}")) {
            if (take("...")) {
                const spread = named();
                if (typeof spread !== "object" || spread === null || Array.isArray(spread)) refuse("a spread of something that is not an object");
                Object.assign(read, spread);
            } else {
                const sign = source[at];
                const start = at;
                const isName = sign !== "\"" && sign !== "'" && !/[\d.]/.test(sign ?? "");
                const key = isName ? name() : sign === "\"" || sign === "'" ? text() : String(number());
                if (key === "__proto__") refuse("a prototype");
                if (take(":")) {
                    read[key] = value();
                } else if (isName && (source[at] === "," || source[at] === "}")) {
                    at = start;
                    read[key] = named();
                } else {
                    refuse("a value expected");
                }
            }
            if (!take(",") && source[at] !== "}") refuse("\",\" or \"}\" expected");
        }
        return read;
    };

    const value = (): unknown => {
        const sign = source[at];
        if (sign === "{") return object();
        if (sign === "[") return list();
        if (sign === "\"" || sign === "'" || sign === "`") return text();
        if (take("!")) return take("0") ? true : take("1") ? false : refuse("an operator");
        if (take("-")) return -number();
        if (sign !== undefined && /[\d.]/.test(sign)) return number();
        return named();
    };

    /** The statement must end here: anything else is an operator, a call or a member access */
    const end = () => {
        if (at >= source.length || take(";")) return;
        // No semicolon: a new statement must start on a new line
        const before = source.slice(0, at).trimEnd();
        if (!/[\n\r]/.test(source.slice(before.length, at)) || !/[\p{ID_Start}$_"']/u.test(source[at])) refuse("something other than a value");
    };

    const importing = () => {
        if (source[at] !== "\"" && source[at] !== "'") {
            expect("{");
            while (!take("}")) {
                const original = name();
                imported.set(takeWord("as") ? name() : original, original);
                if (!take(",") && source[at] !== "}") refuse("\",\" or \"}\" expected");
            }
            if (!takeWord("from")) refuse("\"from\" expected");
        }
        if (source[at] !== "\"" && source[at] !== "'") refuse("a file's name expected");
        text();
        end();
    };

    const declaring = (exports: boolean) => {
        do {
            const declared = name();
            expect("=");
            values.set(declared, value());
            if (exports) exported.set(declared, values.get(declared));
        } while (take(","));
        end();
    };

    const exporting = () => {
        if (takeWord("default")) {
            exported.set("default", value());
            end();
        } else if (take("{")) {
            while (!take("}")) {
                const local = name();
                if (!values.has(local)) refuse(`${local} is not known`);
                exported.set(takeWord("as") ? name() : local, values.get(local));
                if (!take(",") && source[at] !== "}") refuse("\",\" or \"}\" expected");
            }
            end();
        } else if (takeWord("const") || takeWord("let") || takeWord("var")) {
            declaring(true);
        } else {
            refuse("something other than values");
        }
    };

    if (source.charCodeAt(0) === 0xfeff) at = 1;
    space();
    while (at < source.length) {
        if (take(";")) continue;
        if (source.startsWith("\"use strict\"", at) || source.startsWith("'use strict'", at)) { text(); end(); }
        else if (takeWord("import")) importing();
        else if (takeWord("export")) exporting();
        else if (takeWord("const") || takeWord("let") || takeWord("var")) declaring(false);
        else refuse("something other than values");
    }
    return exported;
}

/** The labels in a compiled TypeScript enum file: `Rarity["SuperRare"] = "Super Rare";` gives "Rarity.SuperRare" → "Super Rare". */
export function readEnumLabels(source: string): Map<string, string> {
    const labels = new Map<string, string>();
    const label = /^[ \t]*([\p{ID_Start}$_][\p{ID_Continue}$]*)\["((?:[^"\\\n]|\\.)+)"\][ \t]*=[ \t]*("(?:[^"\\\n]|\\.)*");/gmu;
    for (const [, enumeration, name, text] of source.matchAll(label)) labels.set(`${enumeration}.${name}`, JSON.parse(text) as string);
    return labels;
}
