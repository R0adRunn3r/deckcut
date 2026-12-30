/**
 * Generated bleed fills, and the geometry the shaders implement (duplicated here so it can be unit-tested).
 * - extend: nearest opaque pixel of the picture (jump flood). The default.
 * - mirror: the picture reflected across its edge; falls back to extend over rounded corners and transparent pixels.
 * - mirror-soft: mirror with a blur that grows outwards, sized in mm so it looks the same at every resolution.
 * - solid: the card's colour, else the project's fixed colour, else the border's dominant colour.
 * The edge is the cut line, or the outer edge of the built-in bleed when the picture has one.
 * Rounded-corner zones inside the cut are always filled as extend.
 */
import type { BleedFill, CardOption } from "../../../shared/types";
import {
    cardPictureShape, getEffectiveBleedMode, getEffectiveExistingBleedMm, preparedGeometryKey, shownWhole,
    type GlobalSettings, type PictureGeometrySettings, type PreparedPictureRecord,
} from "./imageSpecs";

export type { BleedFill } from "../../../shared/types";

export const BLEED_FILLS: readonly BleedFill[] = ["extend", "mirror", "mirror-soft", "solid"];

/** "border": each card's own border colour; "fixed": one colour for all. */
export type BleedSolidMode = "border" | "fixed";

export interface BleedFillSettings {
    bleedFill: BleedFill;
    bleedSolidMode: BleedSolidMode;
    /** "#rrggbb", used when bleedSolidMode is "fixed" */
    bleedSolidColor: string;
}

export const DEFAULT_BLEED_FILL: BleedFillSettings = {
    bleedFill: "extend",
    bleedSolidMode: "border",
    bleedSolidColor: "#000000",
};

/** Where a solid colour comes from, in order of precedence. */
export type SolidColorSource = "card" | "project" | "border";

export interface ResolvedBleedFill {
    type: BleedFill;
    /** Solid only: "#rrggbb", or null when the colour is measured from the card's border */
    color: string | null;
    /** Solid only */
    colorSource: SolidColorSource | null;
    /**
     * False for a colour the user chose, which must print exactly. True otherwise: a border
     * colour is darkened like the border itself, so the two match at the cut.
     */
    darkenBleed: boolean;
    /** Identity for caches and face keys: "extend", "mirror", "mirror-soft", "solid:#rrggbb" or "solid:border" */
    key: string;
}

/** Normalised "#rrggbb" (lower case), or null when the text is not a colour. */
export function normaliseHexColor(value: string | null | undefined): string | null {
    if (!value) return null;
    const v = value.trim().toLowerCase();
    const short = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v);
    if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
    const long = /^#?([0-9a-f]{6})$/.exec(v);
    return long ? `#${long[1]}` : null;
}

export function hexToRgb255(hex: string): [number, number, number] {
    const h = normaliseHexColor(hex) ?? "#000000";
    return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}

export function rgb255ToHex(rgb: readonly number[]): string {
    return `#${rgb.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`;
}

export function isBleedFill(value: unknown): value is BleedFill {
    return typeof value === "string" && (BLEED_FILLS as readonly string[]).includes(value);
}

export function resolveBleedFill(
    card: Pick<CardOption, "bleedFill" | "bleedFillColor"> | undefined,
    project: Partial<BleedFillSettings> | undefined,
): ResolvedBleedFill {
    const type = isBleedFill(card?.bleedFill) ? card!.bleedFill! : isBleedFill(project?.bleedFill) ? project!.bleedFill! : "extend";
    if (type !== "solid") return { type, color: null, colorSource: null, key: type, darkenBleed: true };
    const own = normaliseHexColor(card?.bleedFillColor);
    if (own) return { type, color: own, colorSource: "card", key: `solid:${own}`, darkenBleed: false };
    const fixed = project?.bleedSolidMode === "fixed" ? normaliseHexColor(project.bleedSolidColor) : null;
    if (fixed) return { type, color: fixed, colorSource: "project", key: `solid:${fixed}`, darkenBleed: false };
    return { type, color: null, colorSource: "border", key: "solid:border", darkenBleed: true };
}

export function generatedBleedWidthMm(targetBleedMm: number, builtInBleedMm: number): number {
    return Math.max(0, targetBleedMm - Math.max(0, builtInBleedMm));
}

