/**
 * The dominant colour of a card's border, for the solid bleed fill.
 * The ring just inside the cut is split into colour groups and the largest wins: a mean would give a colour
 * that is nowhere on the card. Rounded-corner zones and transparent pixels are left out.
 */
import { cornerZoneMm, rgb255ToHex } from "./bleedFill";
import type { CardSize } from "./cardSize";

export interface BorderColorGroup {
    /** "#rrggbb", the mean of the group's pixels */
    color: string;
    /** Share of the measured ring (0..1) */
    share: number;
}

export interface BorderColorResult {
    /** The largest group's colour, "#rrggbb" */
    color: string;
    rgb: [number, number, number];
    /** Share of the ring that colour covers (0..1) */
    coverage: number;
    /** True for a framed card, false for full art */
    dominant: boolean;
    /** Largest first */
    groups: BorderColorGroup[];
    /** Pixels measured */
    samples: number;
}

export const DOMINANT_SHARE = 0.5;
/** The ring measured, as distances inside the edge. */
export const RING_FROM_MM = 0.4;
export const RING_TO_MM = 1.6;
/** Colours closer than this (RGB distance, 0..441) fall in one group. */
export const GROUP_TOLERANCE = 40;
export const MAX_GROUPS = 6;
/** Width of the downscaled copy that is measured (px across the card). */
export const MEASURE_WIDTH_PX = 300;

/** Where the card's visible picture sits in an image, in that image's pixels. */
export interface PictureBox { x: number; y: number; w: number; h: number }

/**
 * The part of an image inside the cut: within its built-in bleed, else the centred card-shaped crop.
 * @param whole the picture is of another shape and fitted inside the card, so nothing is cropped
 */
export function pictureBox(width: number, height: number, builtInBleedMm: number, card: Pick<CardSize, "widthMm" | "heightMm">, whole = false): PictureBox {
    const cw = card.widthMm;
    const ch = card.heightMm;
    if (whole) return { x: 0, y: 0, w: width, h: height };
    if (builtInBleedMm > 0) {
        const ix = (builtInBleedMm / (cw + 2 * builtInBleedMm)) * width;
        const iy = (builtInBleedMm / (ch + 2 * builtInBleedMm)) * height;
        return { x: ix, y: iy, w: width - 2 * ix, h: height - 2 * iy };
    }
    const target = cw / ch;
    if (width / height > target) {
        const w = height * target;
        return { x: (width - w) / 2, y: 0, w, h: height };
    }
    const h = width / target;
    return { x: 0, y: (height - h) / 2, w: width, h };
}

/** The border colour of RGBA pixels; null when no opaque pixel lies in the ring. */
export function borderColorFromPixels(data: Uint8ClampedArray | Uint8Array, width: number, height: number, box: PictureBox, card: CardSize, whole = false): BorderColorResult | null {
    const pxPerMm = whole ? Math.max(box.w / card.widthMm, box.h / card.heightMm) : box.w / card.widthMm;
    const from = RING_FROM_MM * pxPerMm;
    const to = Math.max(from + 1, RING_TO_MM * pxPerMm);
    const corner = whole ? 0 : cornerZoneMm(card.cornerRadiusMm, card.widthMm, card.heightMm) * pxPerMm;
    const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
    let total = 0;
    const x0 = Math.max(0, Math.floor(box.x));
    const y0 = Math.max(0, Math.floor(box.y));
    const x1 = Math.min(width, Math.ceil(box.x + box.w));
    const y1 = Math.min(height, Math.ceil(box.y + box.h));
    for (let y = y0; y < y1; y++) {
        const cy = y + 0.5 - box.y;
        const dy = Math.min(cy, box.h - cy);
        const nearTopBottom = cy < corner || cy > box.h - corner;
        for (let x = x0; x < x1; x++) {
            const cx = x + 0.5 - box.x;
            const dx = Math.min(cx, box.w - cx);
            const d = Math.min(dx, dy);
            if (d < from || d > to) continue;
            if (nearTopBottom && (cx < corner || cx > box.w - corner)) continue;
            const i = (y * width + x) * 4;
            if (data[i + 3] < 250) continue;
            const r = data[i], g = data[i + 1], b = data[i + 2];
            const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
            const bin = bins.get(key);
            if (bin) { bin.n++; bin.r += r; bin.g += g; bin.b += b; }
            else bins.set(key, { n: 1, r, g, b });
            total++;
        }
    }
    if (total === 0) return null;
    return groupBins([...bins.values()], total);
}

/** Greedy grouping of colour bins: the most populated bin gathers every bin near its colour. */
export function groupBins(bins: Array<{ n: number; r: number; g: number; b: number }>, total: number): BorderColorResult {
    const left = [...bins].sort((a, b) => b.n - a.n);
    const groups: Array<{ n: number; r: number; g: number; b: number }> = [];
    while (left.length > 0 && groups.length < MAX_GROUPS) {
        const seed = left[0];
        const sr = seed.r / seed.n, sg = seed.g / seed.n, sb = seed.b / seed.n;
        const group = { n: 0, r: 0, g: 0, b: 0 };
        for (let i = left.length - 1; i >= 0; i--) {
            const bin = left[i];
            const d = Math.hypot(bin.r / bin.n - sr, bin.g / bin.n - sg, bin.b / bin.n - sb);
            if (d <= GROUP_TOLERANCE) {
                group.n += bin.n; group.r += bin.r; group.g += bin.g; group.b += bin.b;
                left.splice(i, 1);
            }
        }
        groups.push(group);
    }
    groups.sort((a, b) => b.n - a.n);
    const top = groups[0];
    const rgb: [number, number, number] = [Math.round(top.r / top.n), Math.round(top.g / top.n), Math.round(top.b / top.n)];
    const coverage = top.n / total;
    return {
        color: rgb255ToHex(rgb),
        rgb,
        coverage,
        dominant: coverage >= DOMINANT_SHARE,
        groups: groups.map((g) => ({ color: rgb255ToHex([g.r / g.n, g.g / g.n, g.b / g.n]), share: g.n / total })),
        samples: total,
    };
}

export function borderColorOfBitmap(img: ImageBitmap | OffscreenCanvas, builtInBleedMm: number, card: CardSize, whole = false): BorderColorResult | null {
    const full = pictureBox(img.width, img.height, builtInBleedMm, card, whole);
    const scale = Math.min(1, MEASURE_WIDTH_PX / Math.max(1, full.w));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    const box = { x: full.x * (w / img.width), y: full.y * (h / img.height), w: full.w * (w / img.width), h: full.h * (h / img.height) };
    const result = borderColorFromPixels(data, w, h, box, card, whole);
    canvas.width = 0;
    canvas.height = 0;
    return result;
}

export async function borderColorOfBlob(blob: Blob, builtInBleedMm: number, card: CardSize, whole = false): Promise<BorderColorResult | null> {
    const bitmap = await createImageBitmap(blob);
    try {
        return borderColorOfBitmap(bitmap, builtInBleedMm, card, whole);
    } finally {
        bitmap.close();
    }
}
