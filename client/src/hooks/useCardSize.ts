import { useMemo } from "react";
import { useSettingsStore } from "@/store/settings";
import type { CardSize } from "@/helpers/cardSize";

/** The project's card size in millimetres; a new object only when a value changes. */
export function useCardSize(): CardSize {
    const widthMm = useSettingsStore((s) => s.cardWidthMm);
    const heightMm = useSettingsStore((s) => s.cardHeightMm);
    const cornerRadiusMm = useSettingsStore((s) => s.cardCornerRadiusMm);
    return useMemo(() => ({ widthMm, heightMm, cornerRadiusMm }), [widthMm, heightMm, cornerRadiusMm]);
}

/** A CSS aspect-ratio value ("63 / 88" for the standard card). */
export function cardAspectRatioCss(card: Pick<CardSize, "widthMm" | "heightMm">): string {
    return `${card.widthMm} / ${card.heightMm}`;
}
