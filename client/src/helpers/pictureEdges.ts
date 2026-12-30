/**
 * Transparent pixels at a picture's edges and corners, through which the paper would show at the cut.
 * - Soft edges: outermost lines left partly transparent by a resize or an encoder. solidEdges() makes
 *   them opaque right after decoding, so that picture, bleed and preview use the same pixels.
 * - Corners of a picture saved with rounded or cut corners: filled with the picture's nearest colours,
 *   as far as cornersOf() measures them, by the renders that generate bleed. solidCorners() does it for
 *   a picture drawn edge to edge. A corner of the user's own picture larger than LARGEST_ACCIDENT is
 *   taken for an intended shape and stays clear when the project keeps transparency.
 * Every other transparent area is left as it is. Usable in workers.
 */

/**
 * Version of these rules, stored with each prepared picture (`generatedEdges`). Raise it when a
 * change here alters the prepared pictures.
 */
export const EDGE_RULES = 2;

/** Alpha (0-255) from which a pixel counts as opaque: the difference is not visible on a print. */
export const OPAQUE = 250;
/** Maximum depth of a soft edge as a share of the picture's shorter side: 0.6 mm on a standard card. */
const SOFT_DEPTH = 0.01;
/**
 * Share of a side that must be soft for the edge to be made solid. The antialiased ends of rounded
 * corners look soft too, but over a smaller part of the side: about a fifth for a full circle.
 */
const SOFT_SHARE = 1 / 3;
/**
 * Maximum reach of a transparent corner that can still be the rounded corner of a scanned card, as a
 * share of the picture's shorter side: 7.9 mm on a standard card.
 */
const LARGEST_ACCIDENT = 1 / 8;

/** RGBA pixels (not premultiplied) of one side or corner. `along` and `inward` are index steps in `data`, parallel to the edge and away from it. */
export interface EdgePixels {
    data: Uint8ClampedArray;
    /** Index of the first pixel of the outermost line */
    start: number;
    along: number;
    inward: number;
    /** Pixels along the side */
    length: number;
    /** Lines from the edge inwards */
    depth: number;
}

/** In pixels. */
export function softEdgeDepth(width: number, height: number): number {
    return Math.max(2, Math.round(Math.min(width, height) * SOFT_DEPTH));
}

/** The first opaque line at one place of a side; -1 when there is none within the lines read. */
function opaqueFrom(e: EdgePixels, place: number): number {
    for (let line = 0, i = e.start + place * e.along + 3; line < e.depth; line++, i += e.inward) {
        if (e.data[i] >= OPAQUE) return line;
    }
    return -1;
}

/** Quick test on the outermost line only: whether the side can be a soft edge. */
function mostlySeeThrough(e: EdgePixels): boolean {
    let n = 0;
    for (let place = 0, i = e.start + 3; place < e.length; place++, i += e.along) if (e.data[i] < 255) n++;
    return n >= e.length * SOFT_SHARE;
}

/** Whether the outermost pixels are transparent with opaque ones right behind them. */
export function isSoftEdge(e: EdgePixels): boolean {
    let n = 0;
    for (let place = 0; place < e.length; place++) {
        if (e.data[e.start + place * e.along + 3] < 255 && opaqueFrom(e, place) >= 0) n++;
    }
    return n >= e.length * SOFT_SHARE;
}

/** Makes the pixel at `i` opaque by compositing it over the pixel at `behind`. */
function makeOpaque(data: Uint8ClampedArray, i: number, behind: number): void {
    const a = data[i + 3] / 255;
    for (let c = 0; c < 3; c++) data[i + c] = Math.round(data[i + c] * a + data[behind + c] * (1 - a));
    data[i + 3] = 255;
}

/** Makes a soft side opaque, in place. Places with no opaque pixel close behind them (a transparent corner) are left as they are. */
export function makeEdgeSolid(e: EdgePixels): void {
    const { data } = e;
    for (let place = 0; place < e.length; place++) {
        const outer = e.start + place * e.along;
        if (data[outer + 3] === 255) continue;
        const from = opaqueFrom(e, place);
        if (from < 0) continue;
        const behind = outer + from * e.inward;
        for (let line = 0, i = outer; line < Math.max(1, from); line++, i += e.inward) makeOpaque(data, i, behind);
    }
}

/** Size of a transparent corner, in pixels. */
export interface CornerReach {
    /** Along the longer of its two sides */
    side: number;
    /** Maximum, over its pixels, of the sum of the distances from the two sides */
    diagonal: number;
}

const NO_CORNER: CornerReach = { side: 0, diagonal: 0 };
/** The transparent area extends past the pixels read, so it is more than a corner */
const GOES_ON: CornerReach = { side: Infinity, diagonal: Infinity };

/** How many pixels from the start of a line are below `opaque`. */
function runFrom(e: EdgePixels, line: number, opaque = OPAQUE): number {
    let run = 0;
    for (let i = e.start + line * e.inward + 3; run < e.length && e.data[i] < opaque; run++) i += e.along;
    return run;
}

