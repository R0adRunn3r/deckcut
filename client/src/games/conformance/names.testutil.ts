/**
 * Names tell the cards of a catalogue apart, and every name finds its card:
 * tried on every card of the module's files.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { Catalogue, ListLine, Printing, Resolution } from "../types";
import { cardsForTests, type CatalogueCard } from "../shared/bulkCatalogue";
import { looseKey, nameKey } from "../shared/names";
import { collect, context, type ConformanceSetup } from "./setup.testutil";

/**
 * The names that do not say which card is meant: every shared name a card
 * gives, also when it is the only one of these files that has it, and every
 * name, or other name, of several cards, compared by its letters and digits.
 */
export function namesShared(cards: readonly CatalogueCard[]): string[] {
    const cardsOf = new Map<string, Set<CatalogueCard>>();
    for (const card of cards) {
        for (const name of [card.name, ...(card.aliases ?? []).map((alias) => (typeof alias === "string" ? alias : alias.text))]) {
            const key = looseKey(name) || nameKey(name);
            cardsOf.set(key, (cardsOf.get(key) ?? new Set()).add(card));
        }
    }
    const several = [...cardsOf.values()].filter((group) => group.size > 1).map((group) => [...group].map(({ name }) => name).join(" / "));
    return [...new Set([...cards.flatMap(({ shared }) => (shared === undefined ? [] : [shared])), ...several])];
}

