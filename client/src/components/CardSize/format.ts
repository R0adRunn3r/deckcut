/**
 * Formatting and parsing of card sizes. The project always stores millimetres;
 * the unit only affects how numbers are shown and typed.
 */
import {
    CARD_SIZE_MIN_MM, MM_PER_IN, cardSizePreset, matchPreset, maxCardSizeMm, validateCardSize,
    type CardSize, type CardSizePreset, type CardSizeProblem, type CardSizeUnit, type PageSizeMm,
} from "@/helpers/cardSize";
import { cardSizeStrings as S } from "./strings";

export type CardSizeField = "width" | "height" | "cornerRadius";
export const CARD_SIZE_FIELDS: readonly CardSizeField[] = ["width", "height", "cornerRadius"];

export type FieldTexts = Record<CardSizeField, string>;

const MM_KEY = { width: "widthMm", height: "heightMm", cornerRadius: "cornerRadiusMm" } as const;

const inUnit = (mm: number, unit: CardSizeUnit) => (unit === "in" ? mm / MM_PER_IN : mm);

/** At most three decimals, no trailing zeros ("63", "2.5", "0.125"). */
export function lengthText(mm: number, unit: CardSizeUnit): string {
    const v = Math.round(inUnit(mm, unit) * 1000) / 1000;
    return String(v === 0 ? 0 : v);
}

/**
 * A maximum that stays valid when typed back: exact with up to three decimals ("1.125"),
 * otherwise rounded down to two ("8.42").
 */
export function limitText(mm: number, unit: CardSizeUnit): string {
    const v = inUnit(mm, unit);
    const thousandths = v * 1000;
    if (Math.abs(thousandths - Math.round(thousandths)) < 1e-6) return String(Math.round(thousandths) / 1000);
    return String(Math.floor(v * 100 + 1e-9) / 100);
}

/** "10 mm" or "0.4 in"; inches are rounded up so the text is never below the limit. */
export function minSideText(unit: CardSizeUnit): string {
    return unit === "in" ? `${Math.ceil(CARD_SIZE_MIN_MM / MM_PER_IN * 10) / 10} in` : `${CARD_SIZE_MIN_MM} mm`;
}

/** "63 × 88 mm", "2.5 × 3.5 in" */
export function sizeText(size: Pick<CardSize, "widthMm" | "heightMm">, unit: CardSizeUnit): string {
    return `${lengthText(size.widthMm, unit)} × ${lengthText(size.heightMm, unit)} ${unit}`;
}

/** "Standard (63 × 88 mm)", "Poker (2.5 × 3.5 in)" */
export function presetLabel(preset: CardSizePreset): string {
    return `${preset.name} (${sizeText(preset, preset.definedIn)})`;
}

/** The unit a size is shown in: its preset's, or `customUnit` for a custom size. */
export function sizeUnit(size: CardSize, customUnit: CardSizeUnit): CardSizeUnit {
    const id = matchPreset(size.widthMm, size.heightMm, size.cornerRadiusMm);
    return id === "custom" ? customUnit : cardSizePreset(id)!.definedIn;
}

export function sizeTexts(size: CardSize, unit: CardSizeUnit): FieldTexts {
    return {
        width: lengthText(size.widthMm, unit),
        height: lengthText(size.heightMm, unit),
        cornerRadius: lengthText(size.cornerRadiusMm, unit),
    };
}

/**
 * A typed length in millimetres, or null when it is not a plain number. A comma is read as a dot.
 * Inches are rounded to 0.0001 mm, so 2.5 in is exactly 63.5 mm.
 */
export function parseLength(text: string, unit: CardSizeUnit): number | null {
    const t = text.trim().replace(",", ".");
    if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
    const v = Number(t);
    if (!Number.isFinite(v)) return null;
    return unit === "in" ? Math.round(v * MM_PER_IN * 1e4) / 1e4 : v;
}

