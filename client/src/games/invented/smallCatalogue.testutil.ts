/**
 * The invented game as a module, over a catalogue that knows exact names only:
 * what the import and the interface can be tested with before names are
 * matched as they will be.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import type { Catalogue, GameModule, KnownCard, ListLine, Printing, Resolution, ResolveContext } from "../types";
import { failure } from "../shared/failures";
import { gameFolder } from "../recordedAnswers.testutil";
import { lanternIndex } from "./description.testutil";
import { inventedLine } from "./list.testutil";
import { inventedModuleWith } from "./module.testutil";
import { buildInvented, inventedBulk, inventedInLanguage, type InventedCard } from "./records.testutil";

export { inventedModuleWith };

/** Every address of the catalogue, with the file in fixtures/ that answers it. */
export const inventedFiles: Readonly<Record<string, string>> = {
    "https://data.lantern-tide.example/version.json": "version.json",
    "https://data.lantern-tide.example/cards.json?page=1": "cards.page-1.json",
    "https://data.lantern-tide.example/cards.json?page=2": "cards.page-2.json",
    "https://data.lantern-tide.example/cards.json?page=3": "cards.page-3.json",
};

const fixture = (address: string) => fs.readFileSync(path.join(gameFolder("invented"), "fixtures", inventedFiles[address]), "utf-8");
const [first] = inventedBulk.addresses("7").map(fixture);
export const inventedRecords = inventedBulk.read([first, ...inventedBulk.more!(first).map(fixture)]);

const { cards, sets } = buildInvented(inventedRecords);
const recordOf = new Map(inventedRecords.map((record) => [record.id, record]));
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const printingWith = (keep: (print: Printing) => boolean) => cards.flatMap((card) => card.printings).find(keep);

function byName(line: Pick<ListLine, "name" | "variant" | "token">): InventedCard[] {
    const told = cards.filter((card) => same(card.name, line.variant ? `${line.name} (${line.variant})` : line.name));
    const others = line.token ? [] : cards.filter((card) => !told.includes(card) && card.shared !== undefined && same(card.shared, line.name));
    if (told.length > 0) return line.variant ? told : [...told, ...others];
    const sharing = cards.filter((card) => (card.shared !== undefined && same(card.shared, line.name))
        || card.aliases?.some((alias) => same(typeof alias === "string" ? alias : alias.text, line.name)));
    return sharing.filter((card) => !line.variant || card.printings[0].variant === line.variant);
}

/** The language of the name a card was found by, when it is a name in another language. */
function languageOf(card: InventedCard, name: string): string | undefined {
    return card.aliases?.flatMap((alias) => (typeof alias !== "string" && same(alias.text, name) ? [alias.lang] : []))[0];
}

function resolveLine(line: ListLine, context: Pick<ResolveContext, "lang">): Resolution {
    const pointed = (line.picture && printingWith((print) => !!print.pictures?.some(({ full }) => full === line.picture)))
        || (line.ref && printingWith((print) => same(print.ref.id, line.ref!)))
        || (line.number && printingWith((print) => print.number === line.number && (!line.set || same(print.set, line.set))));
    const named = line.name ? byName(line) : [];
    const inLanguage = (print: Printing, lang: string) => inventedInLanguage(recordOf.get(print.ref.id), print, lang);
    if (pointed) {
        const others = named.filter((card) => !card.printings.includes(pointed));
        if (named.length > 0 && others.length === named.length) {
            return { line, status: "ambiguous", why: "none-exact", candidates: [pointed, ...others.map((card) => card.printings[0])] };
        }
        return { line, status: "found", print: inLanguage(pointed, line.lang ?? context.lang) };
    }
    if (named.length === 1) return { line, status: "found", print: inLanguage(named[0].printings[0], line.lang ?? languageOf(named[0], line.name) ?? context.lang) };
    if (named.length > 1) return { line, status: "ambiguous", why: "same-name", candidates: named.map((card) => card.printings[0]) };
    return { line, status: "not-found", reason: failure("not-found", lanternIndex.name) };
}

export const smallCatalogue: Catalogue = {
    sharedNames: "ask",
    offline: "whole-catalogue",
    bulk: {
        state: () => ({ phase: "ready", records: inventedRecords.length, asOf: 0 }),
        subscribe: () => () => { },
        load: async () => { },
    },
    async *resolve(lines, context) {
        for (const line of lines) {
            if (context.signal?.aborted) return;
            yield resolveLine(line, context);
        }
    },
    printings: async (name, _context, known: KnownCard = {}) => {
        const card = cards.find(({ printings }) => printings.some((print) => print.ref.id === known.ref))
            ?? cards.find(({ printings }) => !!known.number && printings.some((print) => print.set === known.set && print.number === known.number));
        if (card) return [...card.printings];
        const named = byName({ name });
        return named.length === 1 ? [...named[0].printings] : [];
    },
    choices: async (asked, context) => {
        const line = inventedLine(asked);
        if (!line) return { why: "same-name", candidates: [] };
        const result = resolveLine({ raw: asked, quantity: 1, name: "", ...line, asked }, context);
        if (result.status === "ambiguous") return { why: result.why, candidates: result.candidates };
        return { why: "same-name", candidates: result.status === "found" ? [result.print] : [] };
    },
    search: async (query) => cards.filter((card) => query.trim().length > 1 && card.name.toLowerCase().includes(query.trim().toLowerCase())).flatMap((card) => card.printings),
    suggest: async (prefix) => cards.map((card) => card.name).filter((name) => name.toLowerCase().startsWith(prefix.toLowerCase())),
    sets: async () => sets,
    printingId: (set, number) => printingWith((print) => print.set === set && print.number === number)?.ref.id ?? `${set}-${number}`,
    tokens: async (asked) => asked.flatMap(({ name }) => {
        const card = cards.find((one) => same(one.name, name));
        return card ? [{ name: card.name, token_parts: (card.makes ?? []).map((token) => ({ name: token })) }] : [];
    }),
    related: async (asked) => [...new Set(asked.flatMap(({ name }) => cards.find((card) => same(card.name, name))?.makes ?? []))]
        .map((token) => ({ raw: token, asked: token, quantity: 1, name: token, token: true })),
};

export const inventedModule: GameModule = inventedModuleWith(smallCatalogue);
