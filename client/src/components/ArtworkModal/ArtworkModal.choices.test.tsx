/**
 * What a choice made in the art window is written on, with the real window and
 * the real database: never on a card or a face it was not made for, never over
 * a later choice, and always said when it could not be made.
 */
import "fake-indexeddb/auto";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardOption, PrintInfo, ScryfallCard } from "../../../../shared/types";

vi.mock("@/data/scryfall", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/data/scryfall")>()),
    getPrints: vi.fn(), getCardBySetAndNumber: vi.fn(), searchCards: vi.fn(), fetchCardWithPrints: vi.fn(), fetchScryfallSets: vi.fn(),
}));
vi.mock("@/helpers/mpcAutofillApi", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/helpers/mpcAutofillApi")>()),
    searchMpcIdentifiers: vi.fn(), fetchMpcCardDetails: vi.fn(), fetchPrebuiltCardbacks: vi.fn().mockResolvedValue({}),
}));
vi.mock("../common/CardImageSvg", () => ({
    CardImageSvg: ({ url }: { url: string }) => <img data-testid="tile-picture" src={url} alt="" />,
}));
vi.mock("@/helpers/tokenImportHelper", () => ({ handleAutoImportTokens: vi.fn() }));

import { db, type Image } from "@/db";
import { ScryfallError, fetchCardWithPrints, fetchScryfallSets, getCardBySetAndNumber, getPrints, searchCards } from "@/data/scryfall";
import { fetchMpcCardDetails, searchMpcIdentifiers, type MpcAutofillCard } from "@/helpers/mpcAutofillApi";
import { KNOWN_BUILTIN_CARDBACKS } from "@/helpers/cardbackLibrary";
import { undoableChangeCardback } from "@/helpers/undoableActions";
import { resetCataloguePrintingsForTests } from "@/hooks/useCataloguePrintings";
import { resetCatalogueSearchForTests } from "@/hooks/useCatalogueSearch";
import { useArtworkModalStore } from "@/store/artworkModal";
import { useSelectionStore } from "@/store/selection";
import { useSettingsStore } from "@/store/settings";
import { useToastStore } from "@/store/toast";
import { useUndoRedoStore } from "@/store/undoRedo";
import { useUserPreferencesStore } from "@/store/userPreferences";
import { resetChoiceOrderForTests } from "./choiceOrder";
import { ArtworkModal } from "./ArtworkModal";

const front = (set: string) => `https://cards.scryfall.io/png/front/a/b/${set}.png`;
const back = (set: string) => `https://cards.scryfall.io/png/back/a/b/${set}.png`;
const COMMUNITY_ID = (letter: string) => letter.repeat(33);

const print = (set: string, name: string): PrintInfo => ({ imageUrl: front(set), set, number: "1", lang: "en", faceName: name });
const full = (set: string, name: string): ScryfallCard => ({ name, set, number: "1", lang: "en", imageUrls: [front(set)], rarity: "common", type_line: "Artifact" });
const twoFacedPrints = (set: string, f = "Front", b = "Back"): PrintInfo[] => [print(set, f), { ...print(set, b), imageUrl: back(set) }];
const twoFaced = (set: string, f = "Front", b = "Back"): ScryfallCard => ({
    ...full(set, `${f} // ${b}`), imageUrls: [front(set), back(set)],
    card_faces: [{ name: f, imageUrl: front(set) }, { name: b, imageUrl: back(set) }],
});

const card = (uuid: string, name: string, set?: string, more: Partial<CardOption> = {}): CardOption => ({
    uuid, name, order: 10, isUserUpload: false, projectId: "p1", game: "mtg",
    ...(set ? { source: "scryfall", imageId: front(set), set, number: "1" } : { lookupError: "Card not found." }),
    ...more,
} as CardOption);
const record = (address: string): Image => ({ id: address, sourceUrl: address, imageUrls: [address], refCount: 1, source: "scryfall" } as Image);

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}
const pause = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const stored = async (uuid: string) => (await db.cards.get(uuid))!;
const soon = { timeout: 4000 };

/** The tiles of the tab that is shown */
const tiles = () => screen.queryAllByTestId("artwork-card").filter((tile) => !tile.closest(".hidden"));
const pictures = () => tiles().map((tile) => tile.querySelector("img")?.getAttribute("src"));
const ringed = () => tiles().filter((tile) => tile.querySelector(".ring-green-500")).map((tile) => tile.querySelector("img")?.getAttribute("src"));
const tileOf = (address: string): HTMLElement => {
    const tile = tiles().find((t) => t.querySelector("img")?.getAttribute("src") === address);
    if (!tile) throw new Error(`no tile for ${address} among ${pictures().join(", ")}`);
    return tile;
};
const click = (element: Element) => act(async () => { fireEvent.click(element); });
const next = () => act(async () => { await useArtworkModalStore.getState().goToNextCard(); });
const previous = () => act(async () => { await useArtworkModalStore.getState().goToPrevCard(); });
const heading = () => screen.getAllByRole("heading")[0].textContent;
/** The tab of a face, by the name on it */
const faceTab = (name: string) => screen.getByRole("button", { name: `${name} Tab` });
const errors = () => useToastStore.getState().toasts.filter((toast) => toast.type === "error").map((toast) => toast.message);

async function open(cards: CardOption[], shown = 0, more: Partial<Parameters<ReturnType<typeof useArtworkModalStore.getState>["openModal"]>[0]> = {}) {
    await db.cards.bulkPut(cards);
    const fronts = cards.filter((c) => !c.linkedFrontId);
    for (const c of cards) {
        if (c.imageId?.startsWith("http") && !(await db.images.get(c.imageId))) await db.images.add(record(c.imageId));
    }
    useArtworkModalStore.getState().openModal({ card: fronts[shown], index: shown, allCards: fronts, ...more });
    render(<ArtworkModal />);
}

