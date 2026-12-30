/** Undoing a choice among several cards, with the real database: the cards, their backs and the uses counted on every picture. */
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db, type Image } from "@/db";
import { useProjectStore } from "@/store/projectStore";
import { useUndoRedoStore } from "@/store/undoRedo";
import type { CardOption } from "../../../shared/types";
import { addRemoteImage, changeCardArtwork, createLinkedBackCard } from "./dbUtils";
import { chooseCard, undoableChooseCard, type ChosenCard } from "./undoableActions";

const FRONT = "https://pictures.lantern-tide.example/cards/HB1-020.webp";
const BACK = "https://pictures.lantern-tide.example/cards/HB1-020_back.webp";
const UPLOAD = "a".repeat(64);
const history = useUndoRedoStore.getState;

async function waitingCard(uuid: string, back?: { id: string; name: string; more?: object }): Promise<CardOption> {
    await db.cards.put({ uuid, name: "Keeper", order: 10, isUserUpload: false, projectId: "p", awaitsChoice: true, lookupError: "2 cards have this name", category: "Crew", overrides: { brightness: 5 } } as CardOption);
    if (back) await createLinkedBackCard(uuid, back.id, back.name, back.more);
    return (await db.cards.get(uuid))!;
}

/** What the picture window writes: the front, and the other face as the back. */
const write = (uuid: string) => async () => {
    const front = (await db.cards.get(uuid))!;
    await changeCardArtwork(undefined, (await addRemoteImage([FRONT], 0, "scryfall"))!, front, false, "Keeper of the Lamp", undefined, { set: "HB1", number: "020", ref: "HB1-020", attributes: { type: "Leader" } }, false);
    const back = (front.linkedBackId ? await db.cards.get(front.linkedBackId) : undefined) ?? (await db.cards.get(await createLinkedBackCard(uuid, undefined, "The Lamp Unbound")))!;
    await changeCardArtwork(back.imageId, (await addRemoteImage([BACK], 0, "scryfall"))!, back, false, "The Lamp Unbound", undefined, { usesDefaultCardback: false }, false);
};
async function choose(...uuids: string[]): Promise<void> {
    const chosen = await db.transaction("rw", db.cards, db.images, db.cardbacks, db.user_images, async () => {
        const kept: (ChosenCard | null)[] = [];
        for (const uuid of uuids) kept.push(await chooseCard((await db.cards.get(uuid))!, [FRONT, BACK], write(uuid)));
        return kept.filter((one): one is ChosenCard => !!one);
    });
    undoableChooseCard(chosen);
}
/** Everything there is, to compare one moment with another */
const everything = async () => ({ cards: await db.cards.orderBy("uuid").toArray().catch(() => db.cards.toArray()), images: await db.images.toArray() });

describe("undoing a choice among several cards", () => {
    beforeEach(async () => {
        for (const table of [db.cards, db.images, db.user_images]) await table.clear();
        await db.user_images.put({ hash: UPLOAD, data: new Blob(["mine"]), type: "image/png", createdAt: 0 } as never);
        useProjectStore.setState({ currentProjectId: "p" });
        useUndoRedoStore.setState({ undoStack: [], redoStack: [] });
    });

    it("brings back a back of the person's own, with the picture nothing used any more", async () => {
        const upload: Image = { id: UPLOAD, refCount: 1, source: "upload-library", originalBlob: new Blob(["mine"]) } as Image;
        await waitingCard("a", { id: UPLOAD, name: "My back", more: { source: "upload-library" } });
        await db.images.put(upload);
        const before = await everything();
        await choose("a");
        expect(await db.images.get(UPLOAD)).toBeUndefined();
        const after = await everything();

        await history().undo();
        expect(await everything()).toEqual(before);
        await history().redo();
        expect(await everything()).toEqual(after);
        await history().undo();
        expect(await everything()).toEqual(before);
    });

    it("takes away the back it made for a card that had none, and makes the same one again", async () => {
        await waitingCard("a");
        const before = await everything();
        await choose("a");
        const after = await everything();
        expect(after.cards).toHaveLength(2);
        await history().undo();
        expect(await everything()).toEqual(before);
        expect(await db.cards.get("a")).not.toHaveProperty("linkedBackId");
        await history().redo();
        expect(await everything()).toEqual(after);
    });

    it("counts only its own uses of a picture that other cards have too", async () => {
        await addRemoteImage([FRONT], 3, "scryfall");
        await waitingCard("a", { id: "cardback_builtin_mtg", name: "Rose", more: { usesDefaultCardback: true } });
        await waitingCard("b", { id: "cardback_builtin_mtg", name: "Rose", more: { usesDefaultCardback: true } });
        await choose("a", "b");
        expect(history().undoStack.at(-1)).toMatchObject({ type: "CHANGE_ARTWORK", description: "Choose “Keeper of the Lamp” for 2 cards" });
        await history().undo();
        expect((await db.images.get(FRONT))?.refCount).toBe(3);
        expect(await db.images.get(BACK)).toBeUndefined();
    });

    it("keeps what the choice did not write: the section, the place and the person's own adjustments", async () => {
        await waitingCard("a");
        await choose("a");
        await db.cards.update("a", { order: 70, category: "Leader", overrides: { brightness: 9 } });
        await history().undo();
        expect(await db.cards.get("a")).toMatchObject({ name: "Keeper", awaitsChoice: true, order: 70, category: "Leader", overrides: { brightness: 9 } });
    });

    it("passes over a card that is gone", async () => {
        await waitingCard("a");
        await waitingCard("b");
        await choose("a", "b");
        await db.cards.delete("a");
        await history().undo();
        expect(await db.cards.get("a")).toBeUndefined();
        expect(await db.cards.get("b")).toMatchObject({ name: "Keeper", awaitsChoice: true });
    });

    it("is no step when nothing was written", async () => {
        undoableChooseCard([]);
        expect(await chooseCard({ uuid: "nobody" } as CardOption, [], async () => { })).toBeNull();
        expect(history().undoStack).toEqual([]);
    });
});
