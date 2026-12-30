/**
 * The art window in projects of mixed games: for every kind of card and every
 * game a project can be of, which catalogue is asked, which picture sources
 * are offered, and exactly what choosing a picture writes on the card (and on
 * its back). The window itself is rendered, with its real stores and
 * database; only the catalogues' own requests are answered here.
 */
import "fake-indexeddb/auto";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
vi.mock("@/games/pokemon/tcgdex", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/games/pokemon/tcgdex")>()),
    cardsNamed: vi.fn(),
    cardDetail: vi.fn(),
    allSets: vi.fn(),
}));
vi.mock("@/helpers/mpcAutofillApi", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/helpers/mpcAutofillApi")>()),
    searchMpcIdentifiers: vi.fn(),
    fetchMpcCardDetails: vi.fn(),
    fetchPrebuiltCardbacks: vi.fn(),
}));
// The tile's picture as a plain element (the real one waits to be scrolled into view)
vi.mock("../common/CardImageSvg", () => ({
    CardImageSvg: ({ url }: { url: string }) => <img data-testid="tile-picture" src={url} alt="" />,
}));
vi.mock("@/helpers/tokenImportHelper", () => ({ handleAutoImportTokens: vi.fn() }));

import { db } from "@/db";
import { fetchCardWithPrints, fetchScryfallSets, getCardBySetAndNumber, getPrints, searchCards } from "@/data/scryfall";
import { allSets, cardDetail, cardsNamed } from "@/games/pokemon/tcgdex";
import { fetchMpcCardDetails, fetchPrebuiltCardbacks, searchMpcIdentifiers } from "@/helpers/mpcAutofillApi";
import { resetCataloguePrintingsForTests } from "@/hooks/useCataloguePrintings";
import { resetCatalogueSearchForTests } from "@/hooks/useCatalogueSearch";
import { useArtworkModalStore } from "@/store/artworkModal";
import { useSettingsStore } from "@/store/settings";
import { useUserPreferencesStore } from "@/store/userPreferences";
import { useSelectionStore } from "@/store/selection";
import { resetChoiceOrderForTests } from "./choiceOrder";
import { ArtworkModal } from "./ArtworkModal";

// ---------------------------------------------------------------------------
// What the two catalogues answer
// ---------------------------------------------------------------------------

const MTG_FRONT_OLD = "https://cards.scryfall.io/png/front/1/1/old-front.png";
const MTG_FRONT = "https://cards.scryfall.io/png/front/2/2/new-front.png";
const MTG_BACK = "https://cards.scryfall.io/png/back/2/2/new-back.png";
const POKEMON_OLD = "https://assets.tcgdex.net/en/base/base3/5/high.webp";
const POKEMON_NEW = "https://assets.tcgdex.net/en/swsh/swsh3/136";
const UPLOAD = "c3".repeat(32);

/** The first game's card is a two-faced one, in two printings; the newest is listed first */
const mtgPrints: PrintInfo[] = [
    { imageUrl: `${MTG_FRONT}?1700000000`, set: "mid", number: "47", lang: "en", rarity: "uncommon", faceName: "Twin Card" },
    { imageUrl: `${MTG_BACK}?1700000000`, set: "mid", number: "47", lang: "en", rarity: "uncommon", faceName: "Other Side" },
    { imageUrl: MTG_FRONT_OLD, set: "isd", number: "51", lang: "en", rarity: "common", faceName: "Twin Card" },
    { imageUrl: "https://cards.scryfall.io/png/back/1/1/old-back.png", set: "isd", number: "51", lang: "en", rarity: "common", faceName: "Other Side" },
];
const mtgFull: ScryfallCard = {
    name: "Twin Card // Other Side", set: "mid", number: "47", lang: "en", imageUrls: [MTG_FRONT, MTG_BACK],
    colors: ["U"], cmc: 1, type_line: "Creature — Human Wizard // Creature — Human Insect", rarity: "uncommon", mana_cost: "{U}",
    card_faces: [{ name: "Twin Card", imageUrl: MTG_FRONT }, { name: "Other Side", imageUrl: MTG_BACK }],
    token_parts: [], needs_token: false,
};
const pokemonCards = [
    { id: "swsh3-136", localId: "136", name: "Ghost Card", image: POKEMON_NEW, rarity: "Rare", category: "Pokemon", types: ["Psychic"], set: { id: "swsh3", name: "Darkness Ablaze" } },
    { id: "base3-5", localId: "5", name: "Ghost Card", image: POKEMON_OLD.replace("/high.webp", ""), rarity: "Rare Holo", category: "Pokemon", types: ["Psychic"], set: { id: "base3", name: "Fossil" } },
];

