import { create } from "zustand";
import type { CardOption } from "../../../shared/types";
import { db } from "@/db";
import type { Image, Cardback } from "@/db";
import { ownerOfPicture } from "@/games/descriptions";
import { artTabOf, type ArtTab } from "@/games/artTabs";
import { gameOfCard, projectGameOf } from "@/games/legacy";
import { useSettingsStore } from "@/store/settings";

type ArtworkModalData = {
  card: CardOption | null;
  index: number | null;
  allCards?: CardOption[]; // for navigation
  initialTab?: 'artwork' | 'settings';
  initialFace?: 'front' | 'back';
  initialArtSource?: ArtTab;
  initialOpenAdvancedSearch?: boolean; // for failed lookups
};

type Store = {
  open: boolean;
  card: CardOption | null;
  index: number | null;
  allCards: CardOption[]; // for navigation
  initialTab: 'artwork' | 'settings';
  initialFace: 'front' | 'back';
  initialArtSource: ArtTab | null;
  initialOpenAdvancedSearch: boolean;
  navigationDirection: 'next' | 'prev' | null;
  prefetchedData: {
    imageObject: Image | Cardback | null | undefined;
    linkedBackCard: CardOption | null | undefined;
  };
  openModal: (data: ArtworkModalData) => void;
  closeModal: () => void;
  /** Stores a changed card: in the navigation list, and in the window when it shows that card */
  updateCard: (updatedCard: CardOption) => void;
  goToNextCard: () => Promise<void>;
  goToPrevCard: () => Promise<void>;
  advancedSearchZoom: number;
  setAdvancedSearchZoom: (zoom: number | ((prev: number) => number)) => void;
};

async function prefetchCardData(card: CardOption) {
  const data: Store['prefetchedData'] = {
    imageObject: undefined,
    linkedBackCard: undefined,
  };

  try {
    if (card.linkedBackId) {
      const backCard = await db.cards.get(card.linkedBackId);
      data.linkedBackCard = backCard || null;
    } else {
      data.linkedBackCard = null;
    }

    // Left undefined: the window's live query loads the image of the face it shows
    data.imageObject = undefined;
  } catch (err) {
    console.error("[ArtworkModalStore] Error prefetching data:", err);
  }

  return data;
}

/** Counts requests to the window (open, navigate, close), so a navigation that finishes loading after a later request is dropped. */
let asked = 0;

async function navigateToCard(
  targetIndex: number,
  direction: 'next' | 'prev',
  get: () => Store,
  set: (state: Partial<Store>) => void,
) {
  const { allCards } = get();
  const card = allCards[targetIndex];
  if (!card) return;
  const mine = ++asked;
  // Open the tab of the current picture's source, if the card's game has it
  const game = gameOfCard(card, projectGameOf(useSettingsStore.getState()));
  const tab = artTabOf(game, ownerOfPicture(card.imageId)?.source);
  const prefetched = await prefetchCardData(card);
  if (mine !== asked) return;
  set({
    card,
    index: targetIndex,
    initialTab: 'artwork',
    initialFace: 'front',
    initialArtSource: tab,
    navigationDirection: direction,
    prefetchedData: prefetched,
  });
}

export const useArtworkModalStore = create<Store>((set, get) => ({
  open: false,
  card: null,
  index: null,
  allCards: [],
  initialTab: 'artwork',
  initialFace: 'front',
  initialArtSource: null,
  initialOpenAdvancedSearch: false,
  navigationDirection: null,
  prefetchedData: {
    imageObject: undefined,
    linkedBackCard: undefined,
  },
  openModal: (data) => {
    asked++;
    set({
      open: true,
      card: data.card,
      index: data.index,
      allCards: data.allCards ?? [],
      initialTab: data.initialTab ?? 'artwork',
      initialFace: data.initialFace ?? 'front',
      initialArtSource: data.initialArtSource ?? null,
      initialOpenAdvancedSearch: data.initialOpenAdvancedSearch ?? false,
      navigationDirection: null,
      prefetchedData: { imageObject: undefined, linkedBackCard: undefined },
    });
  },
  closeModal: () => {
    asked++;
    set({ open: false, card: null, index: null, allCards: [], initialTab: 'artwork', initialFace: 'front', initialArtSource: null, initialOpenAdvancedSearch: false, navigationDirection: null, prefetchedData: { imageObject: undefined, linkedBackCard: undefined } });
  },
  updateCard: (updatedCard: CardOption) =>
    set((state) => {
      if (!state.card) return state;
      // The window may have moved to another card since this one was changed
      return {
        ...(state.card.uuid === updatedCard.uuid ? { card: updatedCard } : {}),
        ...(state.allCards.some((card) => card.uuid === updatedCard.uuid)
          ? { allCards: state.allCards.map((card) => (card.uuid === updatedCard.uuid ? updatedCard : card)) }
          : {}),
      };
    }),
  goToNextCard: async () => {
    const { allCards, index } = get();
    if (allCards.length === 0 || index === null) return;
    const nextIndex = (index + 1) % allCards.length;
    await navigateToCard(nextIndex, 'next', get, set);
  },
  goToPrevCard: async () => {
    const { allCards, index } = get();
    if (allCards.length === 0 || index === null) return;
    const prevIndex = (index - 1 + allCards.length) % allCards.length;
    await navigateToCard(prevIndex, 'prev', get, set);
  },
  advancedSearchZoom: 1,
  setAdvancedSearchZoom: (zoom) => set((state) => ({
    advancedSearchZoom: typeof zoom === 'function' ? (zoom as (prev: number) => number)(state.advancedSearchZoom) : zoom
  })),
}));
