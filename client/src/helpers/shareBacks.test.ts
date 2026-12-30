/**
 * A card's back through a share link: written, opened by somebody else, and
 * compared with what it was. Real database, real link format, real import;
 * only the catalogues' answers are made up.
 */
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CardInfo, CardOption, ScryfallCard } from "../../../shared/types";

vi.mock("@/data/scryfall", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/data/scryfall")>()),
    resolveCards: vi.fn(), getCardBySetAndNumber: vi.fn(), fetchCardsMetadata: vi.fn(),
}));
vi.mock("@/games/pokemon/tcgdex", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/games/pokemon/tcgdex")>()),
    cardsNamed: vi.fn(), cardDetail: vi.fn(), allSets: vi.fn().mockResolvedValue([]),
}));

import { db } from "@/db";
import { fetchCardsMetadata, getCardBySetAndNumber, resolveCards, type ResolveCardsOptions } from "@/data/scryfall";
import { cardDetail, cardsNamed } from "@/games/pokemon/tcgdex";
import { convertToImportIntents } from "@/hooks/useShareUrl";
import { useProjectStore } from "@/store/projectStore";
import { useSettingsStore } from "@/store/settings";
import { ImportOrchestrator } from "./ImportOrchestrator";
import { deserializeForImport, getShareWarnings, leftOutOfShare, serializeCards, shareLeavesOut, type ShareCard, type ShareData } from "./shareHelper";

const front = (set: string) => `https://cards.scryfall.io/png/front/a/b/${set}.png`;
const back = (set: string) => `https://cards.scryfall.io/png/back/a/b/${set}.png`;
const TCGDEX = (id: string) => `https://assets.tcgdex.net/en/${id}/high.webp`;
const COMMUNITY = "1AbCdEfGhIjKlMnOpQrStUvWxYz012345";

const twoFaced = (set: string): ScryfallCard => ({
    name: "Front", set, number: "1", lang: "en", layout: "transform", imageUrls: [front(set), back(set)],
    card_faces: [{ name: "Front", imageUrl: front(set) }, { name: "Back", imageUrl: back(set) }],
});

const theFront: CardOption = { uuid: "f", name: "Front", order: 10, isUserUpload: false, projectId: "p1", game: "mtg", source: "scryfall", imageId: front("aaa"), set: "aaa", number: "1", linkedBackId: "k" };
const theBack: CardOption = { uuid: "k", name: "Back", order: 10, isUserUpload: false, projectId: "p1", game: "mtg", source: "scryfall", imageId: back("aaa"), linkedFrontId: "f" };
/** A second face picked on the Back tab, as the art window stores it */
const picked = (more: Partial<CardOption> = {}): Partial<CardOption> => ({ imageId: back("ccc"), set: "ccc", number: "1", lang: "en", ref: "ccc/1/back", ...more });

/** Open a link as somebody else would: into an empty project. */
async function openLink(link: { shareCards: ShareCard[]; dfc: [number, number][] }): Promise<{ cards: CardOption[]; backOf: (name: string) => CardOption | undefined }> {
    await db.cards.clear();
    await db.images.clear();
    const data = JSON.parse(JSON.stringify({ v: 1, c: link.shareCards, dfc: link.dfc })) as ShareData;
    const { cards, dfcLinks } = deserializeForImport(data);
    await ImportOrchestrator.process(convertToImportIntents(cards, dfcLinks));
    // Community pictures are filled in after the import has said it is done
    await vi.waitFor(async () => {
        const stored = await db.cards.toArray();
        expect(stored.filter((card) => !card.linkedFrontId).every((card) => card.imageId || card.lookupError)).toBe(true);
        expect(stored.filter((card) => card.linkedFrontId)).toHaveLength(stored.filter((card) => !card.linkedFrontId).length);
    }, { timeout: 3000 });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const opened = await db.cards.toArray();
    return { cards: opened, backOf: (name) => opened.find((card) => card.linkedFrontId && opened.find((f) => f.uuid === card.linkedFrontId)?.name === name) };
}

