/**
 * A card written to a shared link and read back is the same card, with the
 * same picture and the same back. The link is the app's own: written by
 * helpers/shareHelper.ts, opened as the page opens one, imported as any list.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { deserializeForImport, gameFromShare, serializeCards, serializeSettings, type ShareData } from "@/helpers/shareHelper";
import { convertToImportIntents } from "@/hooks/useShareUrl";
import { pictureOf } from "../shared/transfer";
import type { Printing, ReadLine } from "../types";
import { entriesOf, importEntries, openEmptyProject, pictureOfCard, serveCatalogue, type StoredFront } from "./lists.testutil";
import { context, saveAnswers, type ConformanceSetup } from "./setup.testutil";

export function describeSharing(setup: ConformanceSetup): void {
    const { module } = setup;
    const { catalogue, list } = module;
    if (!catalogue || !list) return;

    // Of a catalogue asked live, only the lines that name a printing: a shared card is asked for by its set and number,
    // and the recorded answers are to what the lines ask
    const cases = (setup.lines ?? []).flatMap((item) => (item.expect === "found" && (catalogue.bulk || (item.ref !== undefined && !item.lang)) ? [item] : []));

    describe("its cards in a shared link", () => {
        let unknown: string[] = [];
        beforeEach(async () => {
            await setup.reset?.();
            unknown = serveCatalogue(setup).unknown;
            await openEmptyProject(module);
        });
        afterAll(() => saveAnswers(setup));

        /** The project written to a link, and the link opened by somebody else. */
        async function throughLink(): Promise<StoredFront[]> {
            const cards = await db.cards.toArray();
            const { shareCards, dfc, skipped } = serializeCards(cards);
            expect(skipped).toBe(0);
            const st = serializeSettings({ activeTcg: module.id }, { all: cards, shared: shareCards });
            const link = JSON.parse(JSON.stringify({ v: 1, c: shareCards, dfc, st })) as ShareData;
            expect(gameFromShare(link.st, link.c).activeTcg).toBe(module.id);

            await openEmptyProject(module);
            const opened = deserializeForImport(link);
            const fronts = await importEntries(convertToImportIntents(opened.cards, opened.dfcLinks));
            expect(unknown).toEqual([]);
            return fronts;
        }

        /** What a card is on either side of a link. */
        const seen = async (card: StoredFront) => {
            const { name, set, number, lang, game, source, ref, variant, attributes, category, lookupError, back } = card;
            return {
                name, set, number, lang, game, source, ref, variant, attributes, category, lookupError, picture: await pictureOfCard(card),
                back: { name: back.name, picture: await pictureOfCard(back) },
            };
        };

        it.each(cases.map((item) => [item.line, item] as const))("come back the same: \"%s\"", async (text, item) => {
            const written = await Promise.all((await importEntries(entriesOf(module, list.read(text).lines))).map(seen));
            expect(written.length).toBeGreaterThan(0);
            for (const card of written) expect(card.picture).toMatch(/^https:/);

            const read = await Promise.all((await throughLink()).map(seen));
            // A link says no language: the card has the picture it had, whatever its catalogue calls it
            const told = ({ name, lang, back, ...card }: (typeof read)[number]) => (item.lang ? { ...card, back: back.picture } : { ...card, name, lang, back });
            expect(read.map(told)).toEqual(written.map(told));
        });

        if (catalogue.sharedNames === "ask") {
            it("versions with one set and one number each come back as themselves, with the back each has", async ({ skip }) => {
                const versions = new Map<string, Printing[]>();
                for (const { card } of cases) {
                    for (const print of await catalogue.printings(card, context())) {
                        const same = versions.get(`${print.set}/${print.number}`) ?? [];
                        if (!same.some((other) => other.ref.id === print.ref.id)) versions.set(`${print.set}/${print.number}`, [...same, print]);
                    }
                }
                const prints = [...versions.values()].filter((same) => same.length > 1).flat();
                if (prints.length === 0) return skip("no two versions of the cards tried have one set and number");

                const lines = prints.map(({ name, set, number, ref }): ReadLine => ({ raw: name, asked: name, quantity: 1, name, set, number, ref: ref.id }));
                const written = await importEntries(entriesOf(module, lines));
                const asThey = async (cards: readonly StoredFront[]) => Promise.all(cards.map(async (card) => ({
                    ref: card.ref, attributes: card.attributes, picture: await pictureOfCard(card), back: card.back.usesDefaultCardback ? null : await pictureOfCard(card.back),
                })));
                const are = prints.map((print) => ({
                    ref: module.toCard(print).ref, attributes: module.toCard(print).attributes, picture: pictureOf(module, print), back: print.faces ? pictureOf(module, print, "full", 1) : null,
                }));
                expect(await asThey(written)).toEqual(are);
                expect(await asThey(await throughLink())).toEqual(are);
            });
        }
    });
}