/**
 * The typed size in millimetres, NaN where a field is not a number. Fields show rounded values,
 * so an untouched field keeps the exact stored length.
 */
export function textsToSize(texts: FieldTexts, unit: CardSizeUnit, stored: CardSize): CardSize {
    const read = (field: CardSizeField) => {
        const storedMm = stored[MM_KEY[field]];
        if (texts[field].trim() === lengthText(storedMm, unit)) return storedMm;
        return parseLength(texts[field], unit) ?? NaN;
    };
    return { widthMm: read("width"), heightMm: read("height"), cornerRadiusMm: read("cornerRadius") };
}

export function evaluateTexts(texts: FieldTexts, unit: CardSizeUnit, stored: CardSize, page: PageSizeMm, bleedMm: number): { size: CardSize; problem: CardSizeProblem | null } {
    const size = textsToSize(texts, unit, stored);
    return { size, problem: validateCardSize(size, page, bleedMm) };
}

/**
 * The fields' texts in another unit. An untouched field is converted from the stored millimetres,
 * so rounding does not accumulate; text that is not a number is left as typed.
 */
export function convertTexts(texts: FieldTexts, from: CardSizeUnit, to: CardSizeUnit, stored: CardSize): FieldTexts {
    const convert = (field: CardSizeField) => {
        const storedMm = stored[MM_KEY[field]];
        if (texts[field].trim() === lengthText(storedMm, from)) return lengthText(storedMm, to);
        const mm = parseLength(texts[field], from);
        return mm === null ? texts[field] : lengthText(mm, to);
    };
    return { width: convert("width"), height: convert("height"), cornerRadius: convert("cornerRadius") };
}

export function problemField(problem: CardSizeProblem): CardSizeField {
    switch (problem.reason) {
        case "not-a-number":
        case "too-small":
            return problem.field;
        case "too-wide":
            return "width";
        case "too-tall":
            return "height";
        case "corners-too-large":
            return "cornerRadius";
    }
}

/** The page's name in limits and errors: "Letter", "A4", or "this page" for a custom size. */
export function pageName(pageSizePreset: string): string {
    return pageSizePreset === "Custom" ? S.thisPage : pageSizePreset;
}

export interface ProblemContext {
    /** From `pageName` */
    page: string;
    /** 0 when bleed is off */
    bleedMm: number;
    /** The problem is with the size in use, not with a typed or chosen one: the text says the cards do not fit. */
    inUse?: boolean;
}

export function problemText(problem: CardSizeProblem, unit: CardSizeUnit, { page, bleedMm, inUse = false }: ProblemContext): string {
    const limit = (mm: number) => `${limitText(mm, unit)} ${unit}`;
    const bleed = bleedMm > 0;
    switch (problem.reason) {
        case "not-a-number":
            return S.errors.notANumber(unit);
        case "too-small":
            return S.errors.tooSmall(minSideText(unit));
        case "too-wide":
            return (inUse ? S.errors.inUseTooWide : S.errors.tooWide)(page, limit(problem.maxMm), bleed);
        case "too-tall":
            return (inUse ? S.errors.inUseTooTall : S.errors.tooTall)(page, limit(problem.maxMm), bleed);
        case "corners-too-large":
            return S.errors.corners(limit(problem.maxMm));
    }
}

export function limitsText(page: PageSizeMm, bleedMm: number, unit: CardSizeUnit, pageLabel: string): string {
    const max = maxCardSizeMm(page, bleedMm);
    return S.limits(minSideText(unit), limitText(max.widthMm, unit), limitText(max.heightMm, unit), unit, pageLabel, bleedMm > 0);
}

/** Minimum and steps of the fields' arrows, in the given unit. */
export function fieldSteps(unit: CardSizeUnit): { sideMin: number; side: number; corner: number } {
    return unit === "in" ? { sideMin: 0.4, side: 0.125, corner: 0.025 } : { sideMin: CARD_SIZE_MIN_MM, side: 1, corner: 0.5 };
}
