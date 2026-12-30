/**
 * Card size presets, limits, and how many cards fit a page. A project stores the size itself, always in mm;
 * a preset only names one. No store and no DOM: usable in workers.
 */
import { gameIdentity } from "@/games/descriptions";

export const MM_PER_IN = 25.4;

export type CardSizePresetId =
    | "standard" | "poker" | "japanese" | "bridge" | "american" | "european"
    | "mini-american" | "mini-european" | "mini" | "tarot" | "square" | "large-square"
    | "custom";

export type CardSizeUnit = "mm" | "in";

/**
 * How a picture of another shape is placed. "fill": covers the card, the excess is trimmed.
 * "whole": fits inside the card; the gap and any transparent corners are filled as the bleed is.
 */
export type PictureFit = "fill" | "whole";

export const PICTURE_FITS: readonly PictureFit[] = ["fill", "whole"];
export const DEFAULT_PICTURE_FIT: PictureFit = "fill";

export interface CardSize {
    widthMm: number;
    heightMm: number;
    cornerRadiusMm: number;
}

export interface CardSizePreset extends CardSize {
    id: Exclude<CardSizePresetId, "custom">;
    name: string;
    /** The unit the size is stated in; the millimetre values are exact either way */
    definedIn: CardSizeUnit;
    /** Other radii stored projects may have for this preset: they still match it and keep their own corners */
    earlierCornerRadiiMm?: readonly number[];
}

/** In the order they are offered. */
export const CARD_SIZE_PRESETS: readonly CardSizePreset[] = [
    { id: "standard", name: "Standard", widthMm: 63, heightMm: 88, cornerRadiusMm: 2.5, definedIn: "mm" },
    { id: "poker", name: "Poker", widthMm: 63.5, heightMm: 88.9, cornerRadiusMm: 3.175, definedIn: "in" },
    { id: "japanese", name: "Japanese", widthMm: 59, heightMm: 86, cornerRadiusMm: 1.5, definedIn: "mm", earlierCornerRadiiMm: [3] },
    { id: "bridge", name: "Bridge", widthMm: 57.15, heightMm: 88.9, cornerRadiusMm: 3.175, definedIn: "in" },
    { id: "american", name: "American", widthMm: 56, heightMm: 87, cornerRadiusMm: 3, definedIn: "mm" },
    { id: "european", name: "European", widthMm: 59, heightMm: 91, cornerRadiusMm: 3, definedIn: "mm" },
    { id: "mini-american", name: "Mini American", widthMm: 41, heightMm: 63, cornerRadiusMm: 3, definedIn: "mm" },
    { id: "mini-european", name: "Mini European", widthMm: 44, heightMm: 68, cornerRadiusMm: 3, definedIn: "mm" },
    { id: "mini", name: "Mini", widthMm: 44.45, heightMm: 63.5, cornerRadiusMm: 3.175, definedIn: "in" },
    { id: "tarot", name: "Tarot", widthMm: 70, heightMm: 120, cornerRadiusMm: 3, definedIn: "mm" },
    { id: "square", name: "Square", widthMm: 70, heightMm: 70, cornerRadiusMm: 3, definedIn: "mm" },
    { id: "large-square", name: "Large square", widthMm: 88.9, heightMm: 88.9, cornerRadiusMm: 3.175, definedIn: "in" },
];

export const CARD_SIZE_PRESET_IDS: readonly CardSizePresetId[] = [...CARD_SIZE_PRESETS.map((p) => p.id), "custom"];

export function isCardSizePresetId(value: unknown): value is CardSizePresetId {
    return typeof value === "string" && (CARD_SIZE_PRESET_IDS as readonly string[]).includes(value);
}

export function cardSizePreset(id: CardSizePresetId): CardSizePreset | undefined {
    return CARD_SIZE_PRESETS.find((p) => p.id === id);
}

/** The default, and the size of stored projects that record none. */
export const STANDARD_CARD_SIZE: Readonly<CardSize> = { widthMm: 63, heightMm: 88, cornerRadiusMm: 2.5 };

/** Built-in bleed of print-ready pictures: 1/8 inch on each side. */
export const BUILT_IN_BLEED_MM = 3.175;

export const CARD_SIZE_MIN_MM = 10;

