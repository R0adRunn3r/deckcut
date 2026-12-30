/**
 * Card data looked up after a card was made: asked of the card's own game, and
 * written only on the card it was asked for, as that card still is.
 */
import "fake-indexeddb/auto";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardOption } from "../../../shared/types";

vi.mock("@/helpers/mpcAutofillApi", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/helpers/mpcAutofillApi")>()),
    searchMpcAutofill: vi.fn(),
}));

import { db } from "@/db";
import { gameModule } from "@/games/registry";
import type { CardData, Catalogue } from "@/games/types";
import { changeCardArtwork } from "@/helpers/dbUtils";
import { searchMpcAutofill } from "@/helpers/mpcAutofillApi";
import { useProjectStore } from "@/store/projectStore";
import { useSettingsStore } from "@/store/settings";
import { setServerStatusForTests } from "@/store/serverStatus";
import { useCardEnrichment } from "./useCardEnrichment";

type Enrich = NonNullable<Catalogue["enrich"]>;
const COMMUNITY = "1AbCdEfGhIjKlMnOpQrStUvWxYz012345";
const picture = (name: string, side = "front") => `https://cards.scryfall.io/large/${side}/a/b/${name}.jpg`;
const stored = async (uuid: string) => (await db.cards.get(uuid))!;
const soon = { timeout: 8000 };

const waiting = (uuid: string, name: string, more: Partial<CardOption> = {}): CardOption => ({
    uuid, name, order: 10, isUserUpload: false, projectId: "p1", game: "mtg", source: "mpc", imageId: COMMUNITY, hasBuiltInBleed: true, needsEnrichment: true, ...more,
});
const twoFaced: CardData = {
    name: "Front // Back", set: "isd", number: "51", lang: "en", type_line: "Creature // Creature", token_parts: [],
    faces: [{ name: "Front", type_line: "Creature — Wizard", picture: picture("f") }, { name: "Back", type_line: "Creature — Insect", picture: picture("f", "back") }],
};

/** Replace what a game's catalogue answers with; undone after each test. */
const undo: (() => void)[] = [];
function answerWith(game: string, enrich: Enrich | undefined) {
    const catalogue = gameModule(game).catalogue as { enrich?: Enrich };
    const before = Object.getOwnPropertyDescriptor(catalogue, "enrich");
    catalogue.enrich = enrich;
    undo.push(() => {
        if (before) Object.defineProperty(catalogue, "enrich", before);
        else delete catalogue.enrich;
    });
}
const settled = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 200)));

