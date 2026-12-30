/** Deleting and duplicating cards, with the real database: the cards of the project, their backs and the uses counted on every picture. */
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { useProjectStore } from "@/store/projectStore";
import { useUndoRedoStore } from "@/store/undoRedo";
import type { CardOption } from "../../../shared/types";
import { undoableDeleteCard, undoableDeleteCardsBatch, undoableDuplicateCardsBatch, undoableUpdateCardBleedFill, undoableUpdateCardBleedSettings } from "./undoableActions";

const history = useUndoRedoStore.getState;
const FRONT = "https://pictures.lantern-tide.example/front.webp";
const BACK = "https://pictures.lantern-tide.example/back.webp";
const card = (uuid: string, order: number, more: Partial<CardOption> = {}): CardOption => ({ uuid, name: uuid, order, isUserUpload: false, projectId: "p", ...more });
const everything = async () => ({ cards: await db.cards.toArray(), images: await db.images.toArray() });

beforeEach(async () => {
    for (const table of [db.cards, db.images]) await table.clear();
    useProjectStore.setState({ currentProjectId: "p" });
    useUndoRedoStore.setState({ undoStack: [], redoStack: [], isPerformingAction: false });
});

describe("undoing the deletion of a card", () => {
    beforeEach(async () => {
        await db.cards.bulkAdd([
            card("front", 10, { imageId: FRONT, source: "scryfall", linkedBackId: "back" }),
            card("back", 10, { imageId: BACK, source: "scryfall", linkedFrontId: "front" }),
        ]);
        await db.images.bulkAdd([{ id: FRONT, refCount: 1 }, { id: BACK, refCount: 1 }]);
    });

    it("brings back the card with its back and both pictures", async () => {
        const before = await everything();
        await undoableDeleteCard("front");
        expect(await everything()).toEqual({ cards: [], images: [] });
        expect(history().undoStack).toMatchObject([{ type: "DELETE_CARD", description: 'Delete "front"' }]);

        await history().undo();
        expect(await everything()).toEqual(before);
        await history().redo();
        expect(await everything()).toEqual({ cards: [], images: [] });
        await history().undo();
        expect(await everything()).toEqual(before);
    });

    it.each([["one card", () => undoableDeleteCard("back")], ["a selection", () => undoableDeleteCardsBatch(["back"])]])("links a back deleted alone to its front again: %s", async (_, remove) => {
        const before = await everything();
        await remove();
        expect((await db.cards.get("front"))?.linkedBackId).toBeUndefined();

        await history().undo();
        expect(await everything()).toEqual(before);
        await history().redo();
        expect((await db.cards.get("front"))?.linkedBackId).toBeUndefined();
        expect(await db.cards.get("back")).toBeUndefined();
    });
});

it("duplicating a selection leaves the cards of the other projects as they are", async () => {
    const other = card("other", 7, { projectId: "q" });
    await db.cards.bulkAdd([card("a", 5), other, card("b", 8)]);
    const [copy] = await undoableDuplicateCardsBatch(["a"]);

    expect(await db.cards.get("other")).toEqual(other);
    const mine = await db.cards.where("projectId").equals("p").sortBy("order");
    expect(mine.map(({ uuid, order }) => [uuid, order])).toEqual([["a", 10], [copy, 20], ["b", 30]]);
});

it.each([
    ["mode and widths", () => undoableUpdateCardBleedSettings(["a"], { hasBuiltInBleed: true, bleedMode: "existing", existingBleedMm: 2 }), { bleedMode: "existing", existingBleedMm: 2 }],
    ["fill", () => undoableUpdateCardBleedFill(["a"], { bleedFill: "solid", bleedFillColor: "#112233" }), { bleedFill: "solid", bleedFillColor: "#112233" }],
])("bleed settings reach the cards of the project with the same picture, and no other project: %s", async (_, change, written) => {
    const other = card("other", 10, { projectId: "q", imageId: FRONT, bleedMode: "none", bleedFill: "mirror" });
    const mine = [card("a", 10, { imageId: FRONT }), card("b", 20, { imageId: FRONT })];
    await db.cards.bulkAdd([...mine, other]);
    await db.images.add({ id: FRONT, refCount: 2 });

    await change();
    for (const uuid of ["a", "b"]) expect(await db.cards.get(uuid)).toMatchObject(written);
    expect(await db.cards.get("other")).toEqual(other);
    await db.cards.update("other", { bleedFill: "extend", bleedMode: "generate" });
    await history().undo();
    for (const card of mine) expect(await db.cards.get(card.uuid)).toMatchObject(card);
    expect(await db.cards.get("a")).not.toMatchObject(written);
    await history().redo();
    expect(await db.cards.get("b")).toMatchObject(written);
    expect(await db.cards.get("other")).toEqual({ ...other, bleedFill: "extend", bleedMode: "generate" });
});