describe("a back in a share link", () => {
    beforeEach(async () => {
        for (const table of [db.cards, db.images, db.cardbacks]) await table.clear();
        await db.cardbacks.put({ id: "cardback_builtin_mtg", originalBlob: new Blob(["rose"]), hasBuiltInBleed: false, source: "cardback" });
        await db.projects.put({ id: "p1", name: "Open", createdAt: 1, lastOpenedAt: 1, cardCount: 0, settings: {} });
        useProjectStore.setState({ currentProjectId: "p1" });
        useSettingsStore.setState({ activeTcg: "mtg", defaultCardbackId: "cardback_builtin_mtg" });
        vi.mocked(getCardBySetAndNumber).mockReset().mockImplementation(async (set) => twoFaced(set));
        vi.mocked(fetchCardsMetadata).mockReset().mockResolvedValue(new Map());
        vi.mocked(resolveCards).mockReset().mockImplementation(async (infos: CardInfo[], options: ResolveCardsOptions) => {
            for (const info of infos) {
                await options.onCard(info.name === "One Face" ? { name: "One Face", set: info.set, number: info.number, imageUrls: [front(info.set!)] } : twoFaced(info.set!), info);
            }
        });
        vi.mocked(cardsNamed).mockReset().mockImplementation(async (names) => new Map(names.map((name) => [name, {
            cards: [{ id: "base1-58", localId: "58", name, image: TCGDEX("base/base1/58").replace("/high.webp", ""), category: "Pokemon" }],
        }])) as never);
        vi.mocked(fetch).mockReset().mockResolvedValue(new Response(null, { status: 404 }));
    });

    it("its own second face comes with the front, as it always has: nothing is written for it", async () => {
        const link = serializeCards([theFront, theBack]);
        expect(link).toEqual({ shareCards: [["s", "aaa/1", 10, null, null, "Front", front("aaa")]], dfc: [], skipped: 0 });
        const { backOf } = await openLink(link);
        expect(backOf("Front")).toMatchObject({ name: "Back", imageId: back("aaa"), source: "scryfall" });
    });

    it("another printing's second face picked for it comes out as that second face, not as the front", async () => {
        const link = serializeCards([theFront, { ...theBack, ...picked() }]);
        expect(link.shareCards[1]).toEqual(["s", "ccc/1", 10, null, null, "Back", back("ccc")]);
        const { cards, backOf } = await openLink(link);
        expect(backOf("Front")).toMatchObject({ name: "Back", imageId: back("ccc"), source: "scryfall", game: "mtg", set: "ccc", number: "1", hasBuiltInBleed: false });
        // In step with the link: written again it is the same, so opening the link once more finds no local change
        expect(serializeCards(cards)).toEqual(link);
    });

    it("two copies of a card with different backs arrive with their own", async () => {
        const second = { ...theFront, uuid: "g", order: 20, linkedBackId: "l" };
        const link = serializeCards([theFront, { ...theBack, ...picked() }, second, { ...theBack, uuid: "l", order: 20, linkedFrontId: "g", imageId: "cardback_builtin_deckcut", name: "Deckcut", source: "cardback" }]);
        const { cards } = await openLink(link);
        const fronts = cards.filter((card) => !card.linkedFrontId).sort((a, b) => a.order - b.order);
        expect(fronts.map((f) => cards.find((card) => card.linkedFrontId === f.uuid)?.imageId)).toEqual([back("ccc"), "cardback_builtin_deckcut"]);
    });

    it("behind a community picture too", async () => {
        const link = serializeCards([{ ...theFront, imageId: COMMUNITY, source: "mpc", set: undefined, number: undefined }, { ...theBack, ...picked() }]);
        const { cards, backOf } = await openLink(link);
        expect(backOf("Front")).toMatchObject({ name: "Back", imageId: back("ccc"), source: "scryfall", hasBuiltInBleed: false, set: "ccc" });
        expect(serializeCards(cards)).toEqual(link);
    });

    it("a community picture as a back keeps its source and its bleed", async () => {
        const link = serializeCards([theFront, { ...theBack, imageId: COMMUNITY, source: "mpc", hasBuiltInBleed: true }]);
        expect(link.shareCards[1]).toEqual(["m", COMMUNITY, 10, null, null, "Back"]);
        const { cards, backOf } = await openLink(link);
        expect(backOf("Front")).toMatchObject({ imageId: COMMUNITY, source: "mpc", hasBuiltInBleed: true });
        expect(serializeCards(cards)).toEqual(link);
    });

    it("a second-game card with a picked back: asked of no other game, and it is still that game's", async () => {
        useSettingsStore.setState({ activeTcg: "pokemon" });
        const gengar: CardOption = { uuid: "f", name: "Gengar", order: 10, isUserUpload: false, projectId: "p1", game: "pokemon", source: "tcgdex", imageId: TCGDEX("base/base1/58"), set: "base1", number: "58", ref: "base1-58", linkedBackId: "k" };
        const itsBack: CardOption = { uuid: "k", name: "Haunter", order: 10, isUserUpload: false, projectId: "p1", game: "pokemon", source: "tcgdex", imageId: TCGDEX("base/base3/6"), set: "base3", number: "6", ref: "base3-6", linkedFrontId: "f" };
        const link = serializeCards([gengar, itsBack]);
        expect(link.shareCards[1]).toEqual(["s", "base3/6", 10, null, null, "Haunter", TCGDEX("base/base3/6")]);
        const { cards, backOf } = await openLink(link);
        expect(backOf("Gengar")).toMatchObject({ name: "Haunter", imageId: TCGDEX("base/base3/6"), source: "tcgdex", game: "pokemon", set: "base3", number: "6", hasBuiltInBleed: false });
        expect(resolveCards).not.toHaveBeenCalled();
        expect(getCardBySetAndNumber).not.toHaveBeenCalled();
        expect(serializeCards(cards)).toEqual(link);
    });

    describe("from the card back library", () => {
        const withBack = (more: Partial<CardOption>) => serializeCards([{ ...theFront, name: "One Face" }, { ...theBack, set: undefined, number: undefined, ...more }]);

        it("one that comes with the app keeps its bleed", async () => {
            for (const [id, bleed] of [["cardback_builtin_mtg", false], ["cardback_builtin_deckcut", true]] as const) {
                const link = withBack({ imageId: id, name: "Its name", source: "cardback" });
                expect(link.shareCards[1]).toEqual(["b", id, 10, null, null, "Its name"]);
                const { cards, backOf } = await openLink(link);
                expect(backOf("One Face")).toMatchObject({ imageId: id, name: "Its name", source: "cardback", hasBuiltInBleed: bleed });
                expect(serializeCards(cards)).toEqual(link);
            }
        });

        it("a built-in one whose picture is not stored here is replaced by the Deckcut one, which can be the default", async () => {
            await db.cardbacks.clear();
            const link = withBack({ imageId: "cardback_builtin_mtg", name: "Rose", source: "cardback" });
            const deckcut = { imageId: "cardback_builtin_deckcut", name: "Deckcut", source: "cardback", hasBuiltInBleed: true };
            useSettingsStore.setState({ defaultCardbackId: "cardback_builtin_blank" });
            expect((await openLink(link)).backOf("One Face")).toMatchObject({ ...deckcut, usesDefaultCardback: false });
            useSettingsStore.setState({ defaultCardbackId: "cardback_builtin_deckcut" });
            expect((await openLink(link)).backOf("One Face")).toMatchObject({ ...deckcut, usesDefaultCardback: true });
        });

        it("one of the community's is put in the library of whoever opens the link", async () => {
            const id = `cardback_mpc_${COMMUNITY}`;
            const { backOf } = await openLink(withBack({ imageId: id, name: "Swirl", source: "cardback" }));
            expect(backOf("One Face")).toMatchObject({ imageId: id, name: "Swirl", source: "cardback", hasBuiltInBleed: true });
            expect(await db.cardbacks.get(id)).toMatchObject({ displayName: "Swirl", hasBuiltInBleed: true });
        });

        it("a community card back many cards have is fetched once", async () => {
            const id = `cardback_mpc_${COMMUNITY.replace("1", "3")}`;
            const cards = Array.from({ length: 12 }, (_, i) => [
                { ...theFront, uuid: `f${i}`, name: "One Face", order: 10 * i + 10, linkedBackId: `k${i}` },
                { ...theBack, uuid: `k${i}`, order: 10 * i + 10, linkedFrontId: `f${i}`, imageId: id, name: "Swirl", source: "cardback" },
            ]).flat();
            const opened = await openLink(serializeCards(cards));
            expect(opened.cards.filter((card) => card.imageId === id)).toHaveLength(12);
            expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes("mpc?id=")).length).toBeLessThanOrEqual(1);
        });

        it("one of the person's own library stays with them: whoever opens the link gets their default card back, not a missing picture", async () => {
            const { backOf } = await openLink(withBack({ imageId: "cardback_5b7e", name: "Mine", source: "cardback" }));
            expect(backOf("One Face")).toMatchObject({ imageId: "cardback_builtin_mtg", source: "cardback" });
        });
    });

    it("an upload stays with the person, who is told so, and the card arrives with another back", async () => {
        const upload: CardOption = { ...theBack, imageId: "ab".repeat(32), isUserUpload: true, source: "upload-library", name: "my scan" };
        const cards = [theFront, upload];
        const link = serializeCards(cards);
        expect(link.dfc).toEqual([]);
        expect(link.skipped).toBe(1);
        expect(getShareWarnings(cards)).toEqual(["1 upload library item will be excluded"]);
        expect((await openLink(link)).backOf("Front")).toMatchObject({ name: "Back", imageId: back("aaa") });
    });

    it("cards that wait for a choice and cards without a picture stay too, and the person is told of each", async () => {
        const plain: CardOption = { ...theFront, linkedBackId: undefined };
        const waits = (uuid: string): CardOption => ({ ...plain, uuid, imageId: undefined, set: undefined, number: undefined, lookupError: "4 cards have this name", awaitsChoice: true });
        const cards: CardOption[] = [
            plain, waits("w1"), waits("w2"),
            { ...plain, uuid: "n", imageId: undefined, set: undefined, number: undefined, lookupError: "Card not found" },
            { ...plain, uuid: "u", imageId: "ab".repeat(32), isUserUpload: true, source: "upload-library" },
        ];
        const { shareCards, skipped } = serializeCards(cards);
        expect([shareCards.length, skipped]).toEqual([1, 1]);
        expect(leftOutOfShare(cards)).toEqual({ waiting: 2, withoutPicture: 1 });
        expect(shareLeavesOut({ skipped, ...leftOutOfShare(cards) })).toBe("1 custom upload, 2 cards waiting for a choice and 1 card without a picture excluded");
        expect(shareLeavesOut({ skipped: 2, waiting: 0, withoutPicture: 0 })).toBe("2 custom uploads excluded");
        expect(shareLeavesOut({ skipped: 0, ...leftOutOfShare([plain]) })).toBeNull();
        expect(getShareWarnings(cards)).toEqual(["1 upload library item will be excluded", "2 cards waiting for a choice will be excluded", "1 card without a picture will be excluded"]);
    });

    it("each copy of a card has the category and the changes of its own entry, none included", async () => {
        const copy = (uuid: string, order: number, more: Partial<CardOption>): CardOption => ({ ...theFront, uuid, name: "One Face", order, linkedBackId: undefined, ...more });
        const link = serializeCards([copy("1", 10, { category: "Ramp", overrides: { brightness: 10 } }), copy("2", 20, {}), copy("3", 30, { category: "Draw" })]);
        const { cards } = await openLink(link);
        const fronts = cards.filter((card) => !card.linkedFrontId).sort((a, b) => a.order - b.order);
        expect(fronts.map((card) => [card.category, card.overrides])).toEqual([["Ramp", { brightness: 10 }], [undefined, undefined], ["Draw", undefined]]);
        expect(serializeCards(fronts).shareCards).toEqual(link.shareCards);
    });

    it("the changes made to a back in the editor travel with it", async () => {
        const link = serializeCards([{ ...theFront, overrides: { brightness: 3 } }, { ...theBack, ...picked({ overrides: { brightness: 12 } }) }]);
        const { cards, backOf } = await openLink(link);
        expect(backOf("Front")?.overrides).toEqual({ brightness: 12 });
        expect(cards.find((card) => !card.linkedFrontId)?.overrides).toEqual({ brightness: 3 });
    });

    describe("in a link made before", () => {
        it("a back written by set and number, with no address, is that printing's first picture, as it was read then", async () => {
            const old = { shareCards: [["s", "aaa/1", 10, null, null, "Front", front("aaa")], ["s", "ccc/1", 10, null, null, "Back"]] as ShareCard[], dfc: [[0, 1]] as [number, number][] };
            const { cards, backOf } = await openLink(old);
            expect(backOf("Front")).toMatchObject({ name: "Back", imageId: front("ccc"), source: "scryfall" });
            expect(getCardBySetAndNumber).toHaveBeenCalledWith("ccc", "1", expect.anything());
            const { shareCards, dfc } = serializeCards(cards);
            expect({ shareCards, dfc }).toEqual(old);
        });

        it("a back that says no more than it did is written as it was, whatever game it has been made to say", () => {
            const { ref: _none, ...before } = picked();
            expect(serializeCards([theFront, { ...theBack, ...before, imageId: front("ccc") }]).shareCards[1]).toEqual(["s", "ccc/1", 10, null, null, "Back"]);
        });

        it("a second-game back stored then is written as it was, and is asked for by its own catalogue's id", async () => {
            useSettingsStore.setState({ activeTcg: "pokemon" });
            const gengar: CardOption = { uuid: "f", name: "Gengar", order: 10, isUserUpload: false, projectId: "p1", game: "pokemon", source: "tcgdex", imageId: TCGDEX("base/base1/58"), set: "base1", number: "58", ref: "base1-58", linkedBackId: "k" };
            // (no `ref`: backs did not say theirs)
            const itsBack: CardOption = { uuid: "k", name: "Haunter", order: 10, isUserUpload: false, projectId: "p1", game: "pokemon", source: "tcgdex", imageId: TCGDEX("base/base3/6"), set: "base3", number: "6", linkedFrontId: "f" };
            vi.mocked(cardDetail).mockReset().mockImplementation(async (id) => {
                if (id !== "base3-6") throw new Error(`no such card: ${id}`);
                return { id, localId: "6", name: "Haunter", image: TCGDEX("base/base3/6").replace("/high.webp", ""), category: "Pokemon", rarity: "Rare" } as never;
            });
            const link = serializeCards([gengar, itsBack]);
            expect(link.shareCards[1]).toEqual(["s", "base3/6", 10, null, null, "Haunter"]);
            const { cards, backOf } = await openLink(link);
            expect(backOf("Gengar")).toMatchObject({ name: "Haunter", imageId: TCGDEX("base/base3/6"), source: "tcgdex", game: "pokemon" });
            expect(serializeCards(cards)).toEqual(link);
        });

        it("a back that is not found leaves the default card back", async () => {
            vi.mocked(getCardBySetAndNumber).mockResolvedValue(null);
            const { backOf } = await openLink({ shareCards: [["s", "aaa/1", 10, null, null, "Front", front("aaa")], ["s", "zzz/9", 10, null, null, "Back"]], dfc: [[0, 1]] });
            expect(backOf("Front")).toMatchObject({ imageId: "cardback_builtin_mtg" });
        });
    });
});
