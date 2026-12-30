/**
 * Lists: every sample reads as what it is, every line gives the card it must,
 * and what the app's own import then has in its database is that card, with
 * its details, its section, its picture and its back. What the game writes of
 * a card reads back as the same card.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { readLink } from "@/components/Upload/readLink";
import { buildDecklist } from "@/helpers/decklistHelper";
import { ImportOrchestrator } from "@/helpers/ImportOrchestrator";
import { toIntent, type ImportIntent } from "@/helpers/importParsers";
import { useProjectStore } from "@/store/projectStore";
import { setServerStatusForTests } from "@/store/serverStatus";
import { useSettingsStore } from "@/store/settings";
import { useUndoRedoStore } from "@/store/undoRedo";
import type { CardOption } from "../../../../shared/types";
import { artTabOf } from "../artTabs";
import { relayUrlNow } from "../availability";
import { chooseMessage } from "../shared/failures";
import { withoutRelay } from "../shared/reach";
import { pictureOf } from "../shared/transfer";
import type { GameModule, ListImporter, ListReading, ReadLine, Resolution } from "../types";
import { ruleAccepts } from "../../../../shared/relay/match";
import { extracted } from "../../../../shared/relay/relay";
import { collect, context, exampleLines, readFixture, saveAnswers, serveAnswers, type ConformanceSetup, type LineCase, type ListSample } from "./setup.testutil";

// ---------------------------------------------------------------------------
// The app's own import, on what the setup has of the catalogue
// ---------------------------------------------------------------------------

/**
 * From now on the module's requests are answered from its setup: the recorded
 * answers, or the files of its download, whichever way they are asked for.
 * Returns the requests nothing there answers.
 */
export function serveCatalogue(setup: ConformanceSetup): { unknown: string[] } {
    if (!setup.bulk) return serveAnswers(setup);
    const { files } = setup.bulk;
    const unknown: string[] = [];
    vi.mocked(fetch).mockReset();
    vi.mocked(fetch).mockImplementation(async (input) => {
        const address = withoutRelay(String(input), relayUrlNow());
        if (files[address]) return new Response(readFixture(setup, files[address]), { status: 200 });
        unknown.push(address);
        throw new TypeError("Failed to fetch");
    });
    return { unknown };
}

/** An empty project of the game, open, with nothing to undo. */
export async function openEmptyProject(module: GameModule): Promise<void> {
    for (const table of [db.cards, db.images, db.projects]) await table.clear();
    await db.projects.add({ id: "conformance", name: "Conformance", createdAt: 0, lastOpenedAt: 0, cardCount: 0, settings: {} });
    useProjectStore.setState({ currentProjectId: "conformance" });
    useSettingsStore.setState({ activeTcg: module.id });
    useUndoRedoStore.setState({ undoStack: [], redoStack: [] });
}

export interface StoredFront extends CardOption {
    back: CardOption;
}

/** Import entries into the project. Returns its fronts, in their order, each with its back. */
export async function importEntries(entries: ImportIntent[]): Promise<StoredFront[]> {
    const { finished } = await ImportOrchestrator.process(entries);
    await finished;
    const cards = await db.cards.toArray();
    return cards.filter((card) => !card.linkedFrontId).sort((a, b) => a.order - b.order)
        .map((card) => ({ ...card, back: cards.find((back) => back.linkedFrontId === card.uuid)! }));
}

/** The entries the list box makes of lines read from it. */
export const entriesOf = (module: GameModule, lines: readonly ReadLine[]): ImportIntent[] =>
    lines.map(toIntent).map((entry) => ({ ...entry, sourcePreference: entry.sourcePreference ?? artTabOf(module.id, module.sources[0].id) }));

/** The address of a stored card's picture. */
export async function pictureOfCard(card: CardOption | undefined): Promise<string | undefined> {
    return card?.imageId ? (await db.images.get(card.imageId))?.sourceUrl : undefined;
}