// ---------------------------------------------------------------------------
// The cards and the projects
// ---------------------------------------------------------------------------

const base = { order: 10, isUserUpload: false, projectId: "p1" };
type CardKind = "first game" | "second game" | "own game" | "saved before games (first game's picture)" | "saved before games (second game's picture)";

const CARDS: Record<CardKind, CardOption> = {
    "first game": { ...base, uuid: "card", name: "Twin Card", game: "mtg", source: "scryfall", imageId: MTG_FRONT_OLD, set: "isd", number: "51" } as CardOption,
    "second game": { ...base, uuid: "card", name: "Ghost Card", game: "pokemon", source: "tcgdex", imageId: POKEMON_OLD, set: "base3", number: "5" } as CardOption,
    "own game": { ...base, uuid: "card", name: "My Hero", game: "own-game", source: "upload-library", imageId: UPLOAD, isUserUpload: true } as CardOption,
    // As the version before games were stored saved them: no game, and every picture with an address labelled as the first game's
    "saved before games (first game's picture)": { ...base, uuid: "card", name: "Twin Card", source: "scryfall", imageId: MTG_FRONT_OLD, set: "isd", number: "51" } as CardOption,
    "saved before games (second game's picture)": { ...base, uuid: "card", name: "Ghost Card", source: "scryfall", imageId: POKEMON_OLD, set: "base3", number: "5" } as CardOption,
};

const PROJECT_GAMES = ["mtg", "pokemon", "own-game"] as const;

interface Expected {
    /** The game the card reads as, whatever the project's */
    game: string;
    /** The names on the buttons that choose where to look; none when there is nothing to choose */
    sources: string[];
    /** What the card holds once the other picture listed is chosen; null when there is no picture to choose */
    pick: null | {
        card: Partial<CardOption>;
        /** Its back afterwards; null when the card has none */
        back: null | Partial<CardOption>;
    };
}

const FIRST_GAME: Expected = {
    game: "mtg",
    sources: ["Scryfall", "MPC Autofill"],
    pick: {
        card: { name: "Twin Card", game: "mtg", source: "scryfall", set: "mid", number: "47", imageId: MTG_FRONT, lang: "en", rarity: "uncommon", colors: ["U"], cmc: 1, mana_cost: "{U}" },
        back: { name: "Other Side", game: "mtg", source: "scryfall", imageId: MTG_BACK, linkedFrontId: "card" },
    },
};
const SECOND_GAME: Expected = {
    game: "pokemon",
    sources: ["TCGdex"],
    pick: {
        card: { name: "Ghost Card", game: "pokemon", source: "tcgdex", set: "swsh3", number: "136", imageId: `${POKEMON_NEW}/high.webp`, ref: "swsh3-136", lang: "en", rarity: "Rare", type_line: "Pokemon", colors: ["Psychic"] },
        back: null,
    },
};
const OWN_GAME: Expected = { game: "own-game", sources: [], pick: null };

const EXPECTED: Record<CardKind, Expected> = {
    "first game": FIRST_GAME,
    "second game": SECOND_GAME,
    "own game": OWN_GAME,
    "saved before games (first game's picture)": FIRST_GAME,
    "saved before games (second game's picture)": SECOND_GAME,
};

// ---------------------------------------------------------------------------

/** Which catalogue or source has been asked, by game. */
function asked() {
    return {
        mtg: vi.mocked(getPrints).mock.calls.length + vi.mocked(searchCards).mock.calls.length + vi.mocked(fetchCardWithPrints).mock.calls.length
            + vi.mocked(getCardBySetAndNumber).mock.calls.length + vi.mocked(fetchScryfallSets).mock.calls.length,
        pokemon: vi.mocked(cardsNamed).mock.calls.length + vi.mocked(cardDetail).mock.calls.length + vi.mocked(allSets).mock.calls.length,
        community: vi.mocked(searchMpcIdentifiers).mock.calls.length + vi.mocked(fetchPrebuiltCardbacks).mock.calls.length + vi.mocked(fetchMpcCardDetails).mock.calls.length,
    };
}

/** The buttons that choose where the window looks (the bar is drawn once per layout: the first is read). */
function offeredSources(): string[] {
    const known = ["Scryfall", "MPC Autofill", "TCGdex", "My Uploads"];
    const seen: string[] = [];
    for (const button of screen.queryAllByRole("button")) {
        const text = button.textContent?.trim() ?? "";
        if (known.includes(text) && !seen.includes(text)) seen.push(text);
    }
    return seen;
}