export function describeNames(setup: ConformanceSetup): void {
    const { module, bulk } = setup;
    const catalogue = module.catalogue;
    const list = module.list;
    if (!catalogue || !list || catalogue.sharedNames !== "ask") return;
    // The cards are the module's own only with its files behind them
    if (catalogue.bulk && (!bulk || !catalogue.forget)) return;

    describe("its names", () => {
        const ask = async (line: string): Promise<Resolution> => {
            const { lines } = list.read(line);
            expect(lines, line).toHaveLength(1);
            const [result] = await collect(catalogue.resolve(lines, context()));
            return result;
        };
        const named = (name: string): ListLine => ({ raw: name, name, quantity: 1 });

        let prints: Printing[] = [];
        beforeEach(async () => { if (prints.length === 0) prints = await everyPrinting(catalogue); });

        it("every printing says its set and number, its game and its source, and has an id of its own", () => {
            expect(prints.length).toBeGreaterThan(0);
            const ids = prints.map((print) => print.ref.id.toLowerCase());
            expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
            for (const print of prints) {
                expect([print.name, print.set, print.number, print.lang].map((text) => text.trim()).filter(Boolean), print.ref.id).toHaveLength(4);
                expect(print.ref.game).toBe(module.id);
                expect(print.ref.source).toBe(module.sources[0].id);
            }
        });

        it("each name is one card's: asked for, it is that card, as it was asked for; the person is asked only when others share it", async () => {
            const names = [...new Set(prints.map((print) => print.name))];
            const results = await collect(catalogue.resolve(names.map(named), context()));
            const wrong = results.flatMap((result) => {
                if (result.status === "found") return result.print.name === result.line.name && !result.readAs ? [] : [`${result.line.name} is ${result.print.name}`];
                // True twins, which nothing on the card tells apart, are asked about; so is a name that is all of one
                // card's and the beginning of others' ("Name" beside "Name (red)"), with that card first
                const key = nameKey(result.line.name);
                const isShared = result.status === "ambiguous" && result.why === "same-name" && nameKey(result.candidates[0].name) === key
                    && result.candidates.every((print) => nameKey(print.name).startsWith(key));
                return isShared ? [] : [`${result.line.name}: ${result.status}`];
            });
            expect(wrong).toEqual([]);
        });

        it("no two names are the same name written in two ways", () => {
            const names = [...new Set(prints.map((print) => print.name))];
            const keys = names.map(nameKey);
            expect(names.filter((_, i) => keys.indexOf(keys[i]) !== i)).toEqual([]);
        });

        it("each printing's id is that printing", async () => {
            const lines = prints.map(({ ref }): ListLine => ({ raw: ref.id, name: "", quantity: 1, ref: ref.id }));
            const results = await collect(catalogue.resolve(lines, context()));
            expect(results.flatMap((result) => (result.status === "found" && result.print.ref.id === result.line.ref && !result.printingNotFound ? [] : [result.line.ref]))).toEqual([]);
        });

        it("each set and number is a printing with them, the usual one when several have them", async () => {
            const lines = prints.map(({ name, set, number }): ListLine => ({ raw: name, name, quantity: 1, set, number }));
            for (const result of await collect(catalogue.resolve(lines, context()))) {
                expect(result.status, result.line.raw).toBe("found");
                if (result.status !== "found") continue;
                expect(result.print).toMatchObject({ name: result.line.name, set: result.line.set, number: result.line.number });
                expect(result.printingNotFound, result.line.raw).toBeUndefined();
            }
            for (const { set, number } of prints) {
                const id = catalogue.printingId(set, number);
                expect(prints.find((print) => print.ref.id === id)).toMatchObject({ set, number });
            }
        });

        it("each number and each code alone is the one card that has it, and asks when several have it", async () => {
            const kept = await cardsForTests(catalogue);
            const cards = kept.length > 0 ? kept : prints.map((print) => ({ name: print.name, printings: [print], codes: undefined }));
            // What a line gives, and the cards it can mean
            const lines = new Map<string, { line: ListLine; names: Set<string> }>();
            const has = (given: Pick<ListLine, "set" | "number" | "ref">, name: string) => {
                const raw = JSON.stringify(given).toLowerCase();
                const known = lines.get(raw) ?? { line: { raw, name: "", quantity: 1, ...given }, names: new Set() };
                known.names.add(name);
                lines.set(raw, known);
            };
            const ids = new Set(cards.flatMap(({ printings }) => printings.map((print) => print.ref.id.toLowerCase())));
            for (const { name, printings, codes } of cards) {
                for (const { set, number } of printings) {
                    has({ number }, name);
                    has({ set, number }, name);
                }
                for (const code of codes ?? []) {
                    has({ number: code }, name);
                    // An id is its printing, whatever else it is a code of
                    if (!ids.has(code.toLowerCase())) has({ ref: code }, name);
                }
            }
            const asked = [...lines.values()];
            const results = await collect(catalogue.resolve(asked.map(({ line }) => line), context()));
            const wrong = results.flatMap((result, i) => {
                const wanted = [...asked[i].names].sort().join(", ");
                const given = result.status === "found" ? [result.print] : result.status === "ambiguous" ? result.candidates : [];
                const names = [...new Set(given.map((print) => print.name))].sort().join(", ");
                return names === wanted ? [] : [`${result.line.raw} is ${names || result.status}, and is on ${wanted}`];
            });
            expect(wrong).toEqual([]);
        });

        it("every card lists its printings by its name, by its id under any name, and by its set and number under a name nobody has", async () => {
            for (const print of prints) {
                const ids = (listed: readonly Printing[]) => listed.map((one) => one.ref.id);
                const all = ids(await catalogue.printings("Zzzz Qqqq Xxxx", context(), { ref: print.ref.id }));
                expect(all, print.name).toContain(print.ref.id);
                // (when no other card has them: then nothing says which it is)
                const isShared = prints.some((other) => other.name !== print.name && other.set.toLowerCase() === print.set.toLowerCase() && other.number.toLowerCase() === print.number.toLowerCase());
                const byNumber = ids(await catalogue.printings("Zzzz Qqqq Xxxx", context(), { set: print.set, number: print.number }));
                expect(byNumber, print.name).toEqual(isShared ? [] : all);
                const byName = ids(await catalogue.printings(print.name, context()));
                if (byName.length > 0) expect(byName, print.name).toEqual(all);
            }
        });

        if (setup.sharedName) {
            const { line, cards } = setup.sharedName;
            it(`asks which, for a name several cards share: "${line}"`, async () => {
                const result = await ask(line);
                expect(result.status).toBe("ambiguous");
                if (result.status !== "ambiguous") return;
                expect(result.why).toBe("same-name");
                expect(result.candidates).toHaveLength(cards);
                // One printing for each card, and the cards told apart by their names
                expect(new Set(result.candidates.map((print) => print.ref.id)).size).toBe(cards);
                expect(new Set(result.candidates.map((print) => print.name)).size).toBe(cards);
                expect(await catalogue.printings(result.line.name, context())).toEqual([]);
                const { why, candidates } = await catalogue.choices!(result.line.asked!, context());
                expect(why).toBe("same-name");
                expect(candidates.map((print) => print.ref.id)).toEqual(result.candidates.map((print) => print.ref.id));
            });
        }

        else {
            it("no two cards share a name, so that there is no line to ask about", async () => {
                const kept = await cardsForTests(catalogue);
                expect(kept.length).toBeGreaterThan(0);
                expect(namesShared(kept), "Cards share these names: the setup has to give one of them as sharedName").toEqual([]);
            });
        }

        if (setup.typo) {
            const { line, readAs } = setup.typo;
            it(`reads a typing slip as the one card it is near, and says so: "${line}"`, async () => {
                const result = await ask(line);
                expect(result).toMatchObject({ status: "found", readAs });
                if (result.status !== "found") return;
                expect(result.print.name).toBe(readAs);
                expect(looseKey(result.line.name)).not.toBe(looseKey(readAs));
                expect((await catalogue.choices!(result.line.asked!, context())).candidates.map((print) => print.name)).toEqual([readAs]);
            });
        }

        if (setup.unknownPrinting) {
            const { line, card } = setup.unknownPrinting;
            it(`gives a card asked for by a printing nobody has, and says that it is another one: "${line}"`, async () => {
                const result = await ask(line);
                expect(result.line.ref || result.line.number, "The line says which printing it wants").toBeTruthy();
                expect(result).toMatchObject({ status: "found", printingNotFound: true });
                if (result.status !== "found") return;
                expect(result.print.name).toBe(card);
                expect((await catalogue.printings(card, context(), { ref: result.print.ref.id })).map((print) => print.ref.id)).toContain(result.print.ref.id);
            });
        }

        if (setup.unknownName) {
            const name = setup.unknownName;
            it(`finds nothing for a name no card has: "${name}"`, async () => {
                const [result] = await collect(catalogue.resolve([named(name)], context()));
                expect(result).toMatchObject({ status: "not-found", reason: { kind: "not-found", message: expect.stringContaining(module.sources[0].name) } });
                expect(await catalogue.printings(name, context())).toEqual([]);
                expect((await catalogue.choices!(name, context())).candidates).toEqual([]);
                expect(await catalogue.search!(name, context())).toEqual([]);
            });
        }

        if (setup.searchFor) {
            const name = setup.searchFor;
            it(`finds a card by searching for its name, whole or in part, and suggests it: "${name}"`, async () => {
                const found = await catalogue.search!(name, context());
                expect(found[0]?.name).toBe(name);
                const all = await catalogue.printings(name, context());
                expect(all.length).toBeGreaterThan(1);
                expect(found.map((print) => print.ref.id)).toEqual(expect.arrayContaining(all.map((print) => print.ref.id)));
                const [word] = name.split(/\s+/).sort((a, b) => b.length - a.length);
                expect((await catalogue.search!(word.toUpperCase(), context())).map((print) => print.name)).toContain(name);
                expect(await catalogue.suggest!(name.slice(0, -1))).toContain(name);
                expect(await catalogue.search!(name.slice(0, 1), context())).toEqual([]);
            });
        }

        if (setup.otherLanguage) {
            const { line, lang } = setup.otherLanguage;
            it(`gives a card in the language its name is in: "${line}"`, async () => {
                expect(module.capabilities.languages.map((language) => language.code)).toContain(lang);
                const result = await ask(line);
                expect(result.status).toBe("found");
                if (result.status !== "found") return;
                expect(result.print.lang).toBe(lang);
                expect(module.toCard(result.print, result.line).lang).toBe(lang);
                // Under that name, too, the card has its printings
                const printings = await catalogue.printings(result.print.name, context(), { ref: result.print.ref.id });
                expect(printings.map((print) => print.ref.id)).toContain(result.print.ref.id);
            });
        }

        if (setup.cardWithTokens) {
            const card = setup.cardWithTokens;
            it(`names the tokens of a card, each of them a card: "${card.name}"`, async () => {
                const [made] = await catalogue.tokens!([card]);
                expect(made.name).toBe(card.name);
                expect(made.token_parts?.length).toBeGreaterThan(0);
                const related = await catalogue.related!([card]);
                expect(related.map((line) => line.name)).toEqual(made.token_parts!.map((part) => part.name));
                for (const result of await collect(catalogue.resolve(related, context()))) {
                    expect(result.line.token).toBe(true);
                    expect(result.status, result.line.raw).toBe("found");
                    if (result.status === "found") expect(module.toCard(result.print, result.line).isToken, result.line.raw).toBe(true);
                }
            });
        }

        it("its sets have an id and a name", async () => {
            const sets = await catalogue.sets!("en");
            for (const set of sets) {
                expect(set.id.trim()).not.toBe("");
                expect(set.name.trim()).not.toBe("");
            }
            const ids = sets.map((set) => set.id);
            expect(new Set(ids).size).toBe(ids.length);
        });
    });
}

/** Every printing there is, as searching for every two letters or digits side by side finds them: a module's own files hold a few hundred cards. */
async function everyPrinting(catalogue: Catalogue): Promise<Printing[]> {
    const signs = "abcdefghijklmnopqrstuvwxyz0123456789";
    const prints = new Map<string, Printing>();
    for (const first of signs) {
        for (const second of signs) {
            for (const print of await catalogue.search!(first + second, context())) prints.set(print.ref.id, print);
        }
    }
    return [...prints.values()];
}