/** That a stored card is what its line came to, in every field that comes from the list or from the catalogue. */
async function expectStored(module: GameModule, card: StoredFront, line: ReadLine, result: Resolution): Promise<void> {
    expect(card, line.raw).toMatchObject({ game: module.id, projectId: "conformance", isUserUpload: false });

    if (result.status === "found") {
        const { print } = result;
        const { name, set, number, lang, ref, variant, attributes } = module.toCard(print, line);
        expect({ name: card.name, set: card.set, number: card.number, lang: card.lang, source: card.source }, line.raw).toEqual({ name, set, number, lang, source: print.ref.source });
        expect(card.set && card.number, line.raw).toBeTruthy();
        // (a catalogue with its own way through a list gives its cards itself, in the fields every card has)
        if (!module.catalogue!.resolveList) expect({ ref: card.ref, variant: card.variant, attributes: card.attributes }, line.raw).toEqual({ ref, variant, attributes });
        expect(card.category, line.raw).toBe(line.section);
        expect(card.lookupError, line.raw).toBeUndefined();
        expect(card.awaitsChoice, line.raw).toBeUndefined();
        expect(await pictureOfCard(card), line.raw).toBe(pictureOf(module, print));
        if (print.faces) {
            expect(card.back.name, line.raw).toBe(print.faces[1].name);
            expect(await pictureOfCard(card.back), line.raw).toBe(pictureOf(module, print, "full", 1));
        }
        return;
    }

    expect(card.imageId, line.raw).toBeUndefined();
    if (result.status === "ambiguous") {
        expect(card, line.raw).toMatchObject({ name: line.asked, awaitsChoice: true, lookupError: chooseMessage(result.why, result.candidates.length) });
        expect(card.category, line.raw).toBe(line.section);
    } else {
        expect([line.asked, line.name], line.raw).toContain(card.name);
        expect(card.lookupError, line.raw).toBe(result.reason.message);
        expect(card.awaitsChoice, line.raw).toBeUndefined();
    }
}

// ---------------------------------------------------------------------------
// Nothing passed over that nobody meant to be
// ---------------------------------------------------------------------------

/** The lines of a paste that a reading says nothing of: neither cards nor left out. */
export function passedOver(text: string, { lines, leftOut }: ListReading): string[] {
    // One space for each run of spaces, and the breaks between lines kept: a card's line may have been put together from two
    const written = text.split(/\r?\n/).map((line) => line.trim().replace(/\s+/g, " ")).filter(Boolean).join("\n");
    const flat = written.replace(/\n/g, " ");
    const isWord = (sign: string | undefined) => !!sign && /[\p{L}\p{N}]/u.test(sign);
    /** Where a line stands from a place on: as a whole line if it can be, else as a part of one */
    const placeOf = (raw: string, from: number): number => {
        const wanted = raw.trim().replace(/\s+/g, " ");
        let part = -1;
        for (let at = flat.indexOf(wanted, from); at >= 0; at = flat.indexOf(wanted, at + 1)) {
            const end = at + wanted.length;
            if ((at === 0 || written[at - 1] === "\n") && (end === written.length || written[end] === "\n")) return at;
            if (part < 0 && !isWord(flat[at - 1]) && !isWord(flat[end])) part = at;
        }
        return part;
    };

    const over: string[] = [];
    let from = 0;
    const passTo = (to: number) => over.push(...written.slice(from, to).split("\n").map((piece) => piece.trim()).filter((piece) => /[\p{L}\p{N}]/u.test(piece)));
    const waiting = [lines.map((line) => line.raw), [...leftOut]];
    while (waiting.some((queue) => queue.length > 0)) {
        const [next] = waiting.filter((queue) => queue.length > 0).map((queue) => ({ queue, at: placeOf(queue[0], from) })).sort((a, b) => a.at - b.at);
        const raw = next.queue.shift()!;
        // Not in the text as it is written: nothing can be said of where it was
        if (next.at < 0) continue;
        passTo(next.at);
        from = next.at + raw.trim().replace(/\s+/g, " ").length;
    }
    passTo(written.length);
    return over;
}

