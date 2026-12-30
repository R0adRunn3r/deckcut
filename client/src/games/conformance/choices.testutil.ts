/**
 * A line that several cards fit: the cards offered for it, and the card it
 * becomes. The choice is made as the picture window makes it, on the card the
 * app's own import left waiting, and taken back with the app's own undo.
 */
import { act, renderHook } from "@testing-library/react";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useArtworkApplication } from "@/components/ArtworkModal/hooks/useArtworkApplication";
import { resetChoiceOrderForTests } from "@/components/ArtworkModal/choiceOrder";
import { db } from "@/db";
import { useSelectionStore } from "@/store/selection";
import { useUndoRedoStore } from "@/store/undoRedo";
import type { CardOption } from "../../../../shared/types";
import { pictureOf } from "../shared/transfer";
import type { Printing } from "../types";
import { entriesOf, importEntries, openEmptyProject, pictureOfCard, serveCatalogue } from "./lists.testutil";
import { collect, context, saveAnswers, type ConformanceSetup } from "./setup.testutil";

export function describeChoices(setup: ConformanceSetup): void {
    const { module } = setup;
    const { catalogue, list } = module;
    if (!catalogue?.choices || !list) return;
    const cases = (setup.lines ?? []).filter((item) => item.expect === "choose");

    describe("choosing among cards", () => {
        beforeEach(async () => {
            await setup.reset?.();
            serveCatalogue(setup);
            resetChoiceOrderForTests();
            useSelectionStore.setState({ selectedCards: new Set(), flippedCards: new Set() });
            await openEmptyProject(module);
        });
        afterAll(() => saveAnswers(setup));

        /** What the picture window does when a printing is clicked for a card that waits. */
        async function choose(card: CardOption, print: Printing): Promise<void> {
            const { result, unmount } = renderHook(() => useArtworkApplication({
                activeCard: card, modalCard: card, selectedFace: "front", applyToAll: false, withOthersWaiting: true,
                showChosen: () => { }, forgetChosen: () => { }, clearPreview: () => { }, handleFaceTabChange: () => { },
            }));
            await act(() => result.current.handleSelectPrinting(print, 0, { replacing: true }));
            unmount();
        }

        it("has a line to try it on", () => {
            expect(cases.length, "a line that expects \"choose\", in `lines`").toBeGreaterThan(0);
        });

        for (const item of cases) {
            it(`"${item.line}" is offered the cards the import counted, each with a name and a picture of its own`, async () => {
                const [line] = list.read(item.line).lines;
                const [result] = await collect(catalogue.resolve([line], context()));
                const { why, candidates } = await catalogue.choices!(line.asked, context());
                expect(result.status).toBe("ambiguous");
                if (result.status !== "ambiguous") return;
                expect(why).toBe(result.why);
                expect(candidates.map((print) => print.ref.id)).toEqual(result.candidates.map((print) => print.ref.id));
                expect(new Set(candidates.map((print) => pictureOf(module, print))).size).toBe(candidates.length);
            });

            it(`"${item.line}" becomes the card that is chosen, all its copies in one step, and waits again when that is undone`, async () => {
                const [line] = list.read(item.line).lines;
                const { candidates } = await catalogue.choices!(line.asked, context());
                const print = candidates[candidates.length - 1];
                const waiting = await importEntries(entriesOf(module, [{ ...line, quantity: 2 }]));
                expect(waiting.map((card) => card.awaitsChoice)).toEqual([true, true]);
                const picturesBefore = await db.images.toArray();

                await choose(waiting[0], print);
                const after = async () => (await db.cards.bulkGet(waiting.map((card) => card.uuid))) as CardOption[];
                const fields = module.toCard(print);
                for (const card of await after()) {
                    expect(card).toMatchObject({ name: print.name, set: print.set, number: print.number, game: module.id, source: print.ref.source, ref: fields.ref });
                    expect(card.attributes).toEqual(fields.attributes);
                    expect("awaitsChoice" in card || "lookupError" in card).toBe(false);
                    expect(await pictureOfCard(card)).toBe(pictureOf(module, print));
                    expect(card.category).toBe(line.section);
                    if (print.faces) expect(await pictureOfCard(await db.cards.get(card.linkedBackId!))).toBe(pictureOf(module, print, "full", 1));
                }
                // The card it is now has its printings under its name
                expect((await catalogue.printings(print.name, context(), { ref: fields.ref })).map((one) => one.ref.id)).toContain(print.ref.id);

                await useUndoRedoStore.getState().undo();
                // (which side of a card is up is the page's, and stays)
                const plain = ({ isFlipped: _flipped, ...card }: CardOption & { back?: CardOption }) => ({ ...card, back: undefined });
                expect((await after()).map(plain)).toEqual(waiting.map(plain));
                for (const { back } of waiting) expect(await db.cards.get(back.uuid)).toEqual(back);
                expect(await db.images.toArray()).toEqual(picturesBefore);

                await useUndoRedoStore.getState().redo();
                for (const card of await after()) expect(await pictureOfCard(card)).toBe(pictureOf(module, print));
            });
        }
    });
}
