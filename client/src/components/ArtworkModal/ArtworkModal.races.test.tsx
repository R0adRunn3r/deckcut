/**
 * No answer is ever applied to a card, or for a choice, other than the one it
 * was asked for: a catalogue that answers late must not undo what the person
 * has chosen since, nor reach the card the window has moved to.
 * The window itself is rendered, with its real stores and database.
 */
import "fake-indexeddb/auto";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardOption, PrintInfo, ScryfallCard } from "../../../../shared/types";

vi.mock("@/data/scryfall", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/data/scryfall")>()),
    getPrints: vi.fn(),
    getCardBySetAndNumber: vi.fn(),
    searchCards: vi.fn(),
    fetchCardWithPrints: vi.fn(),
    fetchScryfallSets: vi.fn(),
}));
vi.mock("@/helpers/mpcAutofillApi", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/helpers/mpcAutofillApi")>()),
    searchMpcIdentifiers: vi.fn().mockResolvedValue([]),
    fetchMpcCardDetails: vi.fn().mockResolvedValue({}),
    fetchPrebuiltCardbacks: vi.fn().mockResolvedValue({}),
}));
vi.mock("../common/CardImageSvg", () => ({
    CardImageSvg: ({ url }: { url: string }) => <img data-testid="tile-picture" src={url} alt="" />,
}));
vi.mock("@/helpers/tokenImportHelper", () => ({ handleAutoImportTokens: vi.fn() }));

import { db } from "@/db";
import { fetchCardWithPrints, fetchScryfallSets, getCardBySetAndNumber, getPrints } from "@/data/scryfall";
import { resetCataloguePrintingsForTests } from "@/hooks/useCataloguePrintings";
import { useArtworkModalStore } from "@/store/artworkModal";
import { useSettingsStore } from "@/store/settings";
import { useUserPreferencesStore } from "@/store/userPreferences";
import { useSelectionStore } from "@/store/selection";
import { faceKey, newChoice, resetChoiceOrderForTests } from "./choiceOrder";
import { useArtworkSearch } from "./hooks/useArtworkSearch";
import { ArtworkModal } from "./ArtworkModal";

const picture = (set: string) => `https://cards.scryfall.io/png/front/a/b/${set}.png`;
const print = (set: string, name = "Quick Card"): PrintInfo => ({ imageUrl: picture(set), set, number: "1", lang: "en", faceName: name });
const full = (set: string, name = "Quick Card"): ScryfallCard => ({ name, set, number: "1", lang: "en", imageUrls: [picture(set)], rarity: "common", type_line: "Artifact" });

const card = (uuid: string, name: string, set?: string): CardOption => ({
    uuid, name, order: 10, isUserUpload: false, projectId: "p1", game: "mtg",
    ...(set ? { source: "scryfall", imageId: picture(set), set, number: "1" } : { lookupError: "Card not found." }),
} as CardOption);

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((res) => { resolve = res; });
    return { promise, resolve };
}
const pause = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

/** The tile of a printing, by the set its picture is of. */
function tileOf(set: string): HTMLElement {
    const tile = screen.getAllByTestId("artwork-card").find((t) => t.querySelector("img")?.getAttribute("src") === picture(set));
    if (!tile) throw new Error(`no tile for ${set}`);
    return tile;
}