/** What a sample does not account for: every line is a card, left out, a heading or noise, as many as it says. */
export function countProblems(sample: ListSample, reading: ListReading): string[] {
    if (sample.format === "whole") return [];
    const over = passedOver(sample.text, reading);
    const noise = sample.noise ?? [];
    const unread = noise.filter((line) => !over.includes(line.trim().replace(/\s+/g, " ")));
    const headings = over.length - noise.length;
    return [
        ...unread.map((line) => `said to be noise, and is not passed over: "${line}"`),
        ...(headings === (sample.headings ?? 0) ? [] : [`${sample.headings ?? 0} headings and ${noise.length} lines of noise are expected; passed over: ${over.map((line) => `"${line}"`).join(", ") || "nothing"}`]),
    ];
}

// ---------------------------------------------------------------------------
// What a site answers, as the app gets it
// ---------------------------------------------------------------------------

/** What the app gets of a site's answer: the whole of it, or, by a rule that gives "text", what the relay finds on the page. */
export function throughRules(importer: Pick<ListImporter, "relay">, address: string, page: string): string {
    const rule = importer.relay?.find((one) => ruleAccepts(one, address));
    return rule?.gives === "text" ? new TextDecoder().decode(extracted(rule, page)) : page;
}

/** The expressions of an importer's rules that capture nothing on any of the pages recorded for them. */
export function extractProblems(importer: Pick<ListImporter, "id" | "relay">, pages: readonly { address: string; page: string }[]): string[] {
    return (importer.relay ?? []).flatMap((rule) => Object.entries(rule.extract ?? {}).flatMap(([name, expression]) => {
        const isFound = pages.some(({ address, page }) => ruleAccepts(rule, address) && new RegExp(expression).exec(page)?.[1] !== undefined);
        return isFound ? [] : [`${importer.id}: "${name}" (${expression}) is on no recorded page of ${rule.host}`];
    }));
}