/**
 * Accepts a value rounded to a thousandth of an inch (at most 0.0127 mm off) and still
 * tells Standard from Poker (0.5 x 0.9 mm apart).
 */
export const PRESET_MATCH_TOLERANCE_MM = 0.02;

export function matchPreset(widthMm: number, heightMm: number, cornerRadiusMm: number): CardSizePresetId {
    const near = (a: number, b: number) => Math.abs(a - b) <= PRESET_MATCH_TOLERANCE_MM + 1e-9;
    const hit = CARD_SIZE_PRESETS.find((p) => near(p.widthMm, widthMm) && near(p.heightMm, heightMm)
        && [p.cornerRadiusMm, ...(p.earlierCornerRadiiMm ?? [])].some((radius) => near(radius, cornerRadiusMm)));
    return hit ? hit.id : "custom";
}

export function isStandardCardSize(size: CardSize): boolean {
    return size.widthMm === STANDARD_CARD_SIZE.widthMm && size.heightMm === STANDARD_CARD_SIZE.heightMm &&
        size.cornerRadiusMm === STANDARD_CARD_SIZE.cornerRadiusMm;
}

export function sameCardSize(a: CardSize, b: CardSize): boolean {
    return a.widthMm === b.widthMm && a.heightMm === b.heightMm && a.cornerRadiusMm === b.cornerRadiusMm;
}

function mmText(v: number): string {
    return String(Math.round(v * 1000) / 1000);
}

/** Identity for caches and keys. Empty for the standard size, so stored keys without a size still match. */
export function cardSizeKey(size: CardSize): string {
    if (isStandardCardSize(size)) return "";
    return `c${mmText(size.widthMm)}x${mmText(size.heightMm)}r${mmText(size.cornerRadiusMm)}`;
}

/** Card size and picture fit as a cache key; empty for the standard size with "fill". */
export function cardGeometryKey(size: CardSize, fit: PictureFit | undefined): string {
    const key = cardSizeKey(size);
    // "+corners" tells these from stored pictures keyed "whole", whose transparent corners are not filled
    return fit === "whole" ? `${key}|whole+corners` : key;
}

/** A CSS border-radius, as a share of each side. */
export function cornerRadiusCss(size: CardSize): string {
    return `${size.cornerRadiusMm / size.widthMm * 100}% / ${size.cornerRadiusMm / size.heightMm * 100}%`;
}

/** A card's sides in CSS pixels (96 per inch). */
export function cardSizeCssPx(size: CardSize): { width: number; height: number } {
    return { width: size.widthMm * 96 / MM_PER_IN, height: size.heightMm * 96 / MM_PER_IN };
}

export interface PageSizeMm {
    widthMm: number;
    heightMm: number;
}

/**
 * The longest side of a card, bleed included. At the lowest export resolution (300 dpi) it is 11811 px,
 * 139 million pixels when square: the largest face measured to export in Chrome and Firefox.
 */
export const CARD_FACE_MAX_MM = 1000;

/** The largest card that fits a page with its bleed. Rounded down to 0.01 mm, so the limit shown can be typed back. */
export function maxCardSizeMm(page: PageSizeMm, bleedMm: number): { widthMm: number; heightMm: number } {
    const bleed = Math.max(0, Number.isFinite(bleedMm) ? bleedMm : 0);
    const side = (pageMm: number) => {
        const room = Math.min(pageMm - 2 * bleed, CARD_FACE_MAX_MM - 2 * bleed);
        return Math.max(0, Math.floor(room * 100 + 1e-6) / 100);
    };
    return { widthMm: side(page.widthMm), heightMm: side(page.heightMm) };
}

export type CardSizeProblem =
    /** Empty, not a number, or (for the corners) below zero */
    | { reason: "not-a-number"; field: "width" | "height" | "cornerRadius" }
    | { reason: "too-small"; field: "width" | "height"; minMm: number }
    | { reason: "too-wide"; maxMm: number }
    | { reason: "too-tall"; maxMm: number }
    /** Corners over half the shorter side */
    | { reason: "corners-too-large"; maxMm: number };

export function maxCornerRadiusMm(widthMm: number, heightMm: number): number {
    return Math.min(widthMm, heightMm) / 2;
}

