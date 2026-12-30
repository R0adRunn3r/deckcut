/** The uses counted on a picture, and the pictures deleted, with the real database. */
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { useProjectStore } from "@/store/projectStore";
import { useUndoRedoStore } from "@/store/undoRedo";
import type { CardOption } from "../../../shared/types";
import { changeCardArtwork, createLinkedBackCard, createLinkedBackCardsBulk, deleteCard, removeImageRef } from "./dbUtils";
import { chooseCard, undoableAddCards, undoableChangeCardback, undoableChooseCard, undoableDeleteCard, undoableDeleteCardsBatch } from "./undoableActions";

const history = useUndoRedoStore.getState;
const SHARED = "https://pictures.lantern-tide.example/shared.webp";
const OTHER = "https://pictures.lantern-tide.example/other.webp";
const card = (uuid: string, more: Partial<CardOption> = {}): CardOption => ({ uuid, name: uuid, order: 10, isUserUpload: false, projectId: "p", source: "scryfall", imageId: SHARED, ...more });
const uses = async (id: string) => (await db.images.get(id))?.refCount;

beforeEach(async () => {
    for (const table of [db.cards, db.images, db.projects]) await table.clear();
    await db.projects.add({ id: "p", name: "P", createdAt: 0, lastOpenedAt: 0, cardCount: 0, settings: {} });
    useProjectStore.setState({ currentProjectId: "p" });
    useUndoRedoStore.setState({ undoStack: [], redoStack: [], isPerformingAction: false });
});

describe("a picture whose record counts one use, as after a project switch, stays while a card shows it", () => {
    beforeEach(async () => {
        await db.cards.bulkAdd([card("a"), card("b"), card("c")]);
        await db.images.add({ id: SHARED, refCount: 1 });
    });

    const both = (write: () => Promise<unknown>) => async () => { await write(); expect(await uses(SHARED)).toBe(2); };

    it("when one of the cards is deleted", both(() => deleteCard("a")));
    it("when one of the cards is deleted, undone and deleted again", both(async () => {
        await undoableDeleteCard("a");
        await history().undo();
        await history().redo();
    }));
    it("when a selection is deleted", async () => {
        await undoableDeleteCardsBatch(["a", "b"]);
        expect(await uses(SHARED)).toBe(1);
    });
    it("when one of the cards gets another picture", both(async () => changeCardArtwork(SHARED, OTHER, card("a"), false)));
    it("when an unused reference is dropped", async () => {
        await removeImageRef(SHARED);
        expect(await uses(SHARED)).toBe(3);
    });
    it("when a back that shows it gets another picture", async () => {
        await db.cards.bulkAdd([card("front", { imageId: undefined, linkedBackId: "back" }), card("back", { linkedFrontId: "front" })]);
        await createLinkedBackCardsBulk([{ frontUuid: "front", backImageId: OTHER, backName: "Back", options: { source: "scryfall" } }]);
        expect(await uses(SHARED)).toBe(3);
    });
    it("when an import that shows it is undone", async () => {
        await undoableAddCards([{ name: "New", isUserUpload: false, imageId: SHARED, source: "scryfall", projectId: "p" }]);
        await history().undo();
        expect(await uses(SHARED)).toBe(3);
    });
    it("when a choice is made on a card that shows it, and when that is undone", async () => {
        const choose = async (uuid: string, from: string, to: string) => {
            const chosen = await db.transaction("rw", db.cards, db.images, db.cardbacks, db.user_images, async () => {
                const front = (await db.cards.get(uuid))!;
                return chooseCard(front, [to], async () => { await changeCardArtwork(from, to, front, false); });
            });
            undoableChooseCard([chosen!]);
        };
        await choose("a", SHARED, OTHER);
        expect(await uses(SHARED)).toBe(2);
        await history().undo();
        expect(await db.images.get(SHARED)).toBeDefined();
        expect(await uses(OTHER)).toBeUndefined();

        await db.images.put({ id: OTHER, refCount: 1 });
        await db.cards.bulkAdd([card("d", { imageId: OTHER }), card("e", { imageId: OTHER })]);
        await choose("a", SHARED, OTHER);
        await db.images.update(OTHER, { refCount: 1 });
        await history().undo();
        expect(await uses(OTHER)).toBe(2);
    });
});

it("choosing the picture a card already has counts nothing", async () => {
    await db.cards.bulkAdd([card("a"), card("b")]);
    await db.images.add({ id: SHARED, refCount: 2 });
    await changeCardArtwork(SHARED, SHARED, card("a"), false, "Another name");
    expect(await uses(SHARED)).toBe(2);
});

it("undoing the first back of a card keeps its picture while another card shows it", async () => {
    await db.cards.bulkAdd([card("a", { imageId: undefined }), card("b")]);
    await db.images.add({ id: SHARED, refCount: 1 });
    await undoableChangeCardback(["a"], "cardback_builtin_blank", "Blank");
    const back = (await db.cards.get("a"))!.linkedBackId!;
    await db.cards.update(back, { imageId: SHARED, source: "scryfall" });
    await history().undo();
    expect(await db.cards.get(back)).toBeUndefined();
    expect(await uses(SHARED)).toBe(1);
});

it("a back made with a picture counts one use", async () => {
    await db.cards.add(card("a"));
    await db.images.add({ id: OTHER, refCount: 0 });
    await createLinkedBackCard("a", OTHER, "Back", { source: "scryfall" });
    expect(await uses(OTHER)).toBe(1);
});
