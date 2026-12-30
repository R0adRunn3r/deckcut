import type { CardOption } from "@/types";
import { getCardTargetBleed, type SourceTypeSettings } from "@/helpers/layout";
import { CONSTANTS } from "@/constants/commonConstants";
import type { Store as SettingsState } from "@/store/settings";

/** Bleed that hides a back landing slightly off; also the app's default. */
export const ADVISED_BLEED_MM = 1;

export interface BleedAdvice {
    /** off: at least one card has no bleed; low: the smallest bleed is under ADVISED_BLEED_MM */
    kind: "off" | "low";
    /** The smallest bleed of any printed card, in millimetres */
    mm: number;
    /** True when other cards print with more */
    some: boolean;
}

export type BleedSettings = Pick<SettingsState,
    "bleedEdge" | "bleedEdgeWidth" | "bleedEdgeUnit" | "withBleedTargetMode" | "withBleedTargetAmount" | "noBleedTargetMode" | "noBleedTargetAmount">;

/**
 * Null when every printed card has at least ADVISED_BLEED_MM. Backs count only with `ownBacks`.
 * An empty project is judged as one card without built-in bleed.
 */
export function bleedAdvice(cards: CardOption[], s: BleedSettings, ownBacks: boolean): BleedAdvice | null {
    const widthMm = s.bleedEdgeUnit === "in" ? s.bleedEdgeWidth * CONSTANTS.MM_PER_IN : s.bleedEdgeWidth;
    const sources: SourceTypeSettings = {
        withBleedTargetMode: s.withBleedTargetMode,
        withBleedTargetAmount: s.withBleedTargetAmount,
        noBleedTargetMode: s.noBleedTargetMode,
        noBleedTargetAmount: s.noBleedTargetAmount,
    };
    const printed = cards.filter((c) => !c.linkedFrontId || ownBacks);
    const sample = printed.length > 0 ? printed : [{ uuid: "", name: "", order: 0, isUserUpload: false, hasBuiltInBleed: false } as CardOption];
    let min = Infinity;
    let max = -Infinity;
    for (const c of sample) {
        // Must match imageBleedMm in the export
        const mm = s.bleedEdge ? getCardTargetBleed(c, sources, widthMm) : 0;
        min = Math.min(min, mm);
        max = Math.max(max, mm);
    }
    if (min >= ADVISED_BLEED_MM - 1e-6) return null;
    return { kind: min <= 1e-6 ? "off" : "low", mm: min, some: max - min > 1e-6 };
}
