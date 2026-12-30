/**
 * Finds the transparent areas of a picture that keeps them (imageSpecs.ts keepsClearAreas) and removes the
 * cut guides that would be drawn there. Usable in workers.
 */
import type { Rect } from "./pdf/pageLayout";
import { isSeeThrough } from "./pictureEdges";

/** A coarse grid over a face with its bleed: one bit per cell, set when transparent, by rows from the top. */
export interface ClearAreas {
    width: number;
    height: number;
    bits: Uint8Array;
}

/** Cells along the longer side: about 0.2 mm each on a standard card. */
const CELLS = 480;

/** A cell is clear when it is more than half transparent. Null when none is. */
export function readClearAreas(face: OffscreenCanvas | ImageBitmap): ClearAreas | null {
    const scale = Math.min(1, CELLS / Math.max(face.width, face.height));
    const width = Math.max(1, Math.round(face.width * scale)), height = Math.max(1, Math.round(face.height * scale));
    const ctx = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Could not create a canvas to read the image");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(face, 0, 0, width, height);
    const { data } = ctx.getImageData(0, 0, width, height);
    const bits = new Uint8Array(Math.ceil((width * height) / 8));
    let isAny = false;
    for (let i = 0; i < width * height; i++) {
        if (data[4 * i + 3] >= 128) continue;
        bits[i >> 3] |= 1 << (i & 7);
        isAny = true;
    }
    return isAny ? { width, height, bits } : null;
}

/** Null when the picture has no clear area or cannot be read. */
export async function clearAreasOf(picture: Blob): Promise<ClearAreas | null> {
    try {
        if (!(await isSeeThrough(picture))) return null;
        const bitmap = await createImageBitmap(picture);
        try {
            return readClearAreas(bitmap);
        } finally {
            bitmap.close();
        }
    } catch {
        return null;
    }
}

/** Whether the picture laid on `face` (card and bleed) is clear at a point; points outside take the value of the edge. */
export function isClearAt({ width, height, bits }: ClearAreas, face: Rect, x: number, y: number): boolean {
    const cell = (at: number, from: number, size: number, cells: number) =>
        Math.max(0, Math.min(cells - 1, Math.floor(((at - from) / size) * cells)));
    const i = cell(y, face.y, face.h, height) * width + cell(x, face.x, face.w, width);
    return (bits[i >> 3] & (1 << (i & 7))) > 0;
}

export type Point = readonly [x: number, y: number];

/** The parts of a guide's polylines that are not on a clear area, sampled every `step`; null when nothing is removed. */
export function cutWhereClear(lines: readonly (readonly Point[])[], isClear: (x: number, y: number) => boolean, step: number): Point[][] | null {
    const left: Point[][] = [];
    let isCut = false;
    for (const line of lines) {
        let part: Point[] = [];
        const end = () => {
            if (part.length > 1) left.push(part);
            part = [];
        };
        for (let i = 1; i < line.length; i++) {
            const [x0, y0] = line[i - 1], [x1, y1] = line[i];
            const pieces = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / step));
            const at = (n: number): Point => n === pieces ? [x1, y1] : [x0 + ((x1 - x0) * n) / pieces, y0 + ((y1 - y0) * n) / pieces];
            for (let n = 0; n < pieces; n++) {
                const [x, y] = at(n + 0.5);
                if (isClear(x, y)) {
                    isCut = true;
                    if (part.length > 0 && n > 0) part.push(at(n));
                    end();
                } else if (part.length === 0) part.push(at(n));
            }
            if (part.length > 0) part.push([x1, y1]);
        }
        end();
    }
    return isCut ? left : null;
}

/** The page's cut lines minus the given boxes: a face with clear areas would let the lines behind it show through. */
export function outsideBoxes(lines: readonly Rect[], boxes: readonly Rect[]): Rect[] {
    let left = [...lines];
    for (const b of boxes) {
        left = left.flatMap((r) => {
            const x0 = Math.max(r.x, b.x), x1 = Math.min(r.x + r.w, b.x + b.w);
            const y0 = Math.max(r.y, b.y), y1 = Math.min(r.y + r.h, b.y + b.h);
            if (x0 >= x1 || y0 >= y1) return [r];
            return [
                { x: r.x, y: r.y, w: r.w, h: y0 - r.y },
                { x: r.x, y: y1, w: r.w, h: r.y + r.h - y1 },
                { x: r.x, y: y0, w: x0 - r.x, h: y1 - y0 },
                { x: x1, y: y0, w: r.x + r.w - x1, h: y1 - y0 },
            ].filter(({ w, h }) => w > 1e-6 && h > 1e-6);
        });
    }
    return left;
}
