/**
 * Geometry of the result figure's lens. The figure is drawn to scale, where a 1 mm shift is about a pixel, so a
 * lens enlarges the corner of the card grid where the back lands furthest from the front.
 */
import { checkSheetGrid, landing, testSheetSites, type PageSize, type PrinterModel } from "@/helpers/duplex/model";

export interface Pt { x: number; y: number }

/** Below this gap the back counts as lined up: half the 0.25 mm step of the readings. */
export const ALIGNED_MM = 0.125;

const ZOOMS = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50];
/** Size of the gap as drawn in the lens, in pixels. */
const GAP_PX = { min: 10, aim: 13, max: 16 };

export interface CardCorner {
    /** The front's corner (mm) */
    front: Pt;
    /** Where the back's corner lands (mm) */
    back: Pt;
    gapMm: number;
    /** Unit vectors from the corner along the two card edges, into the card (front view) */
    inward: [Pt, Pt];
}

/** The outer corners of the front card grid. Bottom right first: it wins ties in worstCorner and has no reading badge. */
export function gridCorners(page: PageSize): Array<{ at: Pt; inward: [Pt, Pt] }> {
    const g = checkSheetGrid(page);
    const x0 = g ? g.gx : page.widthMm * 0.1;
    const y0 = g ? g.gy : page.heightMm * 0.1;
    const x1 = g ? g.gx + g.cols * 63 : page.widthMm * 0.9;
    const y1 = g ? g.gy + g.rows * 88 : page.heightMm * 0.9;
    return [
        { at: { x: x1, y: y1 }, inward: [{ x: -1, y: 0 }, { x: 0, y: -1 }] },
        { at: { x: x1, y: y0 }, inward: [{ x: -1, y: 0 }, { x: 0, y: 1 }] },
        { at: { x: x0, y: y1 }, inward: [{ x: 1, y: 0 }, { x: 0, y: -1 }] },
        { at: { x: x0, y: y0 }, inward: [{ x: 1, y: 0 }, { x: 0, y: 1 }] },
    ];
}

/** The grid corner where the back lands furthest from the front. */
export function worstCorner(model: PrinterModel, page: PageSize): CardCorner {
    let best: CardCorner | null = null;
    for (const c of gridCorners(page)) {
        const back = landing(model, page, c.at.x, c.at.y, 1);
        const gapMm = Math.hypot(back.x - c.at.x, back.y - c.at.y);
        if (!best || gapMm > best.gapMm + 1e-6) best = { front: c.at, back, gapMm, inward: c.inward };
    }
    return best!;
}

export function maxGapMm(model: PrinterModel | null, page: PageSize): number {
    return model ? worstCorner(model, page).gapMm : 0;
}

/** The zoom of ZOOMS that draws the gap closest to GAP_PX.aim; 10 when the back is lined up. */
export function lensZoom(gapMm: number, pxPerMm: number): number {
    if (gapMm < ALIGNED_MM) return 10;
    const px = (z: number) => gapMm * pxPerMm * z;
    const inRange = ZOOMS.filter((z) => px(z) >= GAP_PX.min && px(z) <= GAP_PX.max);
    const pool = inRange.length ? inRange : ZOOMS;
    return pool.reduce((a, b) => (Math.abs(px(b) - GAP_PX.aim) < Math.abs(px(a) - GAP_PX.aim) ? b : a));
}

export interface LensPlan {
    corner: CardCorner;
    /** Figure pixels per millimetre, before the zoom */
    k: number;
    zoom: number;
    aligned: boolean;
    /** In figure pixels, like `radius` and `label` */
    center: Pt;
    radius: number;
    label: { x: number; y: number; w: number; h: number };
}

const BADGE_R = 10;
const CLEAR = 6;
/** Gap between the lens and a reading badge */
const BADGE_CLEAR = 12;

function circleHitsBox(c: Pt, r: number, b: { x: number; y: number; w: number; h: number }): boolean {
    const nx = Math.max(b.x, Math.min(c.x, b.x + b.w));
    const ny = Math.max(b.y, Math.min(c.y, b.y + b.h));
    return Math.hypot(c.x - nx, c.y - ny) < r;
}

/**
 * Places the lens between the corner and the middle of the sheet, as close to the corner as possible while
 * staying inside the sheet and clear of the corner's ring and the A, B and C badges, with room for its label.
 */
export function planLens(model: PrinterModel, page: PageSize, sheetPx: number, labelChars: number): LensPlan {
    const k = sheetPx / page.widthMm;
    const W = page.widthMm * k;
    const H = page.heightMm * k;
    const corner = worstCorner(model, page);
    const aligned = corner.gapMm < ALIGNED_MM;
    const zoom = lensZoom(corner.gapMm, k);
    const radius = Math.round(Math.max(30, Math.min(46, 0.19 * Math.min(W, H))));
    const lw = Math.max(48, labelChars * 6.4 + 16);
    const lh = 20;
    const badges = testSheetSites(page).map((s) => ({ x: s.badge.x * k, y: s.badge.y * k }));
    const f = { x: corner.front.x * k, y: corner.front.y * k };
    const mid = { x: W / 2, y: H / 2 };

    const fits = (c: Pt): LensPlan["label"] | null => {
        if (c.x - radius < CLEAR || c.x + radius > W - CLEAR || c.y - radius < CLEAR || c.y + radius > H - CLEAR) return null;
        if (Math.hypot(c.x - f.x, c.y - f.y) < radius + 14) return null;
        if (badges.some((b) => Math.hypot(b.x - c.x, b.y - c.y) < radius + 3 + BADGE_R + BADGE_CLEAR)) return null;
        for (const below of [true, false]) {
            const box = { x: c.x - lw / 2, y: below ? c.y + radius + 4 : c.y - radius - 4 - lh, w: lw, h: lh };
            if (box.x < CLEAR || box.x + box.w > W - CLEAR || box.y < CLEAR || box.y + box.h > H - CLEAR) continue;
            if (badges.some((b) => circleHitsBox(b, BADGE_R + 6, box))) continue;
            if (circleHitsBox(f, 8, box)) continue;
            return box;
        }
        return null;
    };

    for (let t = 0.25; t <= 0.95; t += 0.025) {
        for (const side of [0, 1, -1, 2, -2]) {
            // Sideways offsets get around a badge on the straight line
            const dx = mid.x - f.x;
            const dy = mid.y - f.y;
            const len = Math.hypot(dx, dy) || 1;
            const c = { x: f.x + dx * t - (dy / len) * side * 18, y: f.y + dy * t + (dx / len) * side * 18 };
            const label = fits(c);
            if (label) return { corner, k, zoom, aligned, center: c, radius, label };
        }
    }
    const c = { ...mid };
    return { corner, k, zoom, aligned, center: c, radius, label: { x: c.x - lw / 2, y: c.y + radius + 4, w: lw, h: lh } };
}