describe("answers that arrive late in the art window", () => {
    beforeEach(async () => {
        for (const mock of [getPrints, getCardBySetAndNumber, fetchCardWithPrints, fetchScryfallSets]) vi.mocked(mock).mockReset();
        vi.mocked(fetchScryfallSets).mockResolvedValue([]);
        resetCataloguePrintingsForTests();
        resetChoiceOrderForTests();
        await db.cards.clear();
        await db.images.clear();
        useSettingsStore.setState({ activeTcg: "mtg" });
        useSelectionStore.setState({ selectedCards: new Set(), flippedCards: new Set() });
        useUserPreferencesStore.setState({ preferences: { id: "default", settings: {}, favoriteCardbacks: [], favoriteMpcSources: [], favoriteMpcTags: [], tcgPreferences: {} } });
    });
    afterEach(() => {
        act(() => useArtworkModalStore.getState().closeModal());
    });

    it("the later of two pictures chosen for a card stands, whichever answer comes first", async () => {
        const slow = deferred<ScryfallCard | null>();
        vi.mocked(getPrints).mockResolvedValue([print("aaa"), print("bbb"), print("ccc")]);
        vi.mocked(getCardBySetAndNumber).mockImplementation((set: string) => (set === "bbb" ? slow.promise : Promise.resolve(full(set))));
        const mine = card("one", "Quick Card", "aaa");
        await db.cards.add(mine);
        useArtworkModalStore.getState().openModal({ card: mine, index: 0, allCards: [mine] });
        render(<ArtworkModal />);
        await waitFor(() => expect(screen.getAllByTestId("artwork-card")).toHaveLength(3), { timeout: 3000 });

        // The first choice waits for its catalogue; the second is made meanwhile and is applied
        await act(async () => { fireEvent.click(tileOf("bbb")); });
        await act(async () => { fireEvent.click(tileOf("ccc")); });
        await waitFor(async () => expect((await db.cards.get("one"))?.set).toBe("ccc"), { timeout: 3000 });

        // The first choice's answer arrives at last: the card keeps the second
        await act(async () => { slow.resolve(full("bbb")); await Promise.resolve(); });
        await pause(300);
        expect(await db.cards.get("one")).toMatchObject({ set: "ccc", imageId: picture("ccc"), name: "Quick Card" });
    });

    it("the window's guess for a card whose lookup failed is not shown once another choice has been made for the card", async () => {
        const guess = deferred<ScryfallCard | null>();
        vi.mocked(fetchCardWithPrints).mockReturnValue(guess.promise);
        const { result } = renderHook(() => useArtworkSearch());

        let asking!: Promise<void>;
        act(() => { asking = result.current.guessCard({ uuid: "one", name: "Qick Card" }, "mtg"); });
        expect(result.current.isSearching).toBe(true);
        // The person chooses something for the card while the guess is on its way
        newChoice([faceKey("one", "front")]);
        await act(async () => { guess.resolve({ ...full("zzz", "Guessed Card"), prints: [print("zzz", "Guessed Card")] }); await asking; });
        expect(result.current.preview).toBeNull();
        expect(result.current.isSearching).toBe(false);

        // With no other choice the guess is shown, for the card it was asked for
        act(() => { asking = result.current.guessCard({ uuid: "two", name: "Qick Card" }, "mtg"); });
        await act(async () => { await asking; });
        expect(result.current.preview).toMatchObject({ cardUuid: "two", print: { name: "Guessed Card", set: "zzz" } });
    });

    it("a guess that arrives after the window has moved to another card is applied to neither card", async () => {
        const guess = deferred<ScryfallCard | null>();
        vi.mocked(fetchCardWithPrints).mockReturnValue(guess.promise);
        vi.mocked(getPrints).mockImplementation((name: string) => Promise.resolve(name === "Other Card" ? [print("ooo", "Other Card")] : []));
        vi.mocked(getCardBySetAndNumber).mockImplementation((set: string) => Promise.resolve(full(set, "Guessed Card")));
        const failed = card("failed", "Qick Card");
        const other = card("other", "Other Card", "ooo");
        await db.cards.bulkAdd([failed, other]);
        // A card with a picture has the picture's record, as every card of a project does
        await db.images.add({ id: picture("ooo"), sourceUrl: picture("ooo"), imageUrls: [picture("ooo")], refCount: 1, source: "scryfall" });
        const stored = async () => JSON.stringify(await db.cards.orderBy("uuid").toArray());
        const before = await stored();

        useArtworkModalStore.getState().openModal({ card: failed, index: 0, allCards: [failed, other] });
        render(<ArtworkModal />);
        await waitFor(() => expect(fetchCardWithPrints).toHaveBeenCalledTimes(1));

        // On to the next card, whose own pictures are listed
        await act(async () => { await useArtworkModalStore.getState().goToNextCard(); });
        await waitFor(() => expect(screen.getAllByRole("heading", { name: /Select Artwork for Other Card/ }).length).toBeGreaterThan(0), { timeout: 3000 });
        await waitFor(() => expect(screen.getAllByTestId("artwork-card")).toHaveLength(1), { timeout: 3000 });

        // The guess for the first card answers now
        await act(async () => { guess.resolve({ ...full("zzz", "Guessed Card"), prints: [print("zzz", "Guessed Card")] }); await Promise.resolve(); });
        await pause(400);
        expect(await stored()).toBe(before);
        expect(getCardBySetAndNumber).not.toHaveBeenCalled();
        // The window is still the second card's, with its own picture
        expect(screen.getAllByRole("heading", { name: /Select Artwork for Other Card/ }).length).toBeGreaterThan(0);
        expect(screen.getAllByTestId("artwork-card").map((tile) => tile.querySelector("img")?.getAttribute("src"))).toEqual([picture("ooo")]);
    });

    it("a card the window is asked to move to while it is already moving on does not come back later", async () => {
        const cards = [card("a", "Card A", "aaa"), card("b", "Card B", "bbb"), card("c", "Card C", "ccc")];
        await db.cards.bulkAdd(cards);
        useArtworkModalStore.getState().openModal({ card: cards[0], index: 0, allCards: cards });

        // Two moves asked for at once (the second before the first has read its card), then the window is closed
        const first = useArtworkModalStore.getState().goToNextCard();
        const second = useArtworkModalStore.getState().goToPrevCard();
        await Promise.all([first, second]);
        // Only the latest move is shown
        expect(useArtworkModalStore.getState().card?.uuid).toBe("c");

        const late = useArtworkModalStore.getState().goToNextCard();
        useArtworkModalStore.getState().closeModal();
        await late;
        expect(useArtworkModalStore.getState()).toMatchObject({ open: false, card: null });
    });
});
