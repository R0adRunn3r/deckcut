/**
 * Compares a picture's aspect ratio with the card's, W / H, and with the card plus built-in bleed b, (W + 2b) / (H + 2b).
 * On the standard 63 x 88 mm card these are 0.71591 and 0.73503, 2.67 % apart. Relative differences measured there:
 * - catalogue scans (745 x 1040, 672 x 936, 488 x 680): 0.06 % to 0.29 % from the card;
 * - print-ready files (816 x 1110, 822 x 1122): 0.014 % to 0.33 % from the bleed shape;
 * - the nearest other preset, 59 x 86 mm: 4.2 % from the card.
 */
import { BUILT_IN_BLEED_MM, type CardSize } from "./cardSize";

/** Beyond this difference a picture is "another shape". Allows a crop a few pixels off, but not the next card size (4.2 %). */
export const SHAPE_TOLERANCE = 0.02;

/** Up to this difference a picture is stretched edge to edge; beyond it, it is cropped to the box instead. */
export const SHAPE_EXACT = 0.005;

/**
 * Built-in bleed is detected only within this difference of the bleed shape. Tighter than SHAPE_TOLERANCE because
 * some pictures without bleed fall between the two shapes (600 x 825 is 1.05 % from the bleed shape), and a wrong
 * detection cuts their edges away.
 */
export const SHAPE_BLEED_AUTO = 0.0075;

/** Near-square cards: when the two shapes are closer than this, bleed cannot be detected and none is assumed. */
export const SHAPE_AMBIGUOUS = 0.005;

export type PictureShape = "card" | "card-with-bleed" | "other";

export interface PictureShapeResult {
    shape: PictureShape;
    /** Always false for another shape, whatever the card declares */
    hasBuiltInBleed: boolean;
    /** Relative difference from the shape it was compared with (the nearer one when both were) */
    deviation: number;
    /** Within SHAPE_EXACT */
    exact: boolean;
}

export function aspectDeviation(aspect: number, candidate: number): number {
    return Math.abs(aspect - candidate) / candidate;
}

export function cardAspects(card: Pick<CardSize, "widthMm" | "heightMm">, bleedMm: number = BUILT_IN_BLEED_MM): { card: number; withBleed: number } {
    const b = Math.max(0, bleedMm);
    return { card: card.widthMm / card.heightMm, withBleed: (card.widthMm + 2 * b) / (card.heightMm + 2 * b) };
}

/**
 * The shape of a picture on a card. A picture of unknown size (0) is the shape it declares.
 * @param declared whether the source or the user says bleed is built in; undefined: detect it
 * @param builtInBleedMm the bleed such a picture carries on each side
 */
export function classifyPicture(
    width: number | undefined,
    height: number | undefined,
    card: Pick<CardSize, "widthMm" | "heightMm">,
    declared: boolean | undefined,
    builtInBleedMm: number = BUILT_IN_BLEED_MM,
): PictureShapeResult {
    if (!width || !height || !(width > 0) || !(height > 0)) {
        return { shape: declared ? "card-with-bleed" : "card", hasBuiltInBleed: !!declared, deviation: 0, exact: true };
    }
    const aspect = width / height;
    const candidates = cardAspects(card, builtInBleedMm);
    const dCard = aspectDeviation(aspect, candidates.card);
    const dBleed = aspectDeviation(aspect, candidates.withBleed);
    let withBleed: boolean;
    if (declared !== undefined) withBleed = declared;
    else if (aspectDeviation(candidates.withBleed, candidates.card) <= SHAPE_AMBIGUOUS) withBleed = false;
    else withBleed = dBleed <= SHAPE_BLEED_AUTO && dBleed < dCard;
    // Declared "with bleed" but shaped like the card (some library card backs are): it has none
    if (declared === true && dBleed > SHAPE_TOLERANCE && dCard <= SHAPE_TOLERANCE) withBleed = false;
    const deviation = withBleed ? dBleed : dCard;
    if (deviation > SHAPE_TOLERANCE) {
        return { shape: "other", hasBuiltInBleed: false, deviation: declared === false ? deviation : Math.min(dCard, dBleed), exact: false };
    }
    return { shape: withBleed ? "card-with-bleed" : "card", hasBuiltInBleed: withBleed, deviation, exact: deviation <= SHAPE_EXACT };
}

export function detectBleed(width: number, height: number, card: Pick<CardSize, "widthMm" | "heightMm">): boolean {
    return classifyPicture(width, height, card, undefined).hasBuiltInBleed;
}

/** The centred crop of a picture to an aspect ratio, in whole pixels; null when it is within SHAPE_EXACT already. */
export function coverRect(width: number, height: number, aspect: number): { x: number; y: number; width: number; height: number } | null {
    if (!(width > 0) || !(height > 0) || !(aspect > 0)) return null;
    if (aspectDeviation(width / height, aspect) <= SHAPE_EXACT) return null;
    if (width / height > aspect) {
        const w = Math.max(1, Math.min(width, Math.round(height * aspect)));
        return { x: Math.floor((width - w) / 2), y: 0, width: w, height };
    }
    const h = Math.max(1, Math.min(height, Math.round(width / aspect)));
    return { x: 0, y: Math.floor((height - h) / 2), width, height: h };
}

/** `trimMm` in pixels, for a picture `height` pixels tall that shows the card plus `ownBleedMm` on each side. */
export function bleedTrimPx(height: number, trimMm: number, ownBleedMm: number, cardHeightMm: number): number {
    const pxPerMm = height / (cardHeightMm + ownBleedMm * 2);
    return Math.round(trimMm * pxPerMm);
}

export interface PictureRecord {
    /** Pixels, when known */
    sourceWidth?: number;
    sourceHeight?: number;
}