/**
 * Width (mm, in from the image's outer edge) of the bleed that is exactly a colour the user chose, which darkening
 * must leave alone. Zero when the colour is not chosen or the bleed is not generated.
 * Must decide as the export does (helpers/pdf/cardRender.ts).
 */
export function exactBleedBandMm(
    card: CardOption,
    cellBleedMm: number,
    s: Partial<BleedFillSettings> & Pick<GlobalSettings, "withBleedSourceAmount" | "withBleedTargetMode" | "noBleedTargetMode"> & Partial<PictureGeometrySettings>,
    picture?: PreparedPictureRecord,
): number {
    if (resolveBleedFill(card, s).darkenBleed) return 0;
    if (getEffectiveBleedMode(card, s) !== "generate") return 0;
    // Without the card size the shape cannot be checked, so the card's own flag decides
    const shape = s.cardWidthMm !== undefined && s.cardHeightMm !== undefined && s.cardCornerRadiusMm !== undefined
        ? cardPictureShape(card, { ...s, cardWidthMm: s.cardWidthMm, cardHeightMm: s.cardHeightMm, cardCornerRadiusMm: s.cardCornerRadiusMm }, picture)
        : null;
    const carriesBleed = shape ? shape.hasBuiltInBleed : !!card.hasBuiltInBleed;
    const builtIn = carriesBleed ? getEffectiveExistingBleedMm({ ...card, hasBuiltInBleed: true }, s) ?? 0 : 0;
    return generatedBleedWidthMm(cellBleedMm, builtIn);
}

/**
 * exactBleedBandMm per axis, plus the gap beside a picture shown whole, which is generated fill like the bleed.
 * That gap is on one axis only, so the two edges together are exactly the part outside the picture.
 */
export function exactFillEdgesMm(
    card: CardOption,
    cellBleedMm: number,
    s: Partial<BleedFillSettings> & Pick<GlobalSettings, "withBleedSourceAmount" | "withBleedTargetMode" | "noBleedTargetMode"> & Partial<PictureGeometrySettings>,
    picture?: PreparedPictureRecord,
): { x: number; y: number } {
    if (resolveBleedFill(card, s).darkenBleed) return { x: 0, y: 0 };
    const gap = wholePictureGapMm(card, s, picture);
    if (gap) {
        // Without bleed the gap is blank paper
        if (!(cellBleedMm > 0)) return { x: 0, y: 0 };
        return { x: cellBleedMm + gap.x, y: cellBleedMm + gap.y };
    }
    const band = exactBleedBandMm(card, cellBleedMm, s, picture);
    return { x: band, y: band };
}

/** The gap (mm) on each side of a picture shown whole inside the card; null when the picture is not shown whole. */
export function wholePictureGapMm(
    card: CardOption,
    s: Pick<GlobalSettings, "withBleedSourceAmount"> & Partial<PictureGeometrySettings>,
    picture?: PreparedPictureRecord,
): { x: number; y: number } | null {
    if (s.pictureFit !== "whole" || s.cardWidthMm === undefined || s.cardHeightMm === undefined || s.cardCornerRadiusMm === undefined) return null;
    const w = picture?.sourceWidth, h = picture?.sourceHeight;
    if (!w || !h) return null;
    const geometry = { ...s, cardWidthMm: s.cardWidthMm, cardHeightMm: s.cardHeightMm, cardCornerRadiusMm: s.cardCornerRadiusMm };
    if (!shownWhole(card, cardPictureShape(card, geometry, picture).shape, s.pictureFit)) return null;
    const mmPerPixel = Math.min(s.cardWidthMm / w, s.cardHeightMm / h);
    return { x: Math.max(0, (s.cardWidthMm - w * mmPerPixel) / 2), y: Math.max(0, (s.cardHeightMm - h * mmPerPixel) / 2) };
}

export function preparedFillKey(image: { generatedBleedFill?: string } | undefined): string {
    return image?.generatedBleedFill ?? "extend";
}

/**
 * What a rendered picture depends on beyond its bleed width: fill, resample filter, card size and picture fit.
 * Default values add nothing to the key, so stored images that record none of them still match.
 */
export function renderKeyOf(fillKey: string, resample: string | undefined, geometryKey: string = ""): string {
    const key = !resample || resample === "bilinear" ? fillKey : `${fillKey}|${resample}`;
    return geometryKey ? `${key}|${geometryKey}` : key;
}

