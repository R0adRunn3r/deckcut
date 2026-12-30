/**
 * A project opened again: the pictures it had prepared are gone, and each card
 * has to say well enough where its picture is from to have it made again.
 * Real database, real project switch; only the worker is replaced.
 */
import "fake-indexeddb/auto";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CardOption } from "../../../shared/types";

import { db, type Json } from "@/db";
import type { ImageProcessor } from "@/helpers/imageProcessor";
import { addIdentityForTests } from "@/games/descriptions";
import { inventedIdentity } from "@/games/invented/description.testutil";
import { undoableAddCards } from "@/helpers/undoableActions";
import { createLinkedBackCardsBulk } from "@/helpers/dbUtils";
import { useProjectStore } from "@/store/projectStore";
import { setServerStatusForTests } from "@/store/serverStatus";
import { useSettingsStore } from "@/store/settings";
import { useUndoRedoStore } from "@/store/undoRedo";
import { useImageProcessing } from "./useImageProcessing";

const COMMUNITY = "1AbCdEfGhIjKlMnOpQrStUvWxYz012345";
const SCRYFALL = "https://cards.scryfall.io/png/back/4/c/4cbc6901.png";
const TCGDEX = "https://assets.tcgdex.net/en/base/base1/58/high.webp";

/** What the worker is asked to fetch for a card, after the project has been left and opened again. */
async function addressAfterReopening(card: CardOption): Promise<{ address: string; source: unknown }> {
    await useProjectStore.getState().switchProject("other");
    await useProjectStore.getState().switchProject("p");
    expect(await db.images.count()).toBe(0);
    const process = vi.fn().mockResolvedValue({ error: "not here" });
    const imageProcessor = { process, promoteToHighPriority: vi.fn() } as unknown as ImageProcessor;
    const { result } = renderHook(() => useImageProcessing({ unit: "mm", bleedEdgeWidth: 1, imageProcessor }));
    const stored = (await db.cards.get(card.uuid))!;
    await act(async () => { await result.current.ensureProcessed(stored).catch(() => undefined); });
    expect(process).toHaveBeenCalledTimes(1);
    return { address: process.mock.calls[0][0].url as string, source: (await db.images.get(stored.imageId!))?.source };
}
const backOf = async (front: CardOption) => (await db.cards.get((await db.cards.get(front.uuid))!.linkedBackId!))!;