describe("a choice made in the art window", () => {
    beforeEach(async () => {
        for (const mock of [getPrints, getCardBySetAndNumber, searchCards, fetchCardWithPrints, fetchScryfallSets]) vi.mocked(mock as typeof getPrints).mockReset();
        vi.mocked(fetchScryfallSets).mockResolvedValue([]);
        vi.mocked(searchMpcIdentifiers).mockReset().mockResolvedValue([]);
        vi.mocked(fetchMpcCardDetails).mockReset().mockResolvedValue({});
        resetCataloguePrintingsForTests();
        resetCatalogueSearchForTests();
        resetChoiceOrderForTests();
        for (const table of [db.cards, db.images, db.user_images]) await table.clear();
        vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:picture");
        vi.spyOn(URL, "revokeObjectURL").mockReturnValue(undefined);
        // The built-in card backs, as a browser that has them all stores them
        const picture = new Blob(["x"], { type: "image/png" });
        await db.cardbacks.bulkPut(KNOWN_BUILTIN_CARDBACKS.map((cardback) => ({
            id: cardback.id, sourceUrl: cardback.imageUrl, hasBuiltInBleed: cardback.hasBuiltInBleed, source: "cardback",
            originalBlob: picture, displayBlob: picture, displayBlobDarkened: picture, displayBleedWidth: 0, displayVersion: 100, exportDpi: 1200,
        })));
        useSettingsStore.setState({ activeTcg: "mtg", defaultCardbackId: "cardback_builtin_mtg" });
        useSelectionStore.setState({ selectedCards: new Set(), flippedCards: new Set() });
        useToastStore.setState({ toasts: [] });
        useUserPreferencesStore.setState({ preferences: { id: "default", settings: {}, favoriteCardbacks: [], favoriteMpcSources: [], favoriteMpcTags: [], favoriteMpcDpi: 0, tcgPreferences: {} } as never });
    });
    afterEach(() => {
        act(() => useArtworkModalStore.getState().closeModal());
        vi.mocked(URL.createObjectURL).mockRestore();
        vi.mocked(URL.revokeObjectURL).mockRestore();
    });

    describe("after the window has moved to another card", () => {
        it("is applied to the card it was made for, and the window stays on the other one", async () => {
            const slow = deferred<ScryfallCard | null>();
            vi.mocked(getPrints).mockImplementation(async (name) => (name === "Card A" ? [print("aaa", "Card A"), print("aa2", "Card A")] : [print("bbb", "Card B")]));
            vi.mocked(getCardBySetAndNumber).mockImplementation((set) => (set === "aa2" ? slow.promise : Promise.resolve(full(set, "Card B"))));
            await open([card("a", "Card A", "aaa"), card("b", "Card B", "bbb"), card("c", "Card C", "ccc")]);
            await waitFor(() => expect(pictures()).toHaveLength(2), soon);

            await click(tileOf(front("aa2")));
            await next();
            await waitFor(() => expect(pictures()).toEqual([front("bbb")]), soon);
            await act(async () => { slow.resolve(full("aa2", "Card A")); });
            await waitFor(async () => expect((await stored("a")).set).toBe("aa2"), soon);
            await pause(100);

            const window = useArtworkModalStore.getState();
            expect(window.card?.uuid).toBe("b");
            expect(window.index).toBe(1);
            expect(window.allCards.map((c) => c.uuid)).toEqual(["a", "b", "c"]);
            // Going back shows the card with the picture it has now
            expect(window.allCards[0].imageId).toBe(front("aa2"));
            expect(heading()).toContain("Card B");
            expect(await stored("b")).toMatchObject({ name: "Card B", set: "bbb" });
        });
    });

    describe("with the keyboard on a tile", () => {
        const at = () => document.activeElement?.getAttribute("aria-label");
        const press = (key: string, more = {}) => act(async () => { fireEvent.keyDown(document.activeElement!, { key, ...more }); });

        it("the window holds it while the next card's pictures are on their way, then the picture that card has", async () => {
            const slow = deferred<PrintInfo[]>();
            vi.mocked(getPrints).mockImplementation((name) => (name === "Card A" ? Promise.resolve([print("aaa", "Card A"), print("aa2", "Card A")]) : slow.promise));
            await open([card("a", "Card A", "aaa"), card("b", "Card B", "bb2", { order: 20 })]);
            await waitFor(() => expect(pictures()).toHaveLength(2), soon);
            act(() => tileOf(front("aa2")).focus());
            await press("ArrowRight", { ctrlKey: true });
            await waitFor(() => expect(heading()).toContain("Card B"), soon);
            await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("dialog")), soon);
            await act(async () => { slow.resolve([print("bbb", "Card B"), print("bb2", "Card B"), print("bb3", "Card B")]); });
            await waitFor(() => expect(document.activeElement).toBe(tileOf(front("bb2"))), soon);
        });

        it("something else the person went to in the meantime keeps it", async () => {
            const slow = deferred<PrintInfo[]>();
            vi.mocked(getPrints).mockImplementation((name) => (name === "Card A" ? Promise.resolve([print("aaa", "Card A"), print("aa2", "Card A")]) : slow.promise));
            await open([card("a", "Card A", "aaa"), card("b", "Card B", "bbb", { order: 20 })]);
            await waitFor(() => expect(pictures()).toHaveLength(2), soon);
            act(() => tileOf(front("aa2")).focus());
            await press("ArrowRight", { ctrlKey: true });
            await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("dialog")), soon);
            act(() => faceTab("Card B").focus());
            await act(async () => { slow.resolve([print("bbb", "Card B"), print("bb2", "Card B")]); });
            await waitFor(() => expect(pictures()).toHaveLength(2), soon);
            await pause(100);
            expect(at()).toBe("Card B Tab");
        });
    });

    describe("with several cards selected", () => {
        const twoCards = () => [card("a", "Card A", "aaa"), card("b", "Card B", "bbb")];
        beforeEach(() => {
            vi.mocked(getPrints).mockImplementation(async (name) => (name === "Card A" ? [print("aaa", "Card A"), print("aa2", "Card A")] : [print("bbb", "Card B"), print("bb2", "Card B")]));
        });

        it("does not replace a later one made from another of them", async () => {
            const slow = deferred<ScryfallCard | null>();
            vi.mocked(getCardBySetAndNumber).mockImplementation((set) => (set === "aa2" ? slow.promise : Promise.resolve(full(set, "Card B"))));
            useSelectionStore.setState({ selectedCards: new Set(["a", "b"]) });
            await open(twoCards());
            await waitFor(() => expect(pictures()).toHaveLength(2), soon);

            await click(tileOf(front("aa2")));
            await next();
            await waitFor(() => expect(pictures()).toEqual([front("bbb"), front("bb2")]), soon);
            await click(tileOf(front("bb2")));
            await waitFor(async () => expect((await stored("b")).set).toBe("bb2"), soon);
            await act(async () => { slow.resolve(full("aa2", "Card A")); });
            await pause(300);

            // The later choice was for both cards: both have it
            expect(await stored("a")).toMatchObject({ name: "Card B", set: "bb2" });
            expect(await stored("b")).toMatchObject({ name: "Card B", set: "bb2" });
        });

        it("is for the cards that were selected when it was made", async () => {
            const slow = deferred<ScryfallCard | null>();
            vi.mocked(getCardBySetAndNumber).mockReturnValue(slow.promise);
            await open(twoCards());
            await waitFor(() => expect(pictures()).toHaveLength(2), soon);
            await click(tileOf(front("aa2")));
            // Selected while the answer is on its way
            act(() => useSelectionStore.setState({ selectedCards: new Set(["a", "b"]) }));
            await act(async () => { slow.resolve(full("aa2", "Card A")); });
            await waitFor(async () => expect((await stored("a")).set).toBe("aa2"), soon);
            await pause(100);
            expect(await stored("b")).toMatchObject({ name: "Card B", set: "bbb" });
        });

        it("a two-faced printing gives each of them its back, except one whose back was put there on purpose", async () => {
            vi.mocked(getPrints).mockResolvedValue([...twoFacedPrints("aaa"), ...twoFacedPrints("bbb")]);
            vi.mocked(getCardBySetAndNumber).mockImplementation(async (set) => twoFaced(set));
            useSelectionStore.setState({ selectedCards: new Set(["a", "b", "c"]) });
            const backOf = (uuid: string, frontId: string, more: Partial<CardOption>) => card(uuid, "Rose", undefined, { lookupError: undefined, linkedFrontId: frontId, imageId: "cardback_builtin_mtg", source: "cardback", ...more });
            await open([
                card("a", "Front", "aaa", { linkedBackId: "ka" }), backOf("ka", "a", { name: "Back", imageId: back("aaa"), source: "scryfall" }),
                card("b", "Card B", "ccc", { linkedBackId: "kb" }), backOf("kb", "b", { usesDefaultCardback: true }),
                card("c", "Card C", "ddd", { linkedBackId: "kc" }), backOf("kc", "c", { usesDefaultCardback: false }),
            ]);
            await waitFor(() => expect(pictures()).toHaveLength(2), soon);
            await click(tileOf(front("bbb")));
            await waitFor(async () => expect((await stored("c")).set).toBe("bbb"), soon);
            expect(await stored("ka")).toMatchObject({ name: "Back", imageId: back("bbb") });
            expect(await stored("kb")).toMatchObject({ name: "Back", imageId: back("bbb"), usesDefaultCardback: false, source: "scryfall" });
            expect(await stored("kc")).toMatchObject({ name: "Rose", imageId: "cardback_builtin_mtg" });
        });
    });

    describe("for every card of a name", () => {
        it("does not replace a later one made for one of them, and stays in the card's own project", async () => {
            const slow = deferred<ScryfallCard | null>();
            vi.mocked(getPrints).mockResolvedValue([print("aaa", "Card A"), print("aa2", "Card A"), print("aa3", "Card A")]);
            vi.mocked(getCardBySetAndNumber).mockImplementation((set) => (set === "aa2" ? slow.promise : Promise.resolve(full(set, "Card A"))));
            await open([card("a", "Card A", "aaa"), card("b", "Card A", "aaa", { order: 20 }), card("c", "Card A", "aaa", { order: 30 })]);
            await db.cards.add(card("elsewhere", "Card A", "aaa", { projectId: "p2" }));
            await waitFor(() => expect(pictures()).toHaveLength(3), soon);
            await click(screen.getByTestId("apply-to-all-checkbox"));
            await click(tileOf(front("aa2")));
            await pause(50);

            // The second card gets a picture of its own meanwhile
            await next();
            await waitFor(() => expect(useArtworkModalStore.getState().card?.uuid).toBe("b"));
            await waitFor(() => expect(pictures()).toHaveLength(3), soon);
            await click(tileOf(front("aa3")));
            await waitFor(async () => expect((await stored("b")).set).toBe("aa3"), soon);

            await act(async () => { slow.resolve(full("aa2", "Card A")); });
            await waitFor(async () => expect((await stored("c")).set).toBe("aa2"), soon);
            expect((await stored("a")).set).toBe("aa2");
            expect((await stored("b")).set).toBe("aa3");
            expect((await stored("elsewhere")).set).toBe("aaa");
        });
    });

    describe("for a front that brings its own back", () => {
        const pair = () => [card("f", "Front", "aaa", { linkedBackId: "k" }), card("k", "Back", undefined, { lookupError: undefined, source: "scryfall", imageId: back("aaa"), linkedFrontId: "f" })];
        beforeEach(() => {
            vi.mocked(getPrints).mockResolvedValue([...twoFacedPrints("aaa"), ...twoFacedPrints("bbb"), ...twoFacedPrints("ccc")]);
        });

        it("leaves a back chosen since on the Back tab", async () => {
            const slow = deferred<ScryfallCard | null>();
            vi.mocked(getCardBySetAndNumber).mockImplementation((set) => (set === "bbb" ? slow.promise : Promise.resolve(twoFaced(set))));
            await open(pair());
            await waitFor(() => expect(pictures()).toHaveLength(3), soon);
            await click(tileOf(front("bbb")));
            await click(faceTab("Back"));
            await waitFor(() => expect(pictures()).toContain(back("ccc")), soon);
            await click(tileOf(back("ccc")));
            await waitFor(async () => expect((await stored("k")).imageId).toBe(back("ccc")), soon);

            await act(async () => { slow.resolve(twoFaced("bbb")); });
            await waitFor(async () => expect((await stored("f")).set).toBe("bbb"), soon);
            await pause(200);
            expect(await stored("k")).toMatchObject({ imageId: back("ccc"), name: "Back", set: "ccc", number: "1" });
            // And the window is still on the face the person went to
            expect(pictures()).toContain(back("ccc"));
        });

        it("leaves a card back chosen since in the library", async () => {
            const slow = deferred<ScryfallCard | null>();
            vi.mocked(getCardBySetAndNumber).mockReturnValue(slow.promise);
            await open(pair());
            await waitFor(() => expect(pictures()).toHaveLength(3), soon);
            await click(tileOf(front("bbb")));
            await click(faceTab("Back"));
            await click(screen.getByRole("button", { name: /Use Cardback/ }));
            await click(await screen.findByTestId("cardback-tile-cardback_builtin_deckcut", {}, soon));
            await waitFor(async () => expect((await stored("k")).imageId).toBe("cardback_builtin_deckcut"), soon);

            await act(async () => { slow.resolve(twoFaced("bbb")); });
            await waitFor(async () => expect((await stored("f")).set).toBe("bbb"), soon);
            await pause(200);
            expect(await stored("k")).toMatchObject({ imageId: "cardback_builtin_deckcut", source: "cardback" });
        });

        it("a slow back chosen before does not replace the back of a front chosen after it", async () => {
            const slow = deferred<ScryfallCard | null>();
            vi.mocked(getCardBySetAndNumber).mockImplementation((set) => (set === "ccc" ? slow.promise : Promise.resolve(twoFaced(set))));
            await open(pair());
            await waitFor(() => expect(pictures()).toHaveLength(3), soon);
            await click(faceTab("Back"));
            await waitFor(() => expect(pictures()).toContain(back("ccc")), soon);
            await click(tileOf(back("ccc")));
            await click(faceTab("Front"));
            await waitFor(() => expect(pictures()).toContain(front("bbb")), soon);
            await click(tileOf(front("bbb")));
            await waitFor(async () => expect((await stored("k")).imageId).toBe(back("bbb")), soon);
            await act(async () => { slow.resolve(twoFaced("ccc")); });
            await pause(300);
            expect((await stored("k")).imageId).toBe(back("bbb"));
            // A back that comes with its front says nothing about a printing of its own
            expect(await stored("k")).not.toHaveProperty("set");
            expect(await stored("k")).not.toHaveProperty("ref");
        });

        it("a two-faced card replaced by a card with one face goes back to the default card back", async () => {
            vi.mocked(searchCards).mockResolvedValue([full("ooo", "One Face")]);
            vi.mocked(getCardBySetAndNumber).mockImplementation(async (set) => (set === "ooo" ? full("ooo", "One Face") : twoFaced(set)));
            await open(pair());
            await waitFor(() => expect(pictures()).toHaveLength(3), soon);
            await click(screen.getAllByRole("button", { name: /Search for a different card/ })[0]);
            await act(async () => { fireEvent.change(screen.getByPlaceholderText("Search card name..."), { target: { value: "one face" } }); });
            await waitFor(() => expect(pictures()).toContain(front("ooo")), soon);
            await click(tileOf(front("ooo")));
            await waitFor(async () => expect((await stored("f")).name).toBe("One Face"), soon);
            await waitFor(async () => expect(await stored("k")).toMatchObject({ imageId: "cardback_builtin_mtg", source: "cardback", name: "Rose", usesDefaultCardback: true }), soon);
        });

        it("a back put there on purpose stays when the front is replaced by a card with one face", async () => {
            vi.mocked(searchCards).mockResolvedValue([full("ooo", "One Face")]);
            vi.mocked(getCardBySetAndNumber).mockImplementation(async () => full("ooo", "One Face"));
            const [f, k] = pair();
            await open([f, { ...k, name: "My scan", imageId: "ab".repeat(32), source: "upload-library", isUserUpload: true }]);
            await waitFor(() => expect(pictures()).toHaveLength(3), soon);
            await click(screen.getAllByRole("button", { name: /Search for a different card/ })[0]);
            await act(async () => { fireEvent.change(screen.getByPlaceholderText("Search card name..."), { target: { value: "one face" } }); });
            await waitFor(() => expect(pictures()).toContain(front("ooo")), soon);
            await click(tileOf(front("ooo")));
            await waitFor(async () => expect((await stored("f")).name).toBe("One Face"), soon);
            await pause(100);
            expect(await stored("k")).toMatchObject({ name: "My scan", imageId: "ab".repeat(32), isUserUpload: true });
        });
    });

    describe("against the window's own guess for a card whose lookup failed", () => {
        it("stands while it is on its way: Next, then Previous, asks for no guess over it", async () => {
            const slow = deferred<ScryfallCard | null>();
            vi.mocked(getPrints).mockResolvedValue([]);
            vi.mocked(fetchCardWithPrints).mockResolvedValueOnce(null).mockResolvedValue({ ...full("zzz", "Guessed"), prints: [print("zzz", "Guessed")] });
            vi.mocked(searchCards).mockResolvedValue([full("www", "Wanted Card")]);
            vi.mocked(getCardBySetAndNumber).mockImplementation((set) => (set === "www" ? slow.promise : Promise.resolve(full(set, "Guessed"))));
            await open([card("a", "Qick Card"), card("b", "Card B", "bbb")], 0, { initialOpenAdvancedSearch: true });
            await waitFor(() => expect(fetchCardWithPrints).toHaveBeenCalledTimes(1), soon);
            await act(async () => { fireEvent.change(await screen.findByPlaceholderText("Search card name..."), { target: { value: "wanted card" } }); });
            await waitFor(() => expect(pictures()).toContain(front("www")), soon);
            await click(tileOf(front("www")));
            await waitFor(() => expect(getCardBySetAndNumber).toHaveBeenCalled());
            await next();
            await pause(50);
            await previous();
            await pause(300);
            // Nothing is guessed for a card the person has chosen something for
            expect(fetchCardWithPrints).toHaveBeenCalledTimes(1);
            expect((await stored("a")).name).toBe("Qick Card");

            await act(async () => { slow.resolve(full("www", "Wanted Card")); });
            await waitFor(async () => expect(await stored("a")).toMatchObject({ name: "Wanted Card", set: "www" }), soon);
        });

        it("a guess is made again after a choice that could not be applied", async () => {
            vi.mocked(getPrints).mockResolvedValue([]);
            vi.mocked(fetchCardWithPrints).mockResolvedValueOnce(null).mockResolvedValue({ ...full("zzz", "Guessed"), prints: [print("zzz", "Guessed")] });
            vi.mocked(searchCards).mockResolvedValue([full("www", "Wanted Card")]);
            vi.mocked(getCardBySetAndNumber).mockImplementation(async (set) => {
                if (set === "www") throw new ScryfallError("network", "offline");
                return full(set, "Guessed");
            });
            await open([card("a", "Qick Card"), card("b", "Card B", "bbb")], 0, { initialOpenAdvancedSearch: true });
            await waitFor(() => expect(fetchCardWithPrints).toHaveBeenCalledTimes(1), soon);
            await act(async () => { fireEvent.change(await screen.findByPlaceholderText("Search card name..."), { target: { value: "wanted card" } }); });
            await waitFor(() => expect(pictures()).toContain(front("www")), soon);
            await click(tileOf(front("www")));
            await waitFor(() => expect(errors()).toHaveLength(1), soon);
            await next();
            await previous();
            await waitFor(async () => expect((await stored("a")).name).toBe("Guessed"), soon);
        });
    });

    describe("that cannot be applied", () => {
        it("says why, and the window shows the picture the card really has", async () => {
            vi.mocked(getPrints).mockResolvedValue([print("aaa", "Card A"), print("aa2", "Card A")]);
            const slow = deferred<ScryfallCard | null>();
            vi.mocked(getCardBySetAndNumber).mockReturnValue(slow.promise);
            await open([card("a", "Card A", "aaa")]);
            await waitFor(() => expect(pictures()).toHaveLength(2), soon);
            await click(tileOf(front("aa2")));
            // Shown as chosen while it is asked for
            expect(ringed()).toEqual([front("aa2")]);
            await act(async () => { slow.reject(new ScryfallError("network", "offline")); });
            await waitFor(() => expect(ringed()).toEqual([front("aaa")]), soon);
            expect((await stored("a")).set).toBe("aaa");
            expect(errors()).toEqual(["The picture was not changed. Could not reach Scryfall. Check your connection."]);
        });

        it("does not bring back an earlier one it had replaced", async () => {
            vi.mocked(getPrints).mockResolvedValue([print("aaa", "Card A"), print("aa2", "Card A"), print("aa3", "Card A")]);
            const slow = deferred<ScryfallCard | null>();
            vi.mocked(getCardBySetAndNumber).mockImplementation(async (set) => {
                if (set === "aa2") return slow.promise;
                throw new ScryfallError("network", "offline");
            });
            await open([card("a", "Card A", "aaa")]);
            await waitFor(() => expect(pictures()).toHaveLength(3), soon);
            await click(tileOf(front("aa2")));
            await click(tileOf(front("aa3")));
            await waitFor(() => expect(errors()).toHaveLength(1), soon);
            await act(async () => { slow.resolve(full("aa2", "Card A")); });
            await pause(200);
            // "The picture was not changed" stays true
            expect((await stored("a")).set).toBe("aaa");
            expect(ringed()).toEqual([front("aaa")]);
        });

        it("says nothing when a later choice has already taken its place", async () => {
            vi.mocked(getPrints).mockResolvedValue([print("aaa", "Card A"), print("aa2", "Card A"), print("aa3", "Card A")]);
            const slow = deferred<ScryfallCard | null>();
            vi.mocked(getCardBySetAndNumber).mockImplementation((set) => (set === "aa2" ? slow.promise : Promise.resolve(full(set, "Card A"))));
            await open([card("a", "Card A", "aaa")]);
            await waitFor(() => expect(pictures()).toHaveLength(3), soon);
            await click(tileOf(front("aa2")));
            await click(tileOf(front("aa3")));
            await waitFor(async () => expect((await stored("a")).set).toBe("aa3"), soon);
            await act(async () => { slow.reject(new ScryfallError("network", "offline")); });
            await pause(100);
            expect(errors()).toEqual([]);
            expect(ringed()).toEqual([front("aa3")]);
        });
    });

    describe("of a printing in another language", () => {
        it("is stored with that language, and its other face is in it too", async () => {
            const ja = { ...twoFaced("sta", "Omote", "Ura"), lang: "ja" };
            vi.mocked(searchCards).mockResolvedValue([ja]);
            vi.mocked(getPrints).mockResolvedValue([]);
            vi.mocked(getCardBySetAndNumber).mockImplementation(async (_set, _number, options) => (options?.lang === "ja" ? ja : { ...twoFaced("sta-en", "Obverse", "Reverse"), set: "sta" }));
            await open([card("a", "Card A", "aaa")]);
            await click(screen.getAllByRole("button", { name: /Search for a different card/ })[0]);
            await act(async () => { fireEvent.change(screen.getByPlaceholderText("Search card name..."), { target: { value: "omote lang:ja" } }); });
            await waitFor(() => expect(pictures()).toContain(front("sta")), soon);
            await click(tileOf(front("sta")));
            await waitFor(async () => expect(await stored("a")).toMatchObject({ set: "sta", number: "1", lang: "ja", imageId: front("sta") }), soon);
            const linked = await stored((await stored("a")).linkedBackId!);
            expect(linked).toMatchObject({ name: "Ura", imageId: back("sta") });
        });
    });

    describe("on the Back tab", () => {
        for (const [what, its] of [
            ["a card back", { name: "Blank (No Back)", imageId: "cardback_builtin_blank", source: "cardback" }],
            ["an upload", { name: "my scan 01", imageId: "ab".repeat(32), source: "upload-library", isUserUpload: true }],
            ["its own second face", { name: "Back", imageId: back("aaa"), source: "scryfall" }],
        ] as const) {
            it(`of a two-faced card whose back is ${what}: its second faces are listed, and one picked is its back`, async () => {
                vi.mocked(getPrints).mockImplementation(async (name) => (["Front", "Back"].includes(name) ? [...twoFacedPrints("aaa"), ...twoFacedPrints("bbb")] : []));
                vi.mocked(getCardBySetAndNumber).mockImplementation(async (set) => twoFaced(set));
                await open([
                    card("f", "Front", "aaa", { linkedBackId: "k" }),
                    card("k", its.name, undefined, { lookupError: undefined, linkedFrontId: "f", ...(its as Partial<CardOption>) }),
                ], 0, { initialArtSource: "scryfall" });
                if (its.imageId.length === 64) await db.images.add({ id: its.imageId, refCount: 1, originalBlob: new Blob(["x"]), source: "upload-library" } as Image);
                await waitFor(() => expect(pictures()).toHaveLength(2), soon);
                await click(faceTab("Back"));
                await waitFor(() => expect([...pictures()].sort()).toEqual([back("aaa"), back("bbb")]), soon);
                expect(screen.queryByText("No cards found.")).toBeNull();
                // The way to the card back library, once
                expect(screen.getAllByText("Use Cardback")).toHaveLength(1);
                // Only the front card's name was asked for, and once
                expect(vi.mocked(getPrints).mock.calls.map((call) => call[0])).toEqual(["Front"]);

                await click(tileOf(back("bbb")));
                await waitFor(async () => expect(await stored("k")).toMatchObject({ name: "Back", imageId: back("bbb"), set: "bbb", number: "1", ref: "bbb/1/back", source: "scryfall", isUserUpload: false, usesDefaultCardback: false }), soon);
                expect(await stored("f")).toMatchObject({ name: "Front", set: "aaa", imageId: front("aaa") });
                await waitFor(() => expect(ringed()).toEqual([back("bbb")]), soon);
            });
        }

        describe("with \"apply to all\"", () => {
            const copies = () => Array.from({ length: 4 }, (_, i) => [
                card(`f${i}`, "Front", "aaa", { order: i * 10 + 10, linkedBackId: `k${i}` }),
                card(`k${i}`, ["Blank (No Back)", "Back", "my scan", "Rose"][i], undefined, {
                    lookupError: undefined, order: i * 10 + 10, linkedFrontId: `f${i}`,
                    ...[{ imageId: "cardback_builtin_blank", source: "cardback" as const }, { imageId: back("aaa"), source: "scryfall" as const },
                        { imageId: "ab".repeat(32), source: "upload-library" as const, isUserUpload: true }, { imageId: "cardback_builtin_mtg", source: "cardback" as const, usesDefaultCardback: true }][i],
                }),
            ]).flat();
            const others = () => [
                // Another card whose back is named like theirs, and the same card in another project
                card("other", "Other Card", "bbb", { order: 90, linkedBackId: "otherk" }), card("otherk", "Blank (No Back)", undefined, { lookupError: undefined, order: 90, linkedFrontId: "other", imageId: "cardback_builtin_blank", source: "cardback" }),
                card("away", "Front", "aaa", { projectId: "p2", linkedBackId: "awayk" }), card("awayk", "Blank (No Back)", undefined, { projectId: "p2", lookupError: undefined, linkedFrontId: "away", imageId: "cardback_builtin_blank", source: "cardback" }),
            ];
            const backs = async () => (await db.cards.toArray()).filter((c) => c.linkedFrontId).map((c) => [c.uuid, c.imageId]);
            const messages = () => useToastStore.getState().toasts.map((toast) => toast.message);
            beforeEach(async () => {
                vi.mocked(getPrints).mockResolvedValue([...twoFacedPrints("aaa"), ...twoFacedPrints("bbb")]);
                vi.mocked(getCardBySetAndNumber).mockImplementation(async (set) => twoFaced(set));
                await open([...copies(), ...others()], 0, { initialArtSource: "scryfall" });
                await waitFor(() => expect(pictures()).toHaveLength(2), soon);
                await click(faceTab("Back"));
                await waitFor(() => expect(pictures()).toContain(back("bbb")), soon);
                await click(screen.getByTestId("apply-to-all-checkbox"));
            });

            it("a picture is put on the back of every card of the front's name, whatever is on it now, and the message counts them", async () => {
                expect(screen.getByText('Apply to all cards named "Front"')).toBeInTheDocument();
                await click(tileOf(back("bbb")));
                await waitFor(async () => expect((await stored("k3")).imageId).toBe(back("bbb")), soon);
                expect(await backs()).toEqual(expect.arrayContaining([
                    ["k0", back("bbb")], ["k1", back("bbb")], ["k2", back("bbb")], ["k3", back("bbb")], ["otherk", "cardback_builtin_blank"], ["awayk", "cardback_builtin_blank"],
                ]));
                expect((await db.cards.toArray()).filter((c) => !c.linkedFrontId).every((c) => c.imageId !== back("bbb"))).toBe(true);
                await waitFor(() => expect(messages()).toEqual(["Art applied to 4 cards"]), soon);
            });

            it("and so is a card back", async () => {
                await click(screen.getByRole("button", { name: /Use Cardback/ }));
                await click(await screen.findByTestId("cardback-tile-cardback_builtin_deckcut", {}, soon));
                await waitFor(async () => expect((await stored("k3")).imageId).toBe("cardback_builtin_deckcut"), soon);
                expect((await backs()).filter(([, imageId]) => imageId === "cardback_builtin_deckcut").map(([uuid]) => uuid).sort()).toEqual(["k0", "k1", "k2", "k3"]);
                await waitFor(() => expect(messages()).toEqual(["Card back applied to 4 cards"]), soon);
            });
        });

        describe("in the card back library", () => {
            const plain = "cardback_builtin_mtg", deckcut = "cardback_builtin_deckcut", blank = "cardback_builtin_blank";
            const withBack = (uuid: string, name: string, order: number, imageId: string, usesDefaultCardback?: boolean, projectId = "p1") => [
                card(uuid, name, "aaa", { order, linkedBackId: `${uuid}k`, projectId }),
                card(`${uuid}k`, "Its back", undefined, { lookupError: undefined, order, linkedFrontId: uuid, imageId, source: "cardback", projectId, ...(usesDefaultCardback === undefined ? {} : { usesDefaultCardback }) }),
            ];
            const backs = async () => Object.fromEntries((await db.cards.toArray()).filter((c) => c.linkedFrontId).map((c) => [c.linkedFrontId, [c.imageId, c.usesDefaultCardback ?? "does not say"]]));
            const messages = () => useToastStore.getState().toasts.map((toast) => toast.message);
            const backTile = (id: string) => screen.findByTestId(`cardback-tile-${id}`, {}, soon);
            beforeEach(() => vi.mocked(getPrints).mockResolvedValue([print("aaa", "Card A")]));

            it("the cards that are selected are the ones it is for, whatever their names, also with \"apply to all\"", async () => {
                useSelectionStore.setState({ selectedCards: new Set(["a", "b"]) });
                await open([...withBack("a", "Card A", 10, plain, true), ...withBack("b", "Card B", 20, plain, true), ...withBack("c", "Card A", 30, plain, true)], 0, { initialTab: "artwork" });
                await waitFor(() => expect(faceTab("Its back")).toBeInTheDocument(), soon);
                await click(faceTab("Its back"));
                await click(screen.getByTestId("apply-to-all-checkbox"));
                await click(await backTile(deckcut));
                await waitFor(() => expect(messages()).toEqual(["Card back applied to 2 cards"]), soon);
                expect(await backs()).toEqual({ a: [deckcut, false], b: [deckcut, false], c: [plain, true] });
            });

            it("the back chosen is made the default of the project from there: every card that uses the default changes", async () => {
                await open([
                    ...withBack("a", "Card A", 10, plain, true), ...withBack("b", "Card B", 20, plain, true), ...withBack("chosen", "Card C", 30, blank, false),
                    // One that came through a link before backs were told apart there, and one like it that shows something else
                    ...withBack("link", "Card D", 40, plain), ...withBack("linkother", "Card E", 50, blank),
                    ...withBack("away", "Card A", 10, plain, true, "p2"),
                ]);
                await waitFor(() => expect(faceTab("Its back")).toBeInTheDocument(), soon);
                await click(faceTab("Its back"));
                // The card has the default: nothing to set, and the line says so
                await backTile(plain);
                expect(screen.getByText("This is the default cardback of the project: every card that uses the default has it.")).toBeInTheDocument();
                expect(screen.queryByRole("button", { name: "Set as default cardback" })).toBeNull();

                await click(await backTile(deckcut));
                expect(await screen.findByText("For the whole project: every card that uses the default cardback changes with it.", {}, soon)).toBeInTheDocument();
                expect((await backs()).b).toEqual([plain, true]);
                await click(screen.getByRole("button", { name: "Set as default cardback" }));
                await waitFor(() => expect(messages()).toEqual(["Default cardback set. 2 cards changed"]), soon);
                expect(useSettingsStore.getState().defaultCardbackId).toBe(deckcut);
                expect(await backs()).toEqual({ a: [deckcut, true], b: [deckcut, true], chosen: [blank, false], link: [deckcut, true], linkother: [blank, "does not say"], away: [plain, true] });
                await waitFor(() => expect(screen.queryByRole("button", { name: "Set as default cardback" })).toBeNull(), soon);
                expect(screen.getByRole("checkbox", { name: /Use default cardback/ })).toBeChecked();
            });
        });

        it("the picture each face has now is the first of its list, going from one to the other and back", async () => {
            vi.mocked(getPrints).mockResolvedValue([...twoFacedPrints("aaa"), ...twoFacedPrints("bbb"), ...twoFacedPrints("ccc")]);
            await open([card("f", "Front", "bbb", { linkedBackId: "k" }), card("k", "Back", undefined, { lookupError: undefined, source: "scryfall", imageId: back("ccc"), linkedFrontId: "f" })]);
            await waitFor(() => expect(pictures()[0]).toBe(front("bbb")), soon);
            await click(faceTab("Back"));
            await waitFor(() => expect(pictures()[0]).toBe(back("ccc")), soon);
            expect(ringed()).toEqual([back("ccc")]);
            await click(faceTab("Front"));
            await waitFor(() => expect(pictures()[0]).toBe(front("bbb")), soon);
        });

        it("a two-faced card with no back gets one", async () => {
            vi.mocked(getPrints).mockResolvedValue([...twoFacedPrints("aaa"), ...twoFacedPrints("bbb")]);
            vi.mocked(getCardBySetAndNumber).mockImplementation(async (set) => twoFaced(set));
            await open([card("f", "Front", "aaa")]);
            await waitFor(() => expect(pictures()).toHaveLength(2), soon);
            await click(faceTab("Back"));
            await waitFor(() => expect(pictures()).toContain(back("bbb")), soon);
            await click(tileOf(back("bbb")));
            await waitFor(async () => expect((await stored("f")).linkedBackId).toBeTruthy(), soon);
            const linked = await stored((await stored("f")).linkedBackId!);
            expect(linked).toMatchObject({ name: "Back", imageId: back("bbb"), linkedFrontId: "f", set: "bbb", game: "mtg", source: "scryfall", projectId: "p1" });
            expect((await stored("f")).imageId).toBe(front("aaa"));
        });

        it("the window stays on the back when the printings arrive after the person went there", async () => {
            const slow = deferred<PrintInfo[]>();
            vi.mocked(getPrints).mockReturnValue(slow.promise);
            vi.mocked(getCardBySetAndNumber).mockImplementation(async (set) => twoFaced(set));
            await open([card("f", "Front", "aaa", { linkedBackId: "k" }), card("k", "Back", undefined, { lookupError: undefined, source: "scryfall", imageId: back("aaa"), linkedFrontId: "f" })]);
            await pause(200);
            await click(faceTab("Back"));
            await act(async () => { slow.resolve([...twoFacedPrints("aaa"), ...twoFacedPrints("bbb")]); });
            await waitFor(() => expect(pictures()).toEqual([back("aaa"), back("bbb")]), soon);
            await pause(200);
            expect(pictures()).toEqual([back("aaa"), back("bbb")]);
            // So the next picture chosen is the back's
            await click(tileOf(back("bbb")));
            await waitFor(async () => expect((await stored("k")).imageId).toBe(back("bbb")), soon);
            expect((await stored("f")).set).toBe("aaa");
        });

        it("a card named as its second face opens on that face", async () => {
            vi.mocked(getPrints).mockResolvedValue([...twoFacedPrints("aaa"), ...twoFacedPrints("bbb")]);
            await open([card("f", "Back", "aaa")]);
            await waitFor(() => expect([...pictures()].sort()).toEqual([back("aaa"), back("bbb")]), soon);
        });

        it("undoing a card back put over a second face gives the second face back as it was, with no bleed of its own", async () => {
            const k = card("k", "Back", undefined, { lookupError: undefined, source: "scryfall", imageId: back("aaa"), linkedFrontId: "f", hasBuiltInBleed: false, set: "aaa", number: "1" });
            await db.cards.bulkAdd([card("f", "Front", "aaa", { linkedBackId: "k" }), k]);
            await db.images.bulkAdd([record(front("aaa")), record(back("aaa"))]);
            const before = await stored("k");
            await undoableChangeCardback(["f"], "cardback_builtin_deckcut", "Deckcut", true);
            expect(await stored("k")).toMatchObject({ imageId: "cardback_builtin_deckcut", hasBuiltInBleed: true, source: "cardback" });
            await useUndoRedoStore.getState().undo();
            expect(await stored("k")).toMatchObject({ imageId: back("aaa"), name: "Back", hasBuiltInBleed: false, source: "scryfall", set: "aaa", number: "1" });
            expect((await stored("k")).hasBuiltInBleed).toBe(before.hasBuiltInBleed);
            await useUndoRedoStore.getState().redo();
            expect(await stored("k")).toMatchObject({ imageId: "cardback_builtin_deckcut", source: "cardback" });
        });
    });

    describe("in the second source's tab", () => {
        const community = (id: string, name: string): MpcAutofillCard => ({ identifier: id, name, dpi: 1200, tags: [], sourceName: "S", source: "S", extension: "png", size: 1, smallThumbnailUrl: "", mediumThumbnailUrl: "" });
        const A = COMMUNITY_ID("a"), B = COMMUNITY_ID("b");
        beforeEach(() => {
            vi.mocked(getPrints).mockResolvedValue([]);
            vi.mocked(fetchCardWithPrints).mockResolvedValue(null);
            vi.mocked(fetchMpcCardDetails).mockImplementation(async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, community(id, id === A ? "Card A" : "Card B")])));
        });
        const listed = () => pictures().map((address) => (address?.includes(A) ? "A" : address?.includes(B) ? "B" : address));

        it("another card's pictures are gone as soon as the window is on the next card, so none can be given to it", async () => {
            const slow = deferred<string[]>();
            vi.mocked(searchMpcIdentifiers).mockImplementation(async (name: string) => (name.toLowerCase() === "card a" ? [A] : slow.promise));
            await open([card("a", "Card A", "aaa"), card("b", "Card B", "bbb")], 0, { initialArtSource: "mpc" });
            await waitFor(() => expect(listed()).toEqual(["A"]), soon);
            // The person stays in this source's tab on the next card
            useArtworkModalStore.setState((s) => ({ allCards: s.allCards.map((c) => (c.uuid === "b" ? { ...c, imageId: B, source: "mpc" } : c)) }));
            await next();
            await waitFor(() => expect(heading()).toContain("Card B"));
            expect(listed()).toEqual([]);
            // It does not say there are none while it is still asking
            expect(screen.queryByText(/art found for/)).toBeNull();
            await act(async () => { slow.resolve([B]); });
            await waitFor(() => expect(listed()).toEqual(["B"]), soon);
        });

        it("a late answer for the card before never replaces the list of the card on screen", async () => {
            const slow = deferred<string[]>();
            vi.mocked(searchMpcIdentifiers).mockImplementation(async (name: string) => (name.toLowerCase() === "card a" ? slow.promise : [B]));
            await open([card("a", "Card A", "aaa"), card("b", "Card B", undefined, { lookupError: undefined, imageId: B, source: "mpc" })], 0, { initialArtSource: "mpc" });
            await waitFor(() => expect(searchMpcIdentifiers).toHaveBeenCalledTimes(1), soon);
            await next();
            await waitFor(() => expect(listed()).toEqual(["B"]), soon);
            await act(async () => { slow.resolve([A]); });
            await pause(200);
            expect(listed()).toEqual(["B"]);
        });
    });
});