/** The render key an image was prepared with; compared with expectedRenderKey. */
export function preparedRenderKey(image: { generatedBleedFill?: string; generatedResample?: string; generatedCardKey?: string } | undefined): string {
    return renderKeyOf(preparedFillKey(image), image?.generatedResample, image?.generatedCardKey ?? "");
}

/** The render key a card's prepared picture must have under the project's settings. */
export function expectedRenderKey(
    card: CardOption,
    settings: Partial<BleedFillSettings> & PictureGeometrySettings & { resampleFilter?: string },
    image?: PreparedPictureRecord,
): string {
    return renderKeyOf(resolveBleedFill(card, settings).key, settings.resampleFilter, preparedGeometryKey(card, settings, image));
}

// Geometry shared with the shaders: keep in sync with FS_FINAL in helpers/webgl/shaders.ts

/** How much wider than the card's corner radius the rounded-corner zone is (mm). */
export const CORNER_ZONE_MARGIN_MM = 2;

/**
 * Size (mm) of the corner zones the bleed generator takes no colour from: 4.5 mm on a standard card, 0 for square corners.
 * At most half the shorter side, where the four zones meet (a round token).
 */
export function cornerZoneMm(cornerRadiusMm: number, boxWidthMm: number, boxHeightMm: number): number {
    if (!(cornerRadiusMm > 0)) return 0;
    return Math.max(0, Math.min(cornerRadiusMm + CORNER_ZONE_MARGIN_MM, boxWidthMm / 2, boxHeightMm / 2));
}

/** cornerZoneMm in whole pixels. */
export function cornerZonePx(cornerRadiusMm: number, boxWidthPx: number, boxHeightPx: number, dpi: number): number {
    if (!(cornerRadiusMm > 0)) return 0;
    return Math.max(0, Math.min(Math.round(((cornerRadiusMm + CORNER_ZONE_MARGIN_MM) / 25.4) * dpi), Math.floor(Math.min(boxWidthPx, boxHeightPx) / 2)));
}
/** Width of the blend between a mirrored pixel and its extend fallback (mm). */
export const MIRROR_BLEND_MM = 0.5;
/** mirror-soft: blur radius = BLUR_GROWTH x distance outside the edge, at most BLUR_MAX_MM. */
export const SOFT_BLUR_GROWTH = 0.6;
export const SOFT_BLUR_MAX_MM = 1.5;

/** Blur radius of mirror-soft at a distance outside the picture's edge (both mm). */
export function softBlurRadiusMm(distanceMm: number): number {
    return Math.min(SOFT_BLUR_GROWTH * Math.max(0, distanceMm), SOFT_BLUR_MAX_MM);
}

/** Reflects a point outside the box [0, w] x [0, h] back into it; points inside are unchanged. */
export function reflectIntoBox(x: number, y: number, w: number, h: number): { x: number; y: number } {
    const r = (v: number, size: number) => {
        let m = v < 0 ? -v : v > size ? 2 * size - v : v;
        // Further out than the box is wide (a gap beside a picture shown whole): reflect repeatedly
        if (m < 0 || m > size) m = size > 0 ? size - Math.abs(((v % (2 * size)) + 2 * size) % (2 * size) - size) : 0;
        return m;
    };
    return { x: r(x, w), y: r(y, h) };
}

export function distanceOutside(x: number, y: number, w: number, h: number): number {
    const dx = x < 0 ? -x : x > w ? x - w : 0;
    const dy = y < 0 ? -y : y > h ? y - h : 0;
    return Math.hypot(dx, dy);
}

/** How far a point is inside the rounded shape of radius r: negative outside its arc, Infinity away from the corners. */
export function insideRoundedBy(x: number, y: number, w: number, h: number, r: number): number {
    const inCornerX = x < r || x > w - r;
    const inCornerY = y < r || y > h - r;
    if (!inCornerX || !inCornerY) return Infinity;
    const cx = x < r ? r : w - r;
    const cy = y < r ? r : h - r;
    return r - Math.hypot(x - cx, y - cy);
}

/** Share (0..1) of the mirrored colour at a reflected point; the rest is the extend fallback. */
export function mirrorWeight(insideBy: number, alpha: number, blend: number): number {
    const t = Math.max(0, Math.min(1, insideBy / Math.max(1e-6, blend)));
    const ramp = t * t * (3 - 2 * t);
    return ramp * Math.max(0, Math.min(1, alpha));
}