/** 0 when the corner is opaque, Infinity when the transparent area extends past the pixels read. */
export function cornerReach(e: EdgePixels): CornerReach {
    let side = 0, diagonal = 0;
    for (let line = 0; line < e.depth; line++) {
        const run = runFrom(e, line);
        if (run === 0) return { side, diagonal };
        if (run === e.length) return GOES_ON;
        side = Math.max(side, run, line + 1);
        diagonal = Math.max(diagonal, line + run);
    }
    return GOES_ON;
}

/**
 * Fills a transparent corner in place with the nearest opaque pixels, as FS_FINAL (webgl/shaders.ts)
 * does. `e` is the corner's square, one pixel larger than its reach; transparent areas in it that
 * are not connected to the corner are left as they are.
 */
export function fillCorner(e: EdgePixels): void {
    const { data, length, depth } = e;
    const at = (place: number, line: number) => e.start + line * e.inward + place * e.along;
    // The nearest opaque place on the same line; -1 when the line has none
    const nearest = new Int32Array(length * depth).fill(-1);
    for (let line = 0; line < depth; line++) {
        const row = line * length;
        for (let place = 0, last = -1; place < length; place++) {
            if (data[at(place, line) + 3] >= OPAQUE) last = place;
            nearest[row + place] = last;
        }
        for (let place = length - 1, next = -1; place >= 0; place--) {
            if (data[at(place, line) + 3] >= OPAQUE) next = place;
            const before = nearest[row + place];
            if (next >= 0 && (before < 0 || next - place < place - before)) nearest[row + place] = next;
        }
    }
    for (let line = 0; line < depth; line++) {
        const run = runFrom(e, line, 255);
        if (run === 0) return;
        for (let place = 0; place < run; place++) {
            let best = Infinity, behind = -1;
            for (let away = 0; away < depth && away * away < best; away++) {
                for (const other of away > 0 ? [line - away, line + away] : [line]) {
                    const found = other >= 0 && other < depth ? nearest[other * length + place] : -1;
                    const distance = away * away + (found - place) ** 2;
                    if (found < 0 || distance >= best) continue;
                    best = distance;
                    behind = at(found, other);
                }
            }
            if (behind >= 0) makeOpaque(data, at(place, line), behind);
        }
    }
}

function read(img: ImageBitmap, x: number, y: number, width: number, height: number): Uint8ClampedArray {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Could not create a canvas to read the image");
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, x, y, width, height, 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height).data;
}

/** A side of a picture, or a corner. */
interface Side {
    /** The rectangle of its outermost `depth` lines */
    box: (depth: number) => [x: number, y: number, width: number, height: number];
    pixels: (data: Uint8ClampedArray, depth: number) => EdgePixels;
}

/** Top, bottom, left, right. */
function sidesOf(w: number, h: number): Side[] {
    const row = 4 * w;
    return [
        { box: (d) => [0, 0, w, d], pixels: (data, d) => ({ data, start: 0, along: 4, inward: row, length: w, depth: d }) },
        { box: (d) => [0, h - d, w, d], pixels: (data, d) => ({ data, start: (d - 1) * row, along: 4, inward: -row, length: w, depth: d }) },
        { box: (d) => [0, 0, d, h], pixels: (data, d) => ({ data, start: 0, along: 4 * d, inward: 4, length: h, depth: d }) },
        { box: (d) => [w - d, 0, d, h], pixels: (data, d) => ({ data, start: 4 * (d - 1), along: 4 * d, inward: -4, length: h, depth: d }) },
    ];
}

/** Makes soft edges opaque. Returns `img` itself when it has none; otherwise a new bitmap, and closes `img`. */
export function solidEdges(img: ImageBitmap): ImageBitmap {
    const { width, height } = img;
    const depth = Math.min(softEdgeDepth(width, height) + 1, Math.floor(Math.min(width, height) / 2));
    if (depth < 2) return img;
    const soft = sidesOf(width, height).filter(({ box, pixels }) =>
        mostlySeeThrough(pixels(read(img, ...box(1)), 1)) && isSoftEdge(pixels(read(img, ...box(depth)), depth)));
    if (soft.length === 0) return img;
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Could not create a canvas to correct the image");
    ctx.drawImage(img, 0, 0);
    // Must be sequential: where two soft sides meet, the second needs the pixels the first made opaque
    for (const { box, pixels } of soft) {
        const [x, y, w, h] = box(depth);
        const lines = ctx.getImageData(x, y, w, h);
        makeEdgeSolid(pixels(lines.data, depth));
        ctx.putImageData(lines, x, y);
    }
    img.close();
    return canvas.transferToImageBitmap();
}