describe("card data looked up later", () => {
    beforeEach(async () => {
        for (const table of [db.cards, db.images, db.cardMetadataCache]) await table.clear();
        useProjectStore.setState({ currentProjectId: "p1" });
        useSettingsStore.setState({ activeTcg: "mtg", pictureSourceByGame: {}, hasHydrated: false });
        setServerStatusForTests("available");
        vi.mocked(searchMpcAutofill).mockReset().mockResolvedValue([]);
    });
    afterEach(() => { undo.splice(0).forEach((f) => f()); });

    it("is not written over a picture chosen while it was on its way: neither the name, nor the set and number, nor the type", async () => {
        let answer!: (data: (CardData | null)[]) => void;
        const enrich = vi.fn<Enrich>(() => new Promise((resolve) => { answer = resolve; }));
        answerWith("mtg", enrich);
        await db.cards.bulkAdd([waiting("c", "Old Name"), waiting("d", "Other", { imageId: "z".repeat(33) })]);
        renderHook(() => useCardEnrichment());
        await waitFor(() => expect(enrich).toHaveBeenCalled(), soon);

        await changeCardArtwork(COMMUNITY, picture("new"), await stored("c"), false, "New Card", undefined, { set: "new", number: "7", type_line: "Artifact" }, undefined, undefined, "scryfall");
        const chosen = await stored("c");
        await act(async () => { answer([{ name: "Old Name", set: "old", number: "1", type_line: "Creature" }, { name: "Other", set: "oth", number: "2" }]); });
        await waitFor(async () => expect((await stored("d")).set).toBe("oth"), soon);
        expect(await stored("c")).toEqual(chosen);
    });

    it("is not written on a card that was renamed, or deleted, meanwhile", async () => {
        let answer!: (data: (CardData | null)[]) => void;
        answerWith("mtg", () => new Promise((resolve) => { answer = resolve; }));
        await db.cards.bulkAdd([waiting("a", "First"), waiting("b", "Second", { imageId: "y".repeat(33) })]);
        renderHook(() => useCardEnrichment());
        await waitFor(() => expect(answer).toBeTypeOf("function"), soon);
        await db.cards.update("a", { name: "Mine now" });
        await db.cards.delete("b");
        await act(async () => { answer([{ name: "First", set: "s", number: "1" }, { name: "Second", set: "s", number: "2" }]); });
        await settled();
        // Renamed: still without data, so it is asked for again under its new name
        expect(await stored("a")).toMatchObject({ name: "Mine now", needsEnrichment: true });
        expect(await stored("a")).not.toHaveProperty("set");
        expect(await db.cards.get("b")).toBeUndefined();
    });

    it("a failed answer says nothing about a card that got a picture meanwhile", async () => {
        let fail!: (error: Error) => void;
        answerWith("mtg", () => new Promise((_resolve, reject) => { fail = reject; }));
        await db.cards.add(waiting("c", "Old Name"));
        renderHook(() => useCardEnrichment());
        await waitFor(() => expect(fail).toBeTypeOf("function"), soon);
        await changeCardArtwork(COMMUNITY, picture("new"), await stored("c"), false, "New Card", undefined, { set: "new", number: "7" }, undefined, undefined, "scryfall");
        const chosen = await stored("c");
        await act(async () => { fail(new Error("offline")); });
        await settled();
        expect(await stored("c")).toEqual(chosen);
    });

    it("each answer goes to the card it was asked for, also when another card's was kept from before", async () => {
        const asked: string[][] = [];
        answerWith("mtg", async (cards) => {
            asked.push(cards.map((card) => card.name));
            return cards.map((card) => ({ name: card.name, set: `set-of-${card.name}`, number: "1" }));
        });
        await db.cards.add(waiting("b", "B"));
        const first = renderHook(() => useCardEnrichment());
        await waitFor(async () => expect((await stored("b")).set).toBe("set-of-B"), soon);
        first.unmount();

        await db.cards.clear();
        await db.cards.bulkAdd([waiting("1", "A"), waiting("2", "B"), waiting("3", "C")]);
        renderHook(() => useCardEnrichment());
        await waitFor(async () => expect((await stored("3")).set).toBe("set-of-C"), soon);
        expect((await db.cards.toArray()).map((card) => [card.name, card.set])).toEqual([["A", "set-of-A"], ["B", "set-of-B"], ["C", "set-of-C"]]);
        expect(asked).toEqual([["B"], ["A", "C"]]);
    });

    it("is asked of the card's own game, never of another one's catalogue, and an answer kept for one game is not another's", async () => {
        const first = vi.fn<Enrich>(async (cards) => cards.map((card) => ({ name: card.name, set: "first" })));
        const second = vi.fn<Enrich>(async (cards) => cards.map((card) => ({ name: card.name, set: "second" })));
        answerWith("mtg", first);
        answerWith("pokemon", second);
        await db.cards.bulkAdd([
            waiting("m", "Ghost"),
            waiting("p", "Ghost", { game: "pokemon", source: "upload-library", imageId: "ab".repeat(32), order: 20 }),
        ]);
        renderHook(() => useCardEnrichment());
        await waitFor(async () => expect((await stored("p")).set).toBe("second"), soon);
        await waitFor(async () => expect((await stored("m")).set).toBe("first"), soon);
        expect(first.mock.calls.map(([cards]) => cards)).toEqual([[expect.objectContaining({ name: "Ghost" })]]);
        expect(second.mock.calls.map(([cards]) => cards)).toEqual([[expect.objectContaining({ name: "Ghost" })]]);
    });

    it("a card of a game whose catalogue has no such data waits as it is, whatever the project's game", async () => {
        const first = vi.fn<Enrich>(async (cards) => cards.map(() => null));
        answerWith("mtg", first);
        await db.cards.add(waiting("p", "Ghost", { game: "pokemon", source: "upload-library", imageId: "ab".repeat(32) }));
        const before = await stored("p");
        renderHook(() => useCardEnrichment());
        await act(() => new Promise<void>((resolve) => setTimeout(resolve, 1500)));
        expect(first).not.toHaveBeenCalled();
        expect(await stored("p")).toEqual(before);
    });

    describe("of a two-faced card", () => {
        const withBack = (back: Partial<CardOption>): CardOption[] => [
            waiting("f", "Front", { linkedBackId: "k" }),
            { uuid: "k", name: "Rose", order: 10, isUserUpload: false, projectId: "p1", game: "mtg", linkedFrontId: "f", imageId: "cardback_builtin_mtg", source: "cardback", usesDefaultCardback: true, hasBuiltInBleed: true, ...back },
        ];
        beforeEach(() => answerWith("mtg", async (cards) => cards.map(() => twoFaced)));

        it("puts its second face, from the source in use for its game and with that source's bleed, on a back that is only the default card back", async () => {
            await db.cards.bulkAdd(withBack({}));
            renderHook(() => useCardEnrichment());
            await waitFor(async () => expect(await stored("k")).toMatchObject({ name: "Back", imageId: picture("f", "back"), source: "scryfall", hasBuiltInBleed: false, usesDefaultCardback: false }), soon);
            expect(await stored("f")).toMatchObject({ name: "Front", type_line: "Creature — Wizard", set: "isd", number: "51", imageId: COMMUNITY, source: "mpc" });
        });

        it("from the community source when that is the one in use", async () => {
            useSettingsStore.setState({ pictureSourceByGame: { mtg: "mpc" } });
            vi.mocked(searchMpcAutofill).mockResolvedValue([{ identifier: "b".repeat(33), name: "Back", dpi: 1200, tags: [], sourceName: "S", source: "S", extension: "png", size: 1, smallThumbnailUrl: "", mediumThumbnailUrl: "" }]);
            await db.cards.bulkAdd(withBack({ hasBuiltInBleed: false }));
            renderHook(() => useCardEnrichment());
            await waitFor(async () => expect(await stored("k")).toMatchObject({ name: "Back", imageId: "b".repeat(33), source: "mpc", hasBuiltInBleed: true }), soon);
        });

        it("leaves a card back, or another card's picture, that was chosen for it before", async () => {
            for (const chosen of [
                { name: "Deckcut", imageId: "cardback_builtin_deckcut", source: "cardback" as const, usesDefaultCardback: false },
                { name: "Something Else", imageId: picture("else"), source: "scryfall" as const, set: "els", number: "3", usesDefaultCardback: false },
            ]) {
                await db.cards.clear();
                await db.cards.bulkAdd(withBack(chosen));
                const before = await stored("k");
                const view = renderHook(() => useCardEnrichment());
                await waitFor(async () => expect(await stored("f")).toMatchObject({ set: "isd", needsEnrichment: false }), soon);
                view.unmount();
                expect(await stored("k")).toEqual(before);
            }
        });

        it("says what card its second face is when the back has a picture of it already, and leaves the picture", async () => {
            await db.cards.bulkAdd(withBack({ name: "Back", imageId: "k".repeat(33), source: "mpc", usesDefaultCardback: false }));
            renderHook(() => useCardEnrichment());
            await waitFor(async () => expect(await stored("k")).toMatchObject({ name: "Back", type_line: "Creature — Insect", imageId: "k".repeat(33), source: "mpc", hasBuiltInBleed: true }), soon);
        });

        it("leaves a back that was chosen while the answer was on its way", async () => {
            let answer!: (data: (CardData | null)[]) => void;
            answerWith("mtg", () => new Promise((resolve) => { answer = resolve; }));
            await db.cards.bulkAdd(withBack({}));
            renderHook(() => useCardEnrichment());
            await waitFor(() => expect(answer).toBeTypeOf("function"), soon);
            // The answer waits for its pictures; the back is chosen in between
            const original = db.cards.bulkGet.bind(db.cards);
            const spy = vi.spyOn(db.cards, "bulkGet").mockImplementation((async (keys: string[]) => {
                const read = await original(keys);
                await db.cards.update("k", { imageId: "cardback_builtin_deckcut", name: "Deckcut", usesDefaultCardback: false });
                return read;
            }) as never);
            await act(async () => { answer([twoFaced]); });
            await waitFor(async () => expect((await stored("f")).set).toBe("isd"), soon);
            spy.mockRestore();
            expect(await stored("k")).toMatchObject({ name: "Deckcut", imageId: "cardback_builtin_deckcut", source: "cardback" });
            // And the picture found for it is not kept for nothing
            expect(await db.images.get(picture("f", "back"))).toBeUndefined();
        });

        it("a front with no back gets one, in its project", async () => {
            await db.cards.add(waiting("f", "Front"));
            renderHook(() => useCardEnrichment());
            await waitFor(async () => expect((await stored("f")).linkedBackId).toBeTruthy(), soon);
            expect(await stored((await stored("f")).linkedBackId!)).toMatchObject({ name: "Back", linkedFrontId: "f", projectId: "p1", game: "mtg", imageId: picture("f", "back"), source: "scryfall" });
        });

        it("a card imported by the name of its second face gets the front's picture, and shows its back with the picture it was imported with", async () => {
            await db.images.put({ id: COMMUNITY, refCount: 1, sourceUrl: COMMUNITY, imageUrls: [COMMUNITY], source: "mpc" } as never);
            await db.cards.bulkAdd(withBack({}).map((card) => (card.uuid === "f" ? { ...card, name: "Back" } : card)));
            renderHook(() => useCardEnrichment());
            await waitFor(async () => expect(await stored("f")).toMatchObject({ name: "Front", imageId: picture("f"), source: "scryfall", hasBuiltInBleed: false, isFlipped: true }), soon);
            expect(await stored("k")).toMatchObject({ name: "Back", imageId: COMMUNITY, source: "mpc", hasBuiltInBleed: true, usesDefaultCardback: false });
            await settled();
            expect(await db.images.get(COMMUNITY)).toMatchObject({ refCount: 1 });
        });

        it("and when its back was chosen before, that one stays and the picture it had is let go", async () => {
            await db.images.put({ id: COMMUNITY, refCount: 1, sourceUrl: COMMUNITY, imageUrls: [COMMUNITY], source: "mpc" } as never);
            await db.cards.bulkAdd(withBack({ name: "Deckcut", imageId: "cardback_builtin_deckcut", usesDefaultCardback: false }).map((card) => (card.uuid === "f" ? { ...card, name: "Back" } : card)));
            renderHook(() => useCardEnrichment());
            await waitFor(async () => expect(await stored("f")).toMatchObject({ name: "Front", imageId: picture("f") }), soon);
            expect(await stored("k")).toMatchObject({ name: "Deckcut", imageId: "cardback_builtin_deckcut" });
            await waitFor(async () => expect((await db.images.get(COMMUNITY))?.refCount ?? 0).toBe(0), soon);
        });
    });
});
