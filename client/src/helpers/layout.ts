import type { CardOption } from "../../../shared/types";
import type { CardSize } from "./cardSize";

export type CardLayoutInfo = {
    cardWidthMm: number;
    cardHeightMm: number;
    bleedMm: number;
};

export type SourceTypeSettings = {
    withBleedTargetMode: 'global' | 'manual' | 'none';
    withBleedTargetAmount: number;
    noBleedTargetMode: 'global' | 'manual' | 'none';
    noBleedTargetAmount: number;
};

/** The card's bleed in mm: its own override, else the setting for its kind of picture, else the global width. */
export function getCardTargetBleed(
    card: CardOption,
    sourceSettings: SourceTypeSettings,
    globalBleedWidth: number,
): number {
    if (card.bleedMode) {
        if (card.bleedMode === 'none') return 0;
        if (card.bleedMode === 'generate') {
            return card.generateBleedMm ?? globalBleedWidth;
        }
        // Legacy mode
        if (card.bleedMode === 'existing' && card.existingBleedMm !== undefined) {
            return card.existingBleedMm;
        }
    }

    if (card.hasBuiltInBleed) {
        switch (sourceSettings.withBleedTargetMode) {
            case 'none': return 0;
            case 'manual': return sourceSettings.withBleedTargetAmount;
            case 'global': return globalBleedWidth;
            default: return globalBleedWidth;
        }
    } else {
        switch (sourceSettings.noBleedTargetMode) {
            case 'none': return 0;
            case 'manual': return sourceSettings.noBleedTargetAmount;
            case 'global': return globalBleedWidth;
            default: return globalBleedWidth;
        }
    }
}

export function computeCardLayouts(
    pageCards: CardOption[],
    sourceSettings: SourceTypeSettings,
    globalBleedWidth: number,
    cardSize: Pick<CardSize, "widthMm" | "heightMm">,
): CardLayoutInfo[] {
    return pageCards.map((card) => {
        const bleedMm = getCardTargetBleed(card, sourceSettings, globalBleedWidth);
        return {
            cardWidthMm: cardSize.widthMm + bleedMm * 2,
            cardHeightMm: cardSize.heightMm + bleedMm * 2,
            bleedMm,
        };
    });
}

export type GridDimensions = {
    colWidthsMm: number[];
    rowHeightsMm: number[];
    totalGridWidthMm: number;
    totalGridHeightMm: number;
};

export function computeGridDimensions(
    layouts: CardLayoutInfo[],
    columns: number,
    rows: number,
    cardSize: Pick<CardSize, "widthMm" | "heightMm">,
    cardSpacingMm: number = 0
): GridDimensions {
    // Without bleed, so that empty slots do not take the global bleed (as in the page view)
    const startWidth = cardSize.widthMm;
    const startHeight = cardSize.heightMm;

    const colWidthsMm: number[] = Array(columns).fill(startWidth);
    layouts.forEach((layout, idx) => {
        const col = idx % columns;
        colWidthsMm[col] = Math.max(colWidthsMm[col], layout.cardWidthMm);
    });

    const rowHeightsMm: number[] = Array(rows).fill(startHeight);
    layouts.forEach((layout, idx) => {
        const row = Math.floor(idx / columns);
        if (row < rows) {
            rowHeightsMm[row] = Math.max(rowHeightsMm[row], layout.cardHeightMm);
        }
    });

    const totalGridWidthMm = colWidthsMm.reduce((sum, w) => sum + w, 0) + Math.max(0, columns - 1) * cardSpacingMm;
    const totalGridHeightMm = rowHeightsMm.reduce((sum, h) => sum + h, 0) + Math.max(0, rows - 1) * cardSpacingMm;

    return { colWidthsMm, rowHeightsMm, totalGridWidthMm, totalGridHeightMm };
}

export function chunkCards<T>(cards: T[], size: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < cards.length; i += size) {
        chunks.push(cards.slice(i, i + size));
    }
    return chunks;
}
