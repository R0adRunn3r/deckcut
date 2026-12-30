/**
 * A catalogue that is asked live, tried on answers recorded from the real one
 * (recordedAnswers.testutil.ts).
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { ownerOfPicture } from "../descriptions";
import { games } from "../registry";
import { CatalogueUnavailable, isUnavailable } from "../shared/failures";
import { RECORDING, type AnswerLog } from "../recordedAnswers.testutil";
import type { ListLine, Printing } from "../types";
import { collect, context, exampleLines, saveAnswers, serveAnswers, type ConformanceSetup } from "./setup.testutil";

export function describeLiveCatalogue(setup: ConformanceSetup): void {
    const { module } = setup;
    const catalogue = module.catalogue;
    const list = module.list;
    if (!catalogue || !list || catalogue.bulk) return;

    describe("with its catalogue", () => {
        let log: AnswerLog & { unknown: string[] };
        const texts = [...new Set(exampleLines(module))];
        /** The one card of a line; undefined when it has none */
        const lineOf = (text: string): ListLine | undefined => list.read(text).lines[0];
        const lines = () => texts.map(lineOf).filter((line): line is ListLine => !!line);

        beforeEach(async () => {
            await setup.reset?.();
            log = serveAnswers(setup);
        });

        afterAll(() => saveAnswers(setup));

        it("every example line of its list reads as a line with a name", () => {
            expect(texts.length).toBeGreaterThan(0);
            for (const text of texts) {
                const line = lineOf(text);
                expect(line, text).toBeDefined();
                expect(line?.name.trim(), text).not.toBe("");
                expect(line?.quantity, text).toBeGreaterThanOrEqual(1);
            }
        });

        if (catalogue.resolveList) {
            it("its own way through a list answers every entry exactly once through the callbacks, with the cards that line by line gives", async () => {
                const asked = lines();
                const byLine = await collect(catalogue.resolve(asked, context()));
                const entries = asked.map((line) => ({ name: line.name, set: line.set, number: line.number, quantity: line.quantity, language: line.lang, isToken: line.token }));
                const found = new Map<object, string>();
                const failed: string[] = [];
                const progress: number[] = [];
                await catalogue.resolveList!(entries, {
                    language: "en",
                    preferredSets: [],
                    onCard: (card, query) => {
                        expect(found.has(query), `${query.name} answered twice`).toBe(false);
                        found.set(query, `${card.set}/${card.number}`);
                    },
                    onError: (query) => { failed.push(query.name); },
                    onProgress: (processed) => progress.push(processed),
                });
                expect(log.unknown).toEqual([]);
                expect(failed).toEqual([]);
                expect(found.size).toBe(entries.length);
                for (const result of byLine) {
                    const entry = entries[asked.indexOf(result.line)];
                    if (result.status === "found") expect(found.get(entry), result.line.raw).toBe(`${result.print.set}/${result.print.number}`);
                }
                expect(progress.at(-1)).toBe(entries.length);
            });
        }

        const known = setup.searchFor;
        if (catalogue.cardData && known) {
            it("its card data by name is a function of the names it is given (asked for nothing, it asks nothing)", async () => {
                const none = await catalogue.cardData!([]);
                expect(none.size).toBe(0);
                expect(log.requests).toEqual([]);
                const data = await catalogue.cardData!([known]);
                expect(log.unknown).toEqual([]);
                expect(data.get(known.toLowerCase())?.name.toLowerCase()).toBe(known.toLowerCase());
            });
        }

        if (catalogue.enrich && known) {
            it("says what it knows of cards a project already has: one answer for each, none for a name it does not have, an error when it cannot be asked", async () => {
                expect(await catalogue.enrich!([])).toEqual([]);
                expect(log.requests).toEqual([]);
                const [data] = await catalogue.enrich!([{ name: known }]);
                expect(log.unknown).toEqual([]);
                expect(data).toMatchObject({ name: known, set: expect.stringMatching(/./), number: expect.stringMatching(/./) });
                expect(data!.faces).toBeUndefined();
                if (setup.unknownName) expect(await catalogue.enrich!([{ name: setup.unknownName }])).toEqual([null]);
                expect(log.unknown).toEqual([]);
                if (setup.twoFacedLine) {
                    const [twoFaced] = await catalogue.enrich!([{ name: lineOf(setup.twoFacedLine)!.name }]);
                    expect(log.unknown).toEqual([]);
                    expect(twoFaced!.faces).toHaveLength(2);
                    for (const face of twoFaced!.faces!) expect(face.picture).toMatch(/^https:\/\//);
                    expect(ownerOfPicture(twoFaced!.faces![1].picture)?.game).toBe(module.id);
                }
                await setup.reset?.();
                log.offline = true;
                await expect(catalogue.enrich!([{ name: known }])).rejects.toBeDefined();
            }, 30000);
        }

        if (catalogue.identify && known) {
            it("identifies a name as the card it is, and refuses one it does not have", async () => {
                expect((await catalogue.identify!(known)).name).toBe(known);
                expect(log.unknown).toEqual([]);
                if (setup.unknownName) await expect(catalogue.identify!(setup.unknownName)).rejects.toBeDefined();
                expect(log.unknown).toEqual([]);
            });
        }

        if (catalogue.suggest && known) {
            it("suggests names that start like what is typed", async () => {
                expect(await catalogue.suggest!(known.slice(0, 5))).toContain(known);
                expect(log.unknown).toEqual([]);
            });
        }

        it("gives exactly one result per line, a card for every example, and the cards say their game and source", async () => {
            const asked = lines();
            const results = await collect(catalogue.resolve(asked, context()));
            expect(log.unknown).toEqual([]);
            expect(results).toHaveLength(asked.length);
            expect(new Set(results.map((r) => r.line))).toEqual(new Set(asked));

            for (const result of results) {
                expect(result.status, result.line.raw).toBe("found");
                if (result.status !== "found") continue;
                const print = result.print;
                expect(print.ref.game).toBe(module.id);
                expect(module.sources.map((s) => s.id)).toContain(print.ref.source);
                const source = module.sources.find((s) => s.id === print.ref.source)!;

                // The picture: an https address at a host the source declares, that the source knows as its own
                const full = source.pictureUrl(print, "full");
                expect(full, result.line.raw).toMatch(/^https:\/\//);
                expect(source.hosts).toContain(new URL(full!).hostname);
                expect(source.owns(full!)).toBe(true);
                expect(ownerOfPicture(full)).toEqual({ game: module.id, source: source.id });
                for (const other of games().flatMap((game) => game.sources).filter((s) => s.id !== source.id)) {
                    expect(other.owns(full!)).toBe(false);
                }
                expect(source.pictureUrl(print, "thumb")).toMatch(/^https:\/\//);

                // The card
                const card = module.toCard(print, result.line);
                expect(card.game).toBe(module.id);
                expect(card.source).toBe(print.ref.source);
                expect(card.name).toBe(print.name);

                // Written back as a line, the card reads as the same card
                const again = lineOf(list.write?.(card, 1) ?? `1x ${card.name}`);
                expect(again?.name).toBe(card.name);
            }
        });

        if (setup.unknownName) {
            const name = setup.unknownName;
            it("says a card is not found when the catalogue answers and has none", async () => {
                const line = lineOf(`1 ${name}`)!;
                const results = await collect(catalogue.resolve([line], context()));
                expect(log.unknown).toEqual([]);
                expect(results).toHaveLength(1);
                expect(results[0].status).toBe("not-found");
                if (results[0].status === "not-found") {
                    expect(results[0].reason.kind).toBe("not-found");
                    expect(results[0].reason.message).toContain(module.sources[0].name);
                }
            });
        }

        it("a line that names a printing gets that printing", async () => {
            const asked = lines().filter((line) => line.number);
            expect(asked.length).toBeGreaterThan(0);
            for (const result of await collect(catalogue.resolve(asked, context()))) {
                expect(result.status, result.line.raw).toBe("found");
                if (result.status !== "found") continue;
                const strip = (value: string) => value.toLowerCase().replace(/^0+(?=\d)/, "");
                expect(strip(result.print.number), result.line.raw).toBe(strip(result.line.number!));
                if (result.line.set) expect(result.print.set.toLowerCase()).toBe(result.line.set.toLowerCase());
            }
        });

        /** The example lines, asked for once so their answers are kept. */
        const askedBefore = async (): Promise<ListLine[]> => {
            const known = lines();
            const first = await collect(catalogue.resolve(known, context()));
            expect(first.every((r) => r.status === "found")).toBe(true);
            return known;
        };

        it("asks nothing the second time for the cards it found: the answers are kept", async () => {
            const known = await askedBefore();
            const first = log.requests.length;
            expect(first).toBeGreaterThan(0);
            const again = await collect(catalogue.resolve(known, context()));
            expect(log.requests.length).toBe(first);
            expect(again.filter((r) => r.status === "found")).toHaveLength(known.length);
        });

        it("works with no connection for the cards it found before", async () => {
            const known = await askedBefore();
            log.offline = true;
            const offline = await collect(catalogue.resolve(known, context()));
            expect(offline.filter((r) => r.status === "found")).toHaveLength(known.length);
        });

        it("says the catalogue is unavailable, for every line, when it cannot be reached", async () => {
            log.offline = true;
            const asked = lines();
            const results = await collect(catalogue.resolve(asked, context()));
            expect(results).toHaveLength(asked.length);
            for (const result of results) {
                expect(result.status, result.line.raw).toBe("unavailable");
                if (result.status !== "unavailable") continue;
                expect(isUnavailable(result.reason.kind)).toBe(true);
                expect(result.reason.message).toContain(module.sources[0].name);
            }
        }, 30000);

        it("makes no request and gives nothing once it is told to stop", async () => {
            const controller = new AbortController();
            controller.abort();
            const results = await collect(catalogue.resolve(lines(), context({ signal: controller.signal })));
            expect(results).toEqual([]);
            expect(log.requests).toEqual([]);
        });

        it("keeps its requests apart by the time it declares", async () => {
            if (RECORDING || !setup.minSpacingMs) return;
            await collect(catalogue.resolve(lines(), context()));
            const times = log.requests.map((request) => request.at);
            for (let i = 1; i < times.length; i++) {
                // Timers fire a few milliseconds either way
                expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(setup.minSpacingMs - 20);
            }
        });

        it("takes the printing options it declares", async () => {
            for (const option of module.capabilities.printingOptions) {
                const asked = lines();
                const results = await collect(catalogue.resolve(asked, context({ options: { [option.id]: !option.default } })));
                expect(results, option.id).toHaveLength(asked.length);
                expect(log.unknown).toEqual([]);
            }
        });

        if (setup.otherLanguage) {
            const { line: text, lang } = setup.otherLanguage;
            it("gives a card in the language a line asks for", async () => {
                expect(module.capabilities.languages.map((language) => language.code)).toContain(lang);
                const line = lineOf(text)!;
                expect(line.lang).toBe(lang);
                const [result] = await collect(catalogue.resolve([line], context()));
                expect(log.unknown).toEqual([]);
                expect(result.status).toBe("found");
                if (result.status !== "found") return;
                expect(result.print.lang).toBe(lang);

                // Completed, it is still the printing in that language, and so is the card made from it
                const full = catalogue.complete ? await catalogue.complete(result.print, context()) : result.print;
                expect(log.unknown).toEqual([]);
                expect(full.lang).toBe(lang);
                const source = module.sources.find((s) => s.id === full.ref.source)!;
                expect(source.pictureId(source.pictureUrl(full, "full")!)).toBe(source.pictureId(source.pictureUrl(result.print, "full")!));
                expect(module.toCard(full).lang).toBe(lang);
            });
        }

        if (setup.twoFacedLine) {
            const text = setup.twoFacedLine;
            it("gives both faces of a two-faced card, each with its picture", async () => {
                expect(module.capabilities.twoFaced).toBe(true);
                const [result] = await collect(catalogue.resolve([lineOf(text)!], context()));
                expect(log.unknown).toEqual([]);
                expect(result.status).toBe("found");
                if (result.status !== "found") return;
                expect(result.print.faces).toHaveLength(2);
                const source = module.sources.find((s) => s.id === result.print.ref.source)!;
                expect(source.pictureUrl(result.print, "full", 0)).toMatch(/^https:\/\//);
                expect(source.pictureUrl(result.print, "full", 1)).toMatch(/^https:\/\//);
                expect(source.pictureUrl(result.print, "full", 1)).not.toBe(source.pictureUrl(result.print, "full", 0));
                // A source whose addresses tell the faces apart tells these two apart
                if (source.isSecondFace) {
                    expect(source.isSecondFace(source.pictureUrl(result.print, "full", 0)!)).toBe(false);
                    expect(source.isSecondFace(source.pictureUrl(result.print, "full", 1)!)).toBe(true);
                }
            });
        }

        if (setup.cardWithTokens) {
            const card = setup.cardWithTokens;
            it("says which tokens a card makes, as they are kept on the card", async () => {
                const [made] = await catalogue.tokens!([card]);
                expect(log.unknown).toEqual([]);
                expect(made.name).toBe(card.name);
                expect(made.token_parts?.length).toBeGreaterThan(0);
            });

            it("names the tokens that go with a card, as lines of a list", async () => {
                const related = await catalogue.related!([card]);
                expect(log.unknown).toEqual([]);
                expect(related.length).toBeGreaterThan(0);
                for (const line of related) {
                    expect(line.name.trim()).not.toBe("");
                    expect(line.token).toBe(true);
                }
            });
        }

        if (setup.searchFor) {
            const query = setup.searchFor;
            it("searches, and lists a card's printings, as printings of this game with pictures", async () => {
                const found: Printing[] = await catalogue.search!(query, context());
                expect(log.unknown).toEqual([]);
                expect(found.length).toBeGreaterThan(0);
                const printings = await catalogue.printings(found[0].name, context());
                expect(log.unknown).toEqual([]);
                expect(printings.length).toBeGreaterThan(0);
                for (const print of [...found, ...printings]) {
                    expect(print.ref.game).toBe(module.id);
                    const source = module.sources.find((s) => s.id === print.ref.source)!;
                    expect(source.pictureUrl(print, "full")).toMatch(/^https:\/\//);
                }
            });

            it("says so when a search cannot reach the catalogue: an error ready to show, naming the source", async () => {
                log.offline = true;
                const error: unknown = await catalogue.search!(query, context()).catch((reason: unknown) => reason);
                expect(error).toBeInstanceOf(CatalogueUnavailable);
                expect(isUnavailable((error as CatalogueUnavailable).kind)).toBe(true);
                expect((error as CatalogueUnavailable).message).toContain(module.sources[0].name);
            }, 30000);

            it("asks nothing for a search of one letter", async () => {
                expect(await catalogue.search!("a", context())).toEqual([]);
                expect(log.requests).toEqual([]);
            });

            it("takes every option of the choices its search declares", async () => {
                const choices = module.sources.flatMap((source) => source.filters).filter((facet) => facet.scope === "search");
                for (const facet of choices) {
                    for (const option of facet.options === "from-results" ? [] : facet.options) {
                        const found = await catalogue.search!(query, { ...context(), choices: { [facet.id]: option.value } });
                        expect(log.unknown, `${facet.id}=${option.value}`).toEqual([]);
                        expect(found.length, `${facet.id}=${option.value}`).toBeGreaterThan(0);
                        for (const print of found) expect(print.ref.game).toBe(module.id);
                    }
                }
            });

            it("lists what the art window shows for a card, each with a picture, and completes a printing into a card", async () => {
                const found = await catalogue.search!(query, context());
                const listed = catalogue.cardPictures === "name-search"
                    ? await catalogue.search!(found[0].name, context())
                    : await catalogue.printings(found[0].name, context());
                expect(log.unknown).toEqual([]);
                expect(listed.length).toBeGreaterThan(0);
                for (const print of listed) {
                    const source = module.sources.find((s) => s.id === print.ref.source)!;
                    expect(source.pictureUrl(print, "full"), print.ref.id).toMatch(/^https:\/\//);
                    // The picture's id at its source is what a card stores: the source knows it as its own
                    expect(source.owns(source.pictureId(source.pictureUrl(print, "full")!))).toBe(true);
                    // A card known by its set and number alone can be asked for
                    expect(catalogue.printingId(print.set, print.number)).toBe(print.ref.id);
                }

                // A printing from a list or a search, in full: the same printing, as a card of this game
                const light = listed[0];
                const full = catalogue.complete ? await catalogue.complete(light, context()) : light;
                expect(log.unknown).toEqual([]);
                expect(full.ref).toEqual(light.ref);
                expect(full.set).toBe(light.set);
                expect(full.number).toBe(light.number);
                const card = module.toCard(full);
                expect(card).toMatchObject({ game: module.id, source: light.ref.source });
                expect(card.name.trim()).not.toBe("");
                expect(card.set).toBe(light.set);
                expect(card.number).toBe(light.number);
            });

            if (catalogue.closest) {
                it("offers the closest card for a name that is not one, and none (no error) when it cannot be reached", async () => {
                    const guess = await catalogue.closest!(query, context());
                    expect(log.unknown).toEqual([]);
                    expect(guess).not.toBeNull();
                    expect(guess!.ref.game).toBe(module.id);
                    expect(guess!.name.trim()).not.toBe("");
                    const source = module.sources.find((s) => s.id === guess!.ref.source)!;
                    expect(source.pictureUrl(guess!, "full")).toMatch(/^https:\/\//);

                    await setup.reset?.();
                    log.offline = true;
                    expect(await catalogue.closest!(`${query} zz`, context())).toBeNull();
                }, 30000);
            }

            if (catalogue.sets) {
                it("lists its sets, each with an id and a name", async () => {
                    const sets = await catalogue.sets!("en");
                    expect(log.unknown).toEqual([]);
                    expect(sets.length).toBeGreaterThan(0);
                    for (const set of sets) {
                        expect(set.id.trim()).not.toBe("");
                        expect(set.name.trim()).not.toBe("");
                        if (set.icon !== undefined) expect(set.icon).toMatch(/^https:\/\//);
                    }
                });
            }
        }

        if (setup.twoFacedLine && setup.searchFor) {
            const text = setup.twoFacedLine;
            it("lists a two-faced card's printings with both faces, front first, whichever face is asked for", async () => {
                // A printing with one picture (the card as a print of its art) has no faces; the others have both
                const [result] = await collect(catalogue.resolve([lineOf(text)!], context()));
                expect(result.status).toBe("found");
                if (result.status !== "found") return;
                const [front, back] = result.print.faces!.map((face) => face.name);
                for (const asked of [front, back]) {
                    const listed = await catalogue.printings(asked, context());
                    expect(log.unknown).toEqual([]);
                    const twoFaced = listed.filter((print) => !!print.faces);
                    expect(twoFaced.length, asked).toBeGreaterThan(0);
                    for (const print of twoFaced) {
                        expect(print.faces?.map((face) => face.name), asked).toEqual([front, back]);
                        const source = module.sources.find((s) => s.id === print.ref.source)!;
                        expect(source.pictureUrl(print, "full", 0)).toMatch(/^https:\/\//);
                        expect(source.pictureUrl(print, "full", 1)).toMatch(/^https:\/\//);
                        expect(source.pictureUrl(print, "full", 1)).not.toBe(source.pictureUrl(print, "full", 0));
                    }
                }
            });
        }
    });
}
