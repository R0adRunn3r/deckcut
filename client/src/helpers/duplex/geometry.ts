/**
 * Affine maps in page millimetres, origin top-left, y down.
 * Stored like a PDF matrix: [a b c d e f] means x' = a x + c y + e, y' = b x + d y + f.
 */

export type Affine = [number, number, number, number, number, number];

export const AFFINE_IDENTITY: Affine = [1, 0, 0, 1, 0, 0];

export interface Point { x: number; y: number }

/** m after n: apply n first, then m. */
export function compose(m: Affine, n: Affine): Affine {
    return [
        m[0] * n[0] + m[2] * n[1],
        m[1] * n[0] + m[3] * n[1],
        m[0] * n[2] + m[2] * n[3],
        m[1] * n[2] + m[3] * n[3],
        m[0] * n[4] + m[2] * n[5] + m[4],
        m[1] * n[4] + m[3] * n[5] + m[5],
    ];
}

export function invert(m: Affine): Affine {
    const det = m[0] * m[3] - m[1] * m[2];
    if (!Number.isFinite(det) || Math.abs(det) < 1e-12) throw new Error("affine map cannot be inverted");
    const a = m[3] / det;
    const b = -m[1] / det;
    const c = -m[2] / det;
    const d = m[0] / det;
    return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}

export function apply(m: Affine, x: number, y: number): Point {
    return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
}

export function translation(dx: number, dy: number): Affine {
    return [1, 0, 0, 1, dx, dy];
}

export function isIdentity(m: Affine, eps = 0): boolean {
    return Math.abs(m[0] - 1) <= eps && Math.abs(m[1]) <= eps && Math.abs(m[2]) <= eps &&
        Math.abs(m[3] - 1) <= eps && Math.abs(m[4]) <= eps && Math.abs(m[5]) <= eps;
}

/** The print-dialog setting: the sheet turns about its long or its short edge. */
export type FlipEdge = "long" | "short";

/**
 * How the back page relates to the front, in page coordinates:
 * "x" mirrors left and right (x_back = W - x, turned like a book page),
 * "y" mirrors top and bottom (y_back = H - y, turned like a notepad).
 */
export type MirrorAxis = "x" | "y";

/**
 * Mirror axis of a flip on a page of this size. The print dialog names the physical edge of the
 * paper, so a long-edge flip mirrors x on a portrait page and y on a landscape one.
 *
 * A card's front and back must share their top edge: the x mirror gives that with upright backs,
 * with the y mirror the export turns each back 180 degrees in its slot (pdf/backPages.ts).
 */
export function mirrorAxisFor(flip: FlipEdge, widthMm: number, heightMm: number): MirrorAxis {
    const landscape = widthMm > heightMm;
    if (flip === "long") return landscape ? "y" : "x";
    return landscape ? "x" : "y";
}

/** The mirror from front-view to back-page coordinates (its own inverse). */
export function mirrorMap(axis: MirrorAxis, widthMm: number, heightMm: number): Affine {
    return axis === "x" ? [-1, 0, 0, 1, widthMm, 0] : [1, 0, 0, -1, 0, heightMm];
}
