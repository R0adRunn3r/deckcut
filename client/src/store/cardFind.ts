import { create } from "zustand";

export const FIND_FLASH_MS = 1600;

interface CardFindState {
    /** The token restarts the highlight when the same card is found again */
    flash: { uuid: string; token: number } | null;
    flashCard: (uuid: string) => void;
    clearFlash: () => void;
}

let flashTimer: ReturnType<typeof setTimeout> | null = null;
let nextToken = 1;

export const useCardFindStore = create<CardFindState>((set, get) => ({
    flash: null,

    flashCard: (uuid) => {
        const token = nextToken++;
        set({ flash: { uuid, token } });
        if (flashTimer) clearTimeout(flashTimer);
        // Extra time so the fade-out finishes before the ring is removed
        flashTimer = setTimeout(() => {
            if (get().flash?.token === token) set({ flash: null });
            flashTimer = null;
        }, FIND_FLASH_MS + 200);
    },

    clearFlash: () => {
        if (flashTimer) clearTimeout(flashTimer);
        flashTimer = null;
        set({ flash: null });
    },
}));