/** The outermost `depth` lines, `n` pixels long, of a corner: bit 0 of `corner` is right, bit 1 is bottom. */
function cornerSquare(w: number, h: number, corner: number, n: number): Side {
    const right = (corner & 1) > 0, bottom = (corner & 2) > 0;
    return {
        box: (depth) => [right ? w - n : 0, bottom ? h - depth : 0, n, depth],
        pixels: (data, depth) => ({
            data, start: 4 * ((bottom ? (depth - 1) * n : 0) + (right ? n - 1 : 0)),
            along: right ? -4 : 4, inward: (bottom ? -4 : 4) * n, length: n, depth,
        }),
    };
}

/** A card is drawn from the same bitmap several times (tiles, darkened versions). */
const measured = new WeakMap<ImageBitmap, CornerReach[]>();

/** Measured up to the middle of the picture's shorter side. */
function cornerReaches(img: ImageBitmap): CornerReach[] {
    const known = measured.get(img);
    if (known) return known;
    const { width, height } = img;
    const middle = Math.max(1, Math.floor(Math.min(width, height) / 2));
    const reaches = [0, 1, 2, 3].map((corner) => {
        const reachWithin = (n: number, depth: number) => {
            const { box, pixels } = cornerSquare(width, height, corner, n);
            return pixels(read(img, ...box(depth)), depth);
        };
        // The outermost line alone identifies an opaque corner, and a transparent area too wide to be a corner
        const run = runFrom(reachWithin(middle, 1), 0);
        if (run === 0 || run === middle) return run === 0 ? NO_CORNER : GOES_ON;
        // Most corners are about as deep as they are long: the larger area is read only for the others
        const near = Math.min(middle, 2 * run + 8);
        const reach = cornerReach(reachWithin(near, near));
        return reach === GOES_ON && near < middle ? cornerReach(reachWithin(middle, middle)) : reach;
    });
    measured.set(img, reaches);
    return reaches;
}

export interface PictureCorner {
    /** How far to fill, in the picture's pixels, with a margin for the edge a resize spreads; 0 when there is nothing to fill */
    fill: CornerReach;
    /** An intended shape: the corner and the bleed beside it stay clear */
    isKept: boolean;
}

/**
 * Top left, top right, bottom left, bottom right.
 * @param isPersons - the user's own picture, whose transparent areas are kept (keepsClearAreas)
 * @param zonePx - size of the card's rounded-corner zone, which is filled anyway, in the picture's pixels
 */
export function cornersOf(img: ImageBitmap, isPersons: boolean, zonePx: number): PictureCorner[] {
    const most = Math.max(Math.min(img.width, img.height) * LARGEST_ACCIDENT, zonePx);
    return cornerReaches(img).map((reach) => {
        const isKept = isPersons && reach.side > most;
        const isFilled = reach.side > 0 && reach !== GOES_ON && !isKept;
        return { fill: isFilled ? { side: reach.side + 1, diagonal: reach.diagonal + 3 } : NO_CORNER, isKept };
    });
}

/**
 * Fills transparent corners. Returns `img` itself when there are none to fill; otherwise a new
 * bitmap, and closes `img`. Only for pictures drawn edge to edge: the renders that generate bleed
 * fill the corners themselves, at print resolution.
 */
export function solidCorners(img: ImageBitmap, isPersons: boolean, zonePx: number): ImageBitmap {
    const corners = cornersOf(img, isPersons, zonePx);
    if (corners.every(({ fill }) => fill.side === 0)) return img;
    const canvas = new OffscreenCanvas(img.width, img.height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Could not create a canvas to correct the image");
    ctx.drawImage(img, 0, 0);
    for (const [corner, { fill: { side } }] of corners.entries()) {
        if (side === 0) continue;
        const { box, pixels } = cornerSquare(img.width, img.height, corner, side);
        const [x, y, w, h] = box(side);
        const square = ctx.getImageData(x, y, w, h);
        fillCorner(pixels(square.data, side));
        ctx.putImageData(square, x, y);
    }
    img.close();
    return canvas.transferToImageBitmap();
}

/**
 * Whether a prepared picture has any transparent pixel. Read from the WebP header, since browsers
 * write an alpha channel only when a pixel needs it; from the pixels for other formats.
 * False when the picture cannot be read.
 */
export async function isSeeThrough(displayBlob: Blob): Promise<boolean> {
    try {
        const header = new Uint8Array(await displayBlob.slice(0, 21).arrayBuffer());
        const word = (at: number) => String.fromCharCode(...header.subarray(at, at + 4));
        if (word(0) === "RIFF" && word(12) === "VP8 ") return false;
        if (word(0) === "RIFF" && word(12) === "VP8X") return (header[20] & 0x10) !== 0;
        const picture = await createImageBitmap(displayBlob);
        const data = read(picture, 0, 0, picture.width, picture.height);
        picture.close();
        for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
        return false;
    } catch {
        return false;
    }
}

/** Whether a prepared picture was made with another version of EDGE_RULES and has transparency, so that preparing it again may change it. */
export async function hasEarlierEdges({ displayBlob, generatedEdges }: { displayBlob?: Blob; generatedEdges?: number }): Promise<boolean> {
    return !!displayBlob && generatedEdges !== EDGE_RULES && isSeeThrough(displayBlob);
}