async function openWindowFor(card: CardOption, projectGame: string) {
    useSettingsStore.setState({ activeTcg: projectGame });
    await db.cards.add(card);
    useArtworkModalStore.getState().openModal({ card, index: 0, allCards: [card] });
    return render(<ArtworkModal />);
}

const pause = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

describe("the art window in projects of mixed games", () => {
    beforeEach(async () => {
        for (const mock of [getPrints, getCardBySetAndNumber, searchCards, fetchCardWithPrints, fetchScryfallSets, cardsNamed, cardDetail, allSets, searchMpcIdentifiers, fetchMpcCardDetails, fetchPrebuiltCardbacks]) {
            vi.mocked(mock).mockReset();
        }
        vi.mocked(getPrints).mockResolvedValue(mtgPrints);
        vi.mocked(getCardBySetAndNumber).mockResolvedValue(mtgFull);
        vi.mocked(fetchScryfallSets).mockResolvedValue([]);
        vi.mocked(cardsNamed).mockImplementation(async (names) => new Map(names.map((name) => [name, { cards: pokemonCards }])));
        vi.mocked(allSets).mockResolvedValue([]);
        vi.mocked(searchMpcIdentifiers).mockResolvedValue([]);
        vi.mocked(fetchMpcCardDetails).mockResolvedValue({});
        vi.mocked(fetchPrebuiltCardbacks).mockResolvedValue({});
        resetCataloguePrintingsForTests();
        resetCatalogueSearchForTests();
        resetChoiceOrderForTests();
        await db.cards.clear();
        await db.images.clear();
        await db.user_images.clear();
        useSelectionStore.setState({ selectedCards: new Set(), flippedCards: new Set() });
        useUserPreferencesStore.setState({ preferences: { id: "default", settings: {}, favoriteCardbacks: [], favoriteMpcSources: [], favoriteMpcTags: [], tcgPreferences: {} } });
    });
    afterEach(() => {
        act(() => useArtworkModalStore.getState().closeModal());
    });

    const cases = (Object.keys(CARDS) as CardKind[]).flatMap((kind) => PROJECT_GAMES.map((projectGame) => [kind, projectGame] as const));

    it.each(cases)("a card of the %s in a project of %s", async (kind, projectGame) => {
        const expected = EXPECTED[kind];
        const card = CARDS[kind];
        const before = JSON.stringify(card);
        await openWindowFor(card, projectGame);

        // --- What is asked, and what is offered -------------------------------------------------------
        if (expected.pick) {
            await waitFor(() => expect(screen.queryAllByTestId("artwork-card").length).toBeGreaterThan(0), { timeout: 3000 });
        }
        // Long enough for every place the window looks in to have asked (a search waits half a second before it asks)
        await pause(800);
        expect(offeredSources().sort()).toEqual([...expected.sources].sort());
        const requests = asked();
        expect(requests.mtg > 0, "the first game's catalogue").toBe(expected.game === "mtg");
        expect(requests.pokemon > 0, "the second game's catalogue").toBe(expected.game === "pokemon");
        expect(requests.community > 0, "the first game's community source").toBe(expected.game === "mtg");
        if (expected.game === "mtg") expect(vi.mocked(getPrints).mock.calls.map(([name]) => name)).toContain(card.name);
        if (expected.game === "pokemon") expect(vi.mocked(cardsNamed).mock.calls.map(([names]) => names)).toContainEqual([card.name]);

        // Opening the window has written nothing on the card
        expect(JSON.stringify(await db.cards.get("card"))).toBe(before);
        expect(await db.cards.count()).toBe(1);

        // --- What a pick writes ----------------------------------------------------------------------
        if (!expected.pick) {
            expect(screen.queryAllByTestId("artwork-card")).toHaveLength(0);
            expect(screen.queryByText("Search for a different card...")).toBeNull();
            return;
        }
        // The pictures listed are the card's own game's: the one the card has now first, then the others
        const pictureOf = (tile: HTMLElement) => tile.querySelector("img")?.getAttribute("src")?.split("?")[0];
        const tiles = screen.getAllByTestId("artwork-card").filter((tile) => !tile.closest(".hidden"));
        expect(tiles.map(pictureOf)).toEqual(expected.game === "mtg"
            ? [MTG_FRONT_OLD, MTG_FRONT]
            // (its source's small pictures are for tiles; the card gets the full one)
            : [POKEMON_OLD.replace("high", "low"), `${POKEMON_NEW}/low.webp`]);
        await act(async () => { fireEvent.click(tiles[1]); });
        await waitFor(async () => expect((await db.cards.get("card"))?.imageId).toBe(expected.pick!.card.imageId), { timeout: 3000 });
        await pause(100);

        const stored = (await db.cards.get("card"))!;
        expect(stored).toMatchObject(expected.pick.card);
        // The card is the game its picture is from: never the project's, unless they are the same
        expect(stored.game).toBe(expected.game);
        expect(stored.isUserUpload).toBe(false);
        expect(stored.lookupError).toBeUndefined();

        const backs = (await db.cards.toArray()).filter((other) => other.linkedFrontId === "card");
        if (expected.pick.back) {
            expect(backs).toHaveLength(1);
            expect(backs[0]).toMatchObject(expected.pick.back);
            expect(stored.linkedBackId).toBe(backs[0].uuid);
            // The pictures are kept as their source's
            expect((await db.images.get(expected.pick.back.imageId!))?.source).toBe(expected.pick.back.source);
        } else {
            expect(backs).toHaveLength(0);
            expect(stored.linkedBackId).toBeUndefined();
        }
        expect((await db.images.get(expected.pick.card.imageId!))?.source).toBe(expected.pick.card.source);

        // The other game's catalogue was not asked for the pick either
        const after = asked();
        expect(after.mtg > 0).toBe(expected.game === "mtg");
        expect(after.pokemon > 0).toBe(expected.game === "pokemon");
    });

    it("a picture of another card of the game chosen with the keyboard: the keyboard is on that picture in the list that replaces the one it was in", async () => {
        const other = { ...pokemonCards[0], id: "swsh3-137", localId: "137", name: "Ghost Card V", image: `${POKEMON_NEW}7` };
        vi.mocked(cardsNamed).mockImplementation(async (names) => new Map(names.map((name) => [name, { cards: [...pokemonCards, other].filter((c) => c.name.includes(name)) }])) as never);
        vi.mocked(cardDetail).mockResolvedValue(other as never);
        useSettingsStore.setState({ activeTcg: "pokemon" });
        const card = CARDS["second game"];
        await db.cards.put(card);
        await db.images.put({ id: card.imageId!, sourceUrl: card.imageId!, imageUrls: [card.imageId!], refCount: 1, source: "tcgdex" } as never);
        useArtworkModalStore.getState().openModal({ card, index: 0, allCards: [card] });
        render(<ArtworkModal />);
        const shown = () => screen.queryAllByTestId("artwork-card").filter((tile) => !tile.closest(".hidden"));
        await waitFor(() => expect(shown()).toHaveLength(3), { timeout: 4000 });
        const tile = shown().find((t) => t.getAttribute("aria-label")?.startsWith("Ghost Card V"))!;
        act(() => tile.focus());
        await act(async () => { fireEvent.keyDown(tile, { key: "Enter" }); });
        await waitFor(async () => expect((await db.cards.get("card"))?.name).toBe("Ghost Card V"), { timeout: 4000 });
        await waitFor(() => expect(shown()).toHaveLength(1), { timeout: 4000 });
        await waitFor(() => expect(document.activeElement).toBe(shown()[0]), { timeout: 4000 });
        expect(shown()[0]).toHaveAttribute("aria-pressed", "true");
    });

    it("a card saved before games with no picture follows the project: its guess is asked of the project's catalogue", async () => {
        const failed = { ...base, uuid: "card", name: "Ghost Crad", lookupError: "Card not found." } as CardOption;
        vi.mocked(fetchCardWithPrints).mockResolvedValue(null);

        const first = await openWindowFor(failed, "pokemon");
        await waitFor(() => expect(vi.mocked(cardsNamed).mock.calls.map(([names]) => names)).toContainEqual(["Ghost Crad"]), { timeout: 3000 });
        expect(asked().mtg).toBe(0);
        // The guess (the first card the name brings) is applied to the card: it is the project's game now
        await waitFor(async () => expect((await db.cards.get("card"))?.imageId).toBe(`${POKEMON_NEW}/high.webp`), { timeout: 3000 });
        expect(await db.cards.get("card")).toMatchObject({ name: "Ghost Card", game: "pokemon", source: "tcgdex", set: "swsh3", number: "136" });
        expect((await db.cards.get("card"))?.lookupError).toBeUndefined();
        first.unmount();
        act(() => useArtworkModalStore.getState().closeModal());

        await db.cards.clear();
        for (const mock of [cardsNamed, cardDetail, allSets]) vi.mocked(mock).mockClear();
        const own = await openWindowFor({ ...failed, name: "No Such Thing" }, "own-game");
        await pause(400);
        expect(asked()).toMatchObject({ mtg: 0, pokemon: 0, community: 0 });
        expect(await db.cards.get("card")).toMatchObject({ name: "No Such Thing", lookupError: "Card not found." });
        own.unmount();
    });
});