describe("a project opened again after another one", () => {
    beforeEach(async () => {
        for (const table of [db.cards, db.images, db.projects, db.cardbacks]) await table.clear();
        await db.projects.bulkAdd(["p", "other"].map((id) => ({ id, name: id, createdAt: 1, lastOpenedAt: 1, cardCount: 0, settings: { activeTcg: "mtg" } as Json })));
        useProjectStore.setState({ currentProjectId: null });
        setServerStatusForTests("available");
        await useProjectStore.getState().switchProject("p");
        useSettingsStore.setState({ defaultCardbackId: "cardback_builtin_mtg" });
    });

    /** A card as an import makes it: with the default card back at first, then the back it came with */
    async function importedWithBack(backImageId: string, source?: string): Promise<CardOption> {
        const [front] = await undoableAddCards([{ name: "Front", isUserUpload: false, projectId: "p", source: "mpc", imageId: COMMUNITY.replace("1", "2") }]);
        expect(await backOf(front)).toMatchObject({ source: "cardback", usesDefaultCardback: true });
        await createLinkedBackCardsBulk([{ frontUuid: front.uuid, backImageId, backName: "Back", options: { ...(source ? { source: source as never } : {}) } }]);
        return front;
    }

    for (const [what, imageId, source, given] of [
        ["a community picture, by what the import says", COMMUNITY, "mpc", "mpc"],
        ["a community picture, by its own id", COMMUNITY, "mpc", undefined],
        ["the first game's catalogue picture", SCRYFALL, "scryfall", undefined],
        ["another game's catalogue picture", TCGDEX, "tcgdex", undefined],
    ] as const) {
        it(`${what}, put on the back a card already has, is labelled as what it is and fetched from there again`, async () => {
            const front = await importedWithBack(imageId, given);
            const back = await backOf(front);
            expect(back).toMatchObject({ imageId, source, name: "Back" });
            expect(back.usesDefaultCardback).toBeUndefined();
            const again = await addressAfterReopening(back);
            expect(again.source).toBe(source);
            if (source === "mpc") expect(again.address).toContain(`/api/cards/images/mpc?id=${COMMUNITY}`);
            else expect(again.address).toBe(imageId);
        });
    }

    it("the worker is told the picture's own address and what this site has to load it with", async () => {
        const remove = addIdentityForTests(inventedIdentity);
        const RELAYED = "https://pictures.lantern-tide.example/cards/HB1-010.webp";
        const OTHER = "https://example.org/art/card.png";
        const wrapped = `http://localhost:51234/api/cards/images/proxy?url=${encodeURIComponent(OTHER)}`;
        const asked = async (sourceUrl: string) => {
            await db.images.clear();
            await db.images.add({ id: "picture", sourceUrl, refCount: 1 });
            const process = vi.fn().mockResolvedValue({ error: "not here" });
            const { result } = renderHook(() => useImageProcessing({ unit: "mm", bleedEdgeWidth: 1, imageProcessor: { process } as unknown as ImageProcessor }));
            await act(async () => { await result.current.ensureProcessed({ uuid: "u", name: "Card", order: 0, isUserUpload: false, imageId: "picture" }).catch(() => undefined); });
            return process.mock.calls[0]?.[0] as { url: string; relayUrl: string | null; serverAvailable: boolean } | undefined;
        };
        // A web address as it is stored, whatever way it is loaded; a file id as the address it loads from
        for (const [stored, given] of [[RELAYED, RELAYED], [OTHER, OTHER], [wrapped, wrapped], ["abc123&size=large", "/api/cards/images/mpc?id=abc123&size=large"]]) {
            expect(await asked(stored), stored).toMatchObject({ url: given, relayUrl: "/api/relay?url=", serverAvailable: true });
        }
        // Without a server there is no relay either: what needs one is not even tried
        setServerStatusForTests("unavailable");
        expect(await asked(OTHER)).toMatchObject({ url: OTHER, relayUrl: null, serverAvailable: false });
        expect(await asked(RELAYED)).toBeUndefined();
        expect(await asked("abc123&size=large")).toBeUndefined();
        remove();
    });

    it("a back saved with the wrong label is fetched as what its picture is", async () => {
        const front = await importedWithBack(COMMUNITY, "mpc");
        const back = await backOf(front);
        await db.cards.update(back.uuid, { source: "scryfall" });
        const again = await addressAfterReopening(back);
        expect(again.address).toContain(`/api/cards/images/mpc?id=${COMMUNITY}`);
        expect(again.source).toBe("mpc");
    });

    it("cards added again by redo have their pictures labelled as the source they are from", async () => {
        await db.images.bulkAdd([{ id: TCGDEX, sourceUrl: TCGDEX, imageUrls: [TCGDEX], refCount: 1, source: "tcgdex" }, { id: COMMUNITY, sourceUrl: `/api/cards/images/mpc?id=${COMMUNITY}`, refCount: 1, source: "mpc" }]);
        await undoableAddCards([
            { name: "Gengar", isUserUpload: false, projectId: "p", source: "tcgdex", game: "pokemon", imageId: TCGDEX },
            { name: "Sol Ring", isUserUpload: false, projectId: "p", source: "mpc", game: "mtg", imageId: COMMUNITY },
        ]);
        await useUndoRedoStore.getState().undo();
        expect(await db.images.count()).toBe(0);
        await useUndoRedoStore.getState().redo();
        expect((await db.images.get(TCGDEX))?.source).toBe("tcgdex");
        expect((await db.images.get(COMMUNITY))?.source).toBe("mpc");
    });
});
