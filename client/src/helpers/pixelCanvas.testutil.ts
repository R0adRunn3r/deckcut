/**
 * A canvas and bitmaps over plain characters, one a pixel, for tests of what
 * ends up where: which corner of a picture lies on which corner of the card.
 * It draws at the picture's own size only (moved, cropped or turned by a
 * quarter), and anything that would have to be scaled throws. A space is a
 * see-through pixel, "~" one that is half opaque, anything else is opaque.
 */
import { vi } from "vitest";

export class PixelBitmap {
    readonly width: number;
    readonly height: number;
    readonly rows: readonly string[];
    closed = false;
    constructor(rows: readonly string[]) {
        this.rows = rows;
        this.width = rows[0]?.length ?? 0;
        this.height = rows.length;
    }
    close(): void { this.closed = true; }
    /** Its corners, clockwise from the top left: "ABCD" for a marked picture as it was saved, "DABC" once turned by a quarter clockwise */
    get corners(): string {
        const [top, bottom] = [this.rows[0], this.rows[this.height - 1]];
        return top[0] + top[this.width - 1] + bottom[this.width - 1] + bottom[0];
    }
}

/** A pixel as a canvas gives it: its character as its red */
const toRgba = (pixel: string) => [pixel.charCodeAt(0), 0, 0, pixel === " " ? 0 : pixel === "~" ? 128 : 255];
const fromRgba = ([red, , , alpha]: Uint8ClampedArray) => (alpha === 0 ? " " : alpha < 255 ? "~" : String.fromCharCode(red));

type Matrix = [a: number, b: number, c: number, d: number, e: number, f: number];

class PixelCanvas {
    private pixels: string[][];
    readonly width: number;
    readonly height: number;
    constructor(width: number, height: number) {
        this.width = width;
        this.height = height;
        this.pixels = Array.from({ length: height }, () => Array<string>(width).fill(" "));
    }
    getContext() {
        const { pixels } = this;
        let m: Matrix = [1, 0, 0, 1, 0, 0];
        return {
            imageSmoothingEnabled: true,
            setTransform: (...matrix: Matrix) => { m = matrix; },
            getImageData: (x: number, y: number, width: number, height: number) =>
                ({ data: Uint8ClampedArray.from(pixels.slice(y, y + height).flatMap((row) => row.slice(x, x + width).flatMap(toRgba))), width, height }),
            putImageData: (image: { data: Uint8ClampedArray; width: number; height: number }, x: number, y: number) => {
                for (let i = 0; i < image.width * image.height; i++) {
                    pixels[y + Math.floor(i / image.width)][x + (i % image.width)] = fromRgba(image.data.subarray(i * 4, i * 4 + 4));
                }
            },
            drawImage: (source: PixelBitmap, ...at: number[]) => {
                if (source.closed) throw new Error("The bitmap drawn is closed");
                const [sx, sy, sw, sh, dx, dy, dw, dh] = at.length > 2 ? at : [0, 0, source.width, source.height, at[0], at[1], source.width, source.height];
                if (sw !== dw || sh !== dh) throw new Error("This canvas does not scale");
                for (let y = 0; y < sh; y++) {
                    for (let x = 0; x < sw; x++) {
                        // The middle of each pixel, through the transform
                        const [px, py] = [dx + x + 0.5, dy + y + 0.5];
                        const [tx, ty] = [m[0] * px + m[2] * py + m[4], m[1] * px + m[3] * py + m[5]];
                        const row = pixels[Math.floor(ty)];
                        if (row && tx >= 0 && tx < row.length) row[Math.floor(tx)] = source.rows[sy + y][sx + x];
                    }
                }
            },
        };
    }
    transferToImageBitmap(): PixelBitmap {
        return new PixelBitmap(this.pixels.map((row) => row.join("")));
    }
}

/** A picture with its corners marked A, B, C, D clockwise from the top left, and `inside` with a corner mark of its own (a, b, c, d) that many pixels further in. */
export function markedPicture(width: number, height: number, inside = 0): PixelBitmap {
    const rows = Array.from({ length: height }, () => Array<string>(width).fill("."));
    const mark = (from: number, letters: string) => {
        rows[from][from] = letters[0];
        rows[from][width - 1 - from] = letters[1];
        rows[height - 1 - from][width - 1 - from] = letters[2];
        rows[height - 1 - from][from] = letters[3];
    };
    if (inside > 0) mark(inside, "abcd");
    mark(0, "ABCD");
    return new PixelBitmap(rows.map((row) => row.join("")));
}

/** A picture whose outermost line on each side is half opaque, and its corners see-through. */
export function softEdgedPicture(width: number, height: number): PixelBitmap {
    const [last, bottom] = [width - 1, height - 1];
    return new PixelBitmap(Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) =>
        ((x === 0 || x === last) && (y === 0 || y === bottom) ? " " : x === 0 || y === 0 || x === last || y === bottom ? "~" : ".")).join("")));
}

/** A picture whose corners are see-through, cut at 45 degrees `cut` pixels from each. */
export function cutCornersPicture(width: number, height: number, cut: number): PixelBitmap {
    return new PixelBitmap(Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) =>
        (Math.min(x, width - 1 - x) + Math.min(y, height - 1 - y) < cut ? " " : ".")).join("")));
}

/** The outermost line of a picture on each side, without its corners. */
export function outermostLines({ rows, width, height }: PixelBitmap): string[] {
    const side = (x: number) => rows.map((row) => row[x]).join("");
    return [rows[0], rows[height - 1], side(0), side(width - 1)].map((line) => line.slice(1, -1));
}

const files = new WeakMap<Blob, PixelBitmap>();

/** A file with a picture in it, which the stubbed createImageBitmap reads. */
export function fileOf(picture: PixelBitmap): Blob {
    const file = new Blob(["a picture"], { type: "image/png" });
    files.set(file, picture);
    return file;
}

/** Put the canvas, and a createImageBitmap that reads `fileOf` files and refuses any other, in the place of the browser's (undone by vi.unstubAllGlobals). */
export function stubPixelCanvas(): void {
    vi.stubGlobal("OffscreenCanvas", PixelCanvas);
    vi.stubGlobal("createImageBitmap", async (file: Blob) => {
        const picture = files.get(file);
        if (!picture) throw new DOMException("The source image could not be decoded.", "InvalidStateError");
        return new PixelBitmap(picture.rows);
    });
}
