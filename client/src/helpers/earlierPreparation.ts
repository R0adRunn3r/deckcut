/**
 * Decides whether a stored picture without a card key (db.ts generatedCardKey) can still be used. Such records follow
 * other rules: the picture was stretched to its face whatever its shape, and its declared bleed was not checked
 * against its shape. A record is valid only when both sets of rules place the picture the same way; otherwise it must
 * be prepared again, or the page and the exports would differ.
 * The placements must match the routes in bleed.webgl.worker.ts.
 */
import type { CardOption } from "../../../shared/types";
import { CONSTANTS } from "@/constants/commonConstants";
import { bleedTrimPx, coverRect, type PictureShapeResult } from "./cardDimensions";
import { BUILT_IN_BLEED_MM, type CardSize } from "./cardSize";
import {
    cardPictureShape, declaredPictureBleed, keptBleedMm, preparedGeometryKey,
    type PictureGeometrySettings, type PreparedPictureRecord,
} from "./imageSpecs";

/** How a prepared picture sits on its face (the card plus its bleed). */
export type Placement =
    /** Covers the card, centred; the bleed is generated around it */
    | { route: "cover" }
    /** Keeps its own bleed; more is generated around it */
    | { route: "extend"; ownBleedMm: number }
    /** `trimPx` cut from each side, then laid edge to edge: cropped to the face's shape, or stretched */
    | { route: "direct"; trimPx: number; cropped: boolean }
    /** Fits inside the card */
    | { route: "whole" };

type BleedMode = "generate" | "none" | "existing";

interface PlacementInput {
    mode: BleedMode;
    targetBleedMm: number;
    /** The built-in bleed passed to the worker */
    existingBleedMm: number | undefined;
    /** Source picture, in pixels */
    width: number;
    height: number;
    card: Pick<CardSize, "widthMm" | "heightMm">;
}

/** The picture's size after a trim; untrimmed when nothing would be left. */
function trimmed(p: PlacementInput, trimMm: number, ownBleedMm: number): { trimPx: number; width: number; height: number } {
    const trimPx = trimMm > 0 ? bleedTrimPx(p.height, trimMm, ownBleedMm, p.card.heightMm) : 0;
    const width = p.width - trimPx * 2;
    const height = p.height - trimPx * 2;
    if (width <= 0 || height <= 0) return { trimPx: 0, width: p.width, height: p.height };
    return { trimPx, width, height };
}

function worthTrimming(trimMm: number): number {
    return trimMm > CONSTANTS.BLEED_TRIM_EPSILON_MM ? trimMm : 0;
}

/** The placement of a record without a card key. `hadBleed`: whether it was prepared as having built-in bleed. */
export function earlierPlacement(p: PlacementInput & { hadBleed: boolean }): Placement {
    const stretched = (trimMm: number, ownBleedMm: number): Placement =>
        ({ route: "direct", trimPx: trimmed(p, trimMm, ownBleedMm).trimPx, cropped: false });
    if (p.mode === "existing") {
        const own = p.existingBleedMm ?? BUILT_IN_BLEED_MM;
        return stretched(worthTrimming(own - p.targetBleedMm), own);
    }
    if (p.mode === "none") {
        const own = p.hadBleed && p.existingBleedMm && p.existingBleedMm > 0 ? p.existingBleedMm : 0;
        return stretched(own, own);
    }
    if (!p.hadBleed) return { route: "cover" };
    const own = p.existingBleedMm && p.existingBleedMm > 0 ? p.existingBleedMm : BUILT_IN_BLEED_MM;
    if (p.targetBleedMm > own) return { route: "extend", ownBleedMm: own };
    return stretched(worthTrimming(own - p.targetBleedMm), own);
}

/** The placement the bleed worker gives a picture. `declared`: the bleed its card declares; undefined: detected. */
export function currentPlacement(p: PlacementInput & { declared: boolean | undefined; shape: PictureShapeResult; whole: boolean }): Placement {
    if (p.whole) return { route: "whole" };
    const direct = (trimMm: number, ownBleedMm: number, faceBleedMm: number): Placement => {
        const left = trimmed(p, trimMm, ownBleedMm);
        const faceAspect = (p.card.widthMm + 2 * faceBleedMm) / (p.card.heightMm + 2 * faceBleedMm);
        return { route: "direct", trimPx: left.trimPx, cropped: coverRect(left.width, left.height, faceAspect) !== null };
    };
    if (p.mode === "existing") {
        const own = keptBleedMm(p.declared, p.shape, p.existingBleedMm);
        return direct(worthTrimming(own - p.targetBleedMm), own, p.targetBleedMm);
    }
    if (p.mode === "none") {
        const own = p.shape.hasBuiltInBleed && p.existingBleedMm && p.existingBleedMm > 0 ? p.existingBleedMm : 0;
        return direct(own, own, 0);
    }
    if (!p.shape.hasBuiltInBleed) return { route: "cover" };
    const own = p.existingBleedMm && p.existingBleedMm > 0 ? p.existingBleedMm : BUILT_IN_BLEED_MM;
    if (p.targetBleedMm > own) return { route: "extend", ownBleedMm: own };
    return direct(worthTrimming(own - p.targetBleedMm), own, p.targetBleedMm);
}

export function samePlacement(a: Placement, b: Placement): boolean {
    if (a.route === "direct" && b.route === "direct") return a.trimPx === b.trimPx && a.cropped === b.cropped;
    if (a.route === "extend" && b.route === "extend") return a.ownBleedMm === b.ownBleedMm;
    return a.route === b.route;
}

export type EarlierPictureRecord = PreparedPictureRecord & {
    generatedCardKey?: string;
    generatedBleedMode?: string;
    exportBleedWidth?: number;
};

/** Whether a picture was prepared but its record does not say for which card size. */
export function preparedBeforeCardKey(image: EarlierPictureRecord | undefined): boolean {
    return !!image && image.generatedCardKey === undefined && image.generatedHasBuiltInBleed !== undefined;
}

function isBleedMode(mode: string | undefined): mode is BleedMode {
    return mode === "generate" || mode === "none" || mode === "existing";
}

/**
 * False when a record without a card key must be prepared again. True for every other record, and for one that cannot
 * be judged because its picture's size or its bleed mode is unknown.
 */
export function earlierPreparationStands(card: CardOption, settings: PictureGeometrySettings, image?: EarlierPictureRecord): boolean {
    if (!image || !preparedBeforeCardKey(image)) return true;
    if (!image.sourceWidth || !image.sourceHeight) return true;
    if (!isBleedMode(image.generatedBleedMode) || image.exportBleedWidth === undefined) return true;
    // Another card size, or a picture shown whole: the render key comparison already rejects the record
    if (preparedGeometryKey(card, settings, image) !== "") return true;

    const hadBleed = !!image.generatedHasBuiltInBleed;
    const base = {
        mode: image.generatedBleedMode,
        targetBleedMm: image.exportBleedWidth,
        width: image.sourceWidth,
        height: image.sourceHeight,
        card: { widthMm: settings.cardWidthMm, heightMm: settings.cardHeightMm },
    };
    // The amount such a record was prepared with
    const earlierExistingMm = card.existingBleedMm ?? (hadBleed ? (settings.withBleedSourceAmount || BUILT_IN_BLEED_MM) : 0);
    const now = declaredPictureBleed(card, settings, image);
    return samePlacement(
        earlierPlacement({ ...base, existingBleedMm: earlierExistingMm, hadBleed }),
        currentPlacement({
            ...base, existingBleedMm: now.existingBleedMm, declared: now.declared,
            shape: cardPictureShape(card, settings, image), whole: false,
        }),
    );
}
