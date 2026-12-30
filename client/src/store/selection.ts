import { create } from "zustand";

interface SelectionState {
    selectedCards: Set<string>;

    /** Cards showing their back face. */
    flippedCards: Set<string>;

    /** Anchor for shift+click range selection. */
    lastClickedIndex: number | null;

    isMultiSelectMode: boolean;

    toggleSelection: (uuid: string, index?: number) => void;

    selectCard: (uuid: string, index?: number) => void;

    deselectCard: (uuid: string) => void;

    /** Adds to the selection. */
    selectCards: (uuids: string[]) => void;

    /** Replaces the selection. */
    selectAll: (allUuids: string[]) => void;

    /** Adds the cards between lastClickedIndex and `toIndex`. */
    selectRange: (allUuids: string[], toIndex: number) => void;

    clearSelection: () => void;

    setMultiSelectMode: (enabled: boolean) => void;

    getSelectedArray: () => string[];

    /** When the card is part of a multi-selection, the whole selection takes its new state. */
    toggleFlip: (uuid: string) => void;

    isFlipped: (uuid: string) => boolean;

    setFlipped: (uuids: string[], isFlipped: boolean) => void;
}

export const useSelectionStore = create<SelectionState>((set, get) => ({
    selectedCards: new Set(),
    flippedCards: new Set(),
    lastClickedIndex: null,
    isMultiSelectMode: false,

    toggleSelection: (uuid, index) =>
        set((state) => {
            const newSet = new Set(state.selectedCards);
            if (newSet.has(uuid)) {
                newSet.delete(uuid);
            } else {
                newSet.add(uuid);
            }
            return {
                selectedCards: newSet,
                lastClickedIndex: index ?? state.lastClickedIndex,
            };
        }),

    selectCard: (uuid, index) =>
        set((state) => {
            const newSet = new Set(state.selectedCards);
            newSet.add(uuid);
            return {
                selectedCards: newSet,
                lastClickedIndex: index ?? state.lastClickedIndex,
            };
        }),

    deselectCard: (uuid) =>
        set((state) => {
            const newSet = new Set(state.selectedCards);
            newSet.delete(uuid);
            return { selectedCards: newSet };
        }),

    selectCards: (uuids) =>
        set((state) => {
            const newSet = new Set(state.selectedCards);
            uuids.forEach((uuid) => newSet.add(uuid));
            return { selectedCards: newSet };
        }),

    selectAll: (allUuids) =>
        set({ selectedCards: new Set(allUuids) }),

    selectRange: (allUuids, toIndex) =>
        set((state) => {
            const fromIndex = state.lastClickedIndex ?? 0;
            const start = Math.min(fromIndex, toIndex);
            const end = Math.max(fromIndex, toIndex);
            const rangeUuids = allUuids.slice(start, end + 1);
            const newSet = new Set(state.selectedCards);
            rangeUuids.forEach((uuid) => newSet.add(uuid));
            return {
                selectedCards: newSet,
                lastClickedIndex: toIndex,
            };
        }),

    clearSelection: () => set({ selectedCards: new Set(), lastClickedIndex: null }),

    setMultiSelectMode: (enabled) => set({ isMultiSelectMode: enabled }),

    getSelectedArray: () => Array.from(get().selectedCards),

    toggleFlip: (uuid) => {
        const state = get();
        const newFlipped = new Set(state.flippedCards);
        const uuidsToUpdate: string[] = [];

        if (state.selectedCards.has(uuid) && state.selectedCards.size > 1) {
            const shouldFlip = !state.flippedCards.has(uuid);

            state.selectedCards.forEach((selectedUuid) => {
                if (shouldFlip) {
                    newFlipped.add(selectedUuid);
                } else {
                    newFlipped.delete(selectedUuid);
                }
                uuidsToUpdate.push(selectedUuid);
            });

            import('../db').then(({ db }) => {
                db.cards.bulkUpdate(
                    uuidsToUpdate.map(id => ({ key: id, changes: { isFlipped: shouldFlip } }))
                );
            });
        } else {
            const isCurrentlyFlipped = newFlipped.has(uuid);
            if (isCurrentlyFlipped) {
                newFlipped.delete(uuid);
            } else {
                newFlipped.add(uuid);
            }

            import('../db').then(({ db }) => {
                db.cards.update(uuid, { isFlipped: !isCurrentlyFlipped });
            });
        }

        set({ flippedCards: newFlipped });
    },

    isFlipped: (uuid) => get().flippedCards.has(uuid),

    setFlipped: (uuids, isFlipped) => {
        set((state) => {
            const newFlipped = new Set(state.flippedCards);
            uuids.forEach(uuid => {
                if (isFlipped) newFlipped.add(uuid);
                else newFlipped.delete(uuid);
            });
            return { flippedCards: newFlipped };
        });

        import('../db').then(({ db }) => {
            db.cards.bulkUpdate(
                uuids.map(id => ({ key: id, changes: { isFlipped } }))
            );
        });
    },
}));

/** Restores the flip state from the database; called at startup. */
export async function initializeFlipState() {
    const { db } = await import('../db');
    const flippedCards = await db.cards
        .filter(c => c.isFlipped === true)
        .toArray();

    const flippedSet = new Set(flippedCards.map(c => c.uuid));
    useSelectionStore.setState({ flippedCards: flippedSet });
}