/** The first reason a size cannot be used on a page, or null when it can. */
export function validateCardSize(
    size: { widthMm: unknown; heightMm: unknown; cornerRadiusMm: unknown },
    page: PageSizeMm,
    bleedMm: number,
): CardSizeProblem | null {
    const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
    if (!num(size.widthMm)) return { reason: "not-a-number", field: "width" };
    if (!num(size.heightMm)) return { reason: "not-a-number", field: "height" };
    if (!num(size.cornerRadiusMm) || size.cornerRadiusMm < 0) return { reason: "not-a-number", field: "cornerRadius" };
    if (size.widthMm < CARD_SIZE_MIN_MM) return { reason: "too-small", field: "width", minMm: CARD_SIZE_MIN_MM };
    if (size.heightMm < CARD_SIZE_MIN_MM) return { reason: "too-small", field: "height", minMm: CARD_SIZE_MIN_MM };
    const max = maxCardSizeMm(page, bleedMm);
    if (size.widthMm > max.widthMm + 1e-9) return { reason: "too-wide", maxMm: max.widthMm };
    if (size.heightMm > max.heightMm + 1e-9) return { reason: "too-tall", maxMm: max.heightMm };
    const maxRadius = maxCornerRadiusMm(size.widthMm, size.heightMm);
    if (size.cornerRadiusMm > maxRadius + 1e-9) return { reason: "corners-too-large", maxMm: maxRadius };
    return null;
}

/** A drawable size from untrusted values (stored project, share link, file); the standard size when they are unusable. */
export function sanitiseCardSize(size: { widthMm?: unknown; heightMm?: unknown; cornerRadiusMm?: unknown } | undefined): CardSize {
    const ok = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= CARD_SIZE_MIN_MM && v <= CARD_FACE_MAX_MM;
    if (!size || !ok(size.widthMm) || !ok(size.heightMm)) return { ...STANDARD_CARD_SIZE };
    const r = typeof size.cornerRadiusMm === "number" && Number.isFinite(size.cornerRadiusMm) ? size.cornerRadiusMm : 0;
    return {
        widthMm: size.widthMm,
        heightMm: size.heightMm,
        cornerRadiusMm: Math.max(0, Math.min(r, maxCornerRadiusMm(size.widthMm, size.heightMm))),
    };
}

export const GRID_MIN = 1;
export const GRID_MAX = 10;

export interface Grid {
    columns: number;
    rows: number;
}

/** The most columns and rows that fit a page, kept within GRID_MIN..GRID_MAX. */
export function maxGrid(page: PageSizeMm, card: Pick<CardSize, "widthMm" | "heightMm">, bleedMm: number, spacingMm: number): Grid {
    const bleed = Math.max(0, bleedMm || 0);
    const gap = Math.max(0, spacingMm || 0);
    const fit = (pageMm: number, cardMm: number) =>
        Math.max(GRID_MIN, Math.min(GRID_MAX, Math.floor((pageMm + gap) / (cardMm + 2 * bleed + gap) + 1e-9)));
    return { columns: fit(page.widthMm, card.widthMm), rows: fit(page.heightMm, card.heightMm) };
}

/**
 * The grid after the card size changes: a full grid stays full; any other shrinks only as far as needed to fit.
 * An axis that already ran past the page was the user's choice and is left alone.
 */
export function gridAfterCardSizeChange(grid: Grid, oldMax: Grid, newMax: Grid): Grid & { adjusted: boolean } {
    const wasMax = grid.columns === oldMax.columns && grid.rows === oldMax.rows;
    const axis = (count: number, before: number, after: number) => (count <= before ? Math.min(count, after) : count);
    const next = wasMax
        ? { columns: newMax.columns, rows: newMax.rows }
        : { columns: axis(grid.columns, oldMax.columns, newMax.columns), rows: axis(grid.rows, oldMax.rows, newMax.rows) };
    return { ...next, adjusted: next.columns !== grid.columns || next.rows !== grid.rows };
}

export function usualCardSize(gameId: string | undefined): Exclude<CardSizePresetId, "custom"> {
    const id = gameId ? gameIdentity(gameId).usualCardSize : undefined;
    return id && cardSizePreset(id) ? id : "standard";
}