export function describeLists(setup: ConformanceSetup): void {
    const { module } = setup;
    const { catalogue, list } = module;
    if (!catalogue || !list) return;
    const samples = setup.lists ?? [];
    const cases = setup.lines ?? [];

    describe("its lists", () => {
        it("have a sample for every format it declares", () => {
            const labels = list.formats.map((format) => format.label);
            expect(samples.filter((sample) => sample.format !== "whole" && !labels.includes(sample.format)).map((sample) => sample.format)).toEqual([]);
            expect(labels.filter((label) => !samples.some((sample) => sample.format === label))).toEqual([]);
        });

        for (const sample of samples) {
            it(`read as what they are: ${sample.format}, "${sample.text.slice(0, 40).replace(/\s+/g, " ")}"`, () => {
                const reading = list.read(sample.text);
                const { lines, leftOut } = reading;
                expect(lines).toHaveLength(sample.entries);
                expect(lines.reduce((sum, line) => sum + line.quantity, 0)).toBe(sample.copies);
                for (const line of sample.includes) expect(lines).toContainEqual(expect.objectContaining(line));
                expect(leftOut).toEqual(sample.leftOut ?? []);
                expect(countProblems(sample, reading), "Lines passed over: `headings` says how many are headings, `noise` which are noise").toEqual([]);
                for (const line of lines) {
                    expect(line.asked.trim(), line.raw).not.toBe("");
                    expect(line.name || line.ref || line.number, line.raw).toBeTruthy();
                }
            });
        }

        it("read every example of the list box and its help as one card", () => {
            const examples = exampleLines(module);
            expect(examples.length).toBeGreaterThan(0);
            for (const example of examples) {
                const { lines, leftOut } = list.read(example);
                expect(lines, example).toHaveLength(1);
                expect(leftOut, example).toEqual([]);
                expect(lines[0].quantity, example).toBeGreaterThanOrEqual(1);
            }
        });

        it("read nothing where there is nothing", () => {
            for (const text of ["", "\n\n", "  \r\n \t "]) expect(list.read(text)).toEqual({ lines: [], leftOut: [] });
        });

        const reads = (item: LineCase) => list.read(item.line).lines;
        const gives = (item: LineCase) => `"${item.line}" ${item.expect === "found" ? `is ${item.card}` : item.expect === "choose" ? `asks (${item.why})` : `is ${item.expect.replace("-", " ")}`}`;

        describe("line by line", () => {
            let unknown: string[] = [];
            beforeEach(async () => {
                await setup.reset?.();
                unknown = serveCatalogue(setup).unknown;
            });
            afterAll(() => saveAnswers(setup));

            for (const item of cases) {
                it(gives(item), async () => {
                    const lines = reads(item);
                    if (item.expect === "no-card") {
                        expect(lines).toEqual([]);
                        return;
                    }
                    expect(lines).toHaveLength(1);
                    const [result] = await collect(catalogue.resolve(lines, context()));
                    expect(unknown).toEqual([]);
                    expect(result.line).toBe(lines[0]);
                    if (item.expect === "found") {
                        expect(result.status).toBe("found");
                        if (result.status !== "found") return;
                        expect(result.print.name).toBe(item.card);
                        if (item.ref !== undefined) expect(result.print.ref.id).toBe(item.ref);
                        if (item.lang !== undefined) expect(result.print.lang).toBe(item.lang);
                        expect(result.readAs).toBe(item.readAs);
                        expect(result.printingNotFound).toBe(item.printingNotFound);
                    } else if (item.expect === "choose") {
                        expect(result.status).toBe("ambiguous");
                        if (result.status !== "ambiguous") return;
                        expect(result.why).toBe(item.why);
                        if (typeof item.cards === "number") expect(result.candidates).toHaveLength(item.cards);
                        else expect(result.candidates.map((print) => print.name)).toEqual(item.cards);
                    } else {
                        expect(result.status).toBe("not-found");
                        if (item.kind && result.status === "not-found") expect(result.reason.kind).toBe(item.kind);
                    }
                });
            }
        });

        describe("on the page, through the app's own import", () => {
            let unknown: string[] = [];
            beforeEach(async () => {
                await setup.reset?.();
                unknown = serveCatalogue(setup).unknown;
                await openEmptyProject(module);
            });
            afterAll(() => saveAnswers(setup));

            /** What each line comes to, by the line. */
            const resultsOf = async (lines: readonly ReadLine[]) =>
                new Map((await collect(catalogue.resolve(lines, context()))).map((result) => [result.line, result]));

            /** That the cards are those of the lines, copy by copy, in their order. */
            const expectCards = async (fronts: readonly StoredFront[], lines: readonly ReadLine[]) => {
                const results = await resultsOf(lines);
                const copies = lines.flatMap((line) => Array.from({ length: line.quantity }, () => line));
                expect(fronts).toHaveLength(copies.length);
                for (const [i, front] of fronts.entries()) await expectStored(module, front, copies[i], results.get(copies[i])!);
            };

            for (const item of cases) {
                it(gives(item), async () => {
                    const lines = reads(item);
                    const fronts = await importEntries(entriesOf(module, lines));
                    expect(unknown).toEqual([]);
                    await expectCards(fronts, lines);
                    if (item.expect === "no-card") expect(fronts).toEqual([]);

                    if (item.expect === "choose") {
                        // Cards that wait for a choice are added like any others: one step takes them back, one brings them again
                        await useUndoRedoStore.getState().undo();
                        expect(await db.cards.count()).toBe(0);
                        await useUndoRedoStore.getState().redo();
                        const again = (await db.cards.toArray()).filter((card) => !card.linkedFrontId);
                        expect(again.map(({ name, awaitsChoice, category }) => ({ name, awaitsChoice, category })))
                            .toEqual(fronts.map(({ name, category }) => ({ name, awaitsChoice: true, category })));
                    }
                });
            }

            // Whole pastes, where every card is at hand
            for (const sample of catalogue.bulk ? samples : []) {
                it(`every card of a paste, in its order and its section, and nothing of what surrounds them: ${sample.format}`, async () => {
                    const { lines } = list.read(sample.text);
                    const fronts = await importEntries(entriesOf(module, lines));
                    expect(unknown).toEqual([]);
                    expect(fronts).toHaveLength(sample.copies);
                    await expectCards(fronts, lines);
                });
            }

            if (list.write) {
                const same = ({ name, set, number, ref, variant, lang, awaitsChoice }: CardOption) => ({ name, set, number, ref, variant, lang, awaitsChoice });
                const written = [...cases.filter((item) => item.expect === "choose" || item.expect === "found").map(({ line }) => line), ...(catalogue.bulk ? samples.map(({ text }) => text) : [])];

                it("copied as a list and pasted again, the same cards", async () => {
                    const before = await importEntries(entriesOf(module, written.flatMap((text) => list.read(text).lines)));
                    expect(before.length).toBeGreaterThan(0);
                    const pictures = await Promise.all(before.map(pictureOfCard));
                    const copied = buildDecklist(before, { style: "withSetNum", projectGame: module.id, language: "en" });

                    const { lines, leftOut } = list.read(copied);
                    expect(leftOut).toEqual([]);
                    await openEmptyProject(module);
                    const after = await importEntries(entriesOf(module, lines));
                    expect(unknown).toEqual([]);
                    expect(after.map(same)).toEqual(before.map(same));
                    expect(await Promise.all(after.map(pictureOfCard))).toEqual(pictures);
                });
            }
        });

        describe("from links", () => {
            const { listImporters } = module.capabilities;
            let usualFetch: typeof fetch;
            beforeEach(async () => {
                await openEmptyProject(module);
                setServerStatusForTests("available");
                usualFetch = globalThis.fetch;
            });
            afterEach(() => {
                setServerStatusForTests("checking");
                vi.stubGlobal("fetch", usualFetch);
            });

            for (const { url, answers, copies } of setup.importers ?? []) {
                it(`${url}`, async () => {
                    const importers = listImporters.filter((importer) => importer.matches(url));
                    expect(importers).toHaveLength(1);
                    // Asked the way the list box asks: directly, or by the importer's own relay rules
                    vi.stubGlobal("fetch", vi.fn(async (from: RequestInfo | URL) => {
                        const address = withoutRelay(String(from), relayUrlNow());
                        expect(Object.keys(answers)).toContain(address);
                        return new Response(throughRules(importers[0], address, readFixture(setup, answers[address])), { status: 200 });
                    }));
                    const { lines, leftOut } = await readLink(importers[0], url);
                    expect(leftOut).toEqual([]);
                    expect(lines.length).toBeGreaterThan(0);
                    expect(lines.reduce((sum, line) => sum + line.quantity, 0)).toBe(copies);
                    for (const line of lines) expect(line.asked.trim()).not.toBe("");

                    if (!catalogue.bulk) return;
                    vi.stubGlobal("fetch", usualFetch);
                    const { unknown } = serveCatalogue(setup);
                    const fronts = await importEntries(entriesOf(module, lines));
                    expect(unknown).toEqual([]);
                    expect(fronts).toHaveLength(copies);
                    expect(fronts.filter((card) => card.lookupError && !card.awaitsChoice).map((card) => card.name)).toEqual([]);
                });
            }

            it("find on the sites' own pages what their rules look for", () => {
                const pages = (setup.importers ?? []).flatMap(({ answers }) => Object.entries(answers).map(([address, file]) => ({ address, page: readFixture(setup, file) })));
                expect(listImporters.flatMap((importer) => extractProblems(importer, pages))).toEqual([]);
            });

            it("have one for every site it declares", () => {
                const tried = new Set((setup.importers ?? []).map(({ url }) => listImporters.find((importer) => importer.matches(url))?.id));
                expect(listImporters.filter((importer) => !tried.has(importer.id)).map((importer) => importer.id)).toEqual([]);
            });
        });
    });
}
