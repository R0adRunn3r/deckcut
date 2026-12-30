/**
 * What a game change did to the card size, for the notice that offers to take it back.
 * In memory only. Shown while the settings are still as the change left them, so undo hides it and redo shows it again.
 */
import { create } from "zustand";
import type { CardSize, CardSizePresetId, CardSizeProblem, Grid } from "@/helpers/cardSize";

export type GameChangeNotice =
    /** The size changed to the new game's usual size */
    | {
        kind: "size-changed";
        /** The new game */
        game: string;
        size: CardSize;
        /** Restored by "Keep" */
        previous: CardSize & { preset: CardSizePresetId; columns: number; rows: number; gridAdjustedForCardSize: Grid | null };
    }
    /** The new game's usual size does not fit the page and bleed, so the size was kept */
    | {
        kind: "does-not-fit";
        game: string;
        /** The current size */
        size: CardSize;
        /** The usual size that does not fit */
        wanted: Exclude<CardSizePresetId, "custom">;
        problem: CardSizeProblem;
    };

interface GameChangeNoticeState {
    notice: GameChangeNotice | null;
    show: (notice: GameChangeNotice | null) => void;
    dismiss: () => void;
}

export const useGameChangeNoticeStore = create<GameChangeNoticeState>((set) => ({
    notice: null,
    show: (notice) => set({ notice }),
    dismiss: () => set({ notice: null }),
}));

export function noticeStillHolds(
    notice: GameChangeNotice | null,
    settings: { activeTcg: string; cardWidthMm: number; cardHeightMm: number; cardCornerRadiusMm: number },
): notice is GameChangeNotice {
    return !!notice
        && notice.game === settings.activeTcg
        && notice.size.widthMm === settings.cardWidthMm
        && notice.size.heightMm === settings.cardHeightMm
        && notice.size.cornerRadiusMm === settings.cardCornerRadiusMm;
}
