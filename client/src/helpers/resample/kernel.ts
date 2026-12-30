/**
 * The arithmetic of the print-resolution filter, shared by the GPU (gl.ts) and CPU (cpu.ts) versions.
 *
 * "lanczos-sharp", adapted from the sibling project Candidscale:
 * - separable three-lobe Lanczos on premultiplied colour (no halo at transparent edges), the kernel
 *   stretched when reducing (antialiasing);
 * - when enlarging, a guard pulls each value back towards the two source pixels around it, against
 *   the halos Lanczos draws next to sharp edges;
 * - a light sharpening that adapts to the local contrast.
 * "lanczos" is the resize alone; "bilinear" is the GPU's own sampling.
 *
 * An output pixel x is centred on source position u = (x + 0.5) * a + b, in source pixel centres.
 */

export type ResampleMethod = "lanczos-sharp" | "lanczos" | "bilinear";
export const RESAMPLE_METHODS: readonly ResampleMethod[] = ["lanczos-sharp", "lanczos", "bilinear"];
export const DEFAULT_RESAMPLE: ResampleMethod = "lanczos-sharp";

export function isResampleMethod(v: unknown): v is ResampleMethod {
    return typeof v === "string" && (RESAMPLE_METHODS as readonly string[]).includes(v);
}

export const LOBES = 3;
/** Halo guard when enlarging, 0..1. Measured: 0.7 leaves fringes of up to 19 levels around small dark text at 600 dpi. */
export const ANTI_RING = 1;
/** Adaptive sharpening amount, 0..1. */
export const SHARPEN = 0.35;
/** The neighbours' weight at full strength. */
export const SHARPEN_PEAK = -1 / (8 - 3 * SHARPEN);

/** Settings of "lanczos-sharp". The defaults suit printed card text; photographs suit 0.7 and false. */
export interface ResampleOptions {
    /** Halo guard strength when enlarging, 0..1. Default: ANTI_RING */
    antiRing?: number;
    /** Keep each sharpened value within the range of the five values it reads. Default: true */
    clampSharpen?: boolean;
}

export const DEFAULT_RESAMPLE_OPTIONS: Readonly<Required<ResampleOptions>> = { antiRing: ANTI_RING, clampSharpen: true };

export function resolveResampleOptions(o: ResampleOptions | undefined): Required<ResampleOptions> {
    const k = o?.antiRing;
    return {
        antiRing: typeof k === "number" && Number.isFinite(k) ? Math.max(0, Math.min(1, k)) : ANTI_RING,
        clampSharpen: o?.clampSharpen ?? true,
    };
}

/**
 * Cache key of the filter: the method, plus the options where they change the pixels. With default
 * options it must stay the method's name alone, or stored pictures would be invalidated.
 */
export function resampleKey(method: ResampleMethod, o?: ResampleOptions): string {
    if (method !== "lanczos-sharp") return method;
    const r = resolveResampleOptions(o);
    if (r.antiRing === ANTI_RING && r.clampSharpen) return method;
    return `${method}:g${r.antiRing}${r.clampSharpen ? "" : ":free"}`;
}

/** One axis of the mapping from output pixels to source pixel centres: u = (x + 0.5) * a + b. */
export interface AxisMap { a: number; b: number }

export function lanczos(x: number): number {
    if (x === 0) return 1;
    if (x <= -LOBES || x >= LOBES) return 0;
    const p = Math.PI * x;
    return (LOBES * Math.sin(p) * Math.sin(p / LOBES)) / (p * p);
}

/** The kernel's stretch (1 when enlarging, the reduction ratio when reducing) and its number of taps. */
export function kernelSize(a: number): { stretch: number; size: number } {
    const stretch = Math.max(1, a);
    return { stretch, size: Math.ceil(LOBES * stretch) * 2 + 1 };
}

export function isIdentityScale(a: number): boolean {
    return Math.abs(a - 1) < 1e-9;
}

/** Taps for one output position: first source index, the source pixel just before it, normalised weights. */
export function tapsAt(x: number, map: AxisMap): { first: number; near: number; weights: Float64Array } {
    const { stretch, size } = kernelSize(map.a);
    const centre = (x + 0.5) * map.a + map.b;
    const first = Math.floor(centre) - (size >> 1);
    const weights = new Float64Array(size);
    let sum = 0;
    for (let k = 0; k < size; k++) {
        const w = lanczos((first + k - centre) / stretch);
        weights[k] = w;
        sum += w;
    }
    for (let k = 0; k < size; k++) weights[k] /= sum;
    return { first, near: Math.floor(centre), weights };
}

/** Pulls a value towards the range of the two source values around it, by k (0..1). */
export function guard(v: number, a: number, b: number, k: number): number {
    const lo = a < b ? a : b, hi = a < b ? b : a;
    return v < lo ? v + (lo - v) * k : v > hi ? v + (hi - v) * k : v;
}

/**
 * Adaptive sharpening of one channel. Values are 0..255: centre, up, down, left, right. The plain
 * form of the arithmetic; cpu.ts inlines it with the weights of sharpenTables().
 */
export function sharpenValue(ve: number, vb: number, vh: number, vd: number, vf: number, clamp = true): number {
    const mn = Math.min(ve, vb, vh, vd, vf), mx = Math.max(ve, vb, vh, vd, vf);
    const amp = mx > 0 ? Math.sqrt(Math.min(mn, 255 - mx) / mx) : 0;
    const wgt = amp * SHARPEN_PEAK;
    const v = (ve + (vb + vh + vd + vf) * wgt) / (1 + 4 * wgt);
    return !clamp ? v : v < mn ? mn : v > mx ? mx : v;
}

let tables: { weight: Float64Array; divide: Float64Array } | null = null;

/**
 * The weight and divisor of sharpenValue by the darkest (mn) and lightest (mx) of the five values,
 * at index (mn << 8) | mx. Avoids a square root per value.
 */
export function sharpenTables(): { weight: Float64Array; divide: Float64Array } {
    if (tables) return tables;
    const weight = new Float64Array(65536), divide = new Float64Array(65536);
    for (let mn = 0; mn < 256; mn++) {
        for (let mx = mn; mx < 256; mx++) {
            const amp = mx > 0 ? Math.sqrt(Math.min(mn, 255 - mx) / mx) : 0;
            const wgt = amp * SHARPEN_PEAK;
            weight[(mn << 8) | mx] = wgt;
            divide[(mn << 8) | mx] = 1 + 4 * wgt;
        }
    }
    tables = { weight, divide };
    return tables;
}

/** Rounds as a Uint8ClampedArray does: to nearest, ties to even, clamped to 0..255. */
export function toByte(v: number): number {
    if (!(v > 0)) return 0;
    if (v >= 255) return 255;
    const f = Math.floor(v), d = v - f;
    return d > 0.5 || (d === 0.5 && f % 2 === 1) ? f + 1 : f;
}

/** Source indices (inclusive, clamped) the filter reads for output pixels lo..hi on one axis. */
export function sourceSpan(lo: number, hi: number, map: AxisMap, sourceSize: number): [number, number] {
    const { size } = kernelSize(map.a);
    const u0 = (lo + 0.5) * map.a + map.b, u1 = (hi + 0.5) * map.a + map.b;
    const a = Math.floor(Math.min(u0, u1)) - (size >> 1);
    const b = Math.floor(Math.max(u0, u1)) - (size >> 1) + size - 1 + 1; // + 1: the guard's second pixel
    return [Math.max(0, Math.min(sourceSize - 1, a)), Math.max(0, Math.min(sourceSize - 1, b))];
}

/**
 * AxisMap from the shaders' geometry, for columns or rows counted from the top: `scale` in output
 * pixels per source pixel, `offset` in output pixels, `srcOffset` in source pixels.
 */
export function axisFromGeometry(scale: number, offset: number, srcOffset: number): AxisMap {
    return { a: 1 / scale, b: srcOffset - offset / scale - 0.5 };
}

/** The same for rows counted from the top when the geometry's offsets count from the bottom, as in WebGL. */
export function rowAxisFromGeometry(scale: number, offsetUp: number, srcOffsetUp: number, renderHeight: number, sourceHeight: number): AxisMap {
    return { a: 1 / scale, b: sourceHeight - 0.5 - srcOffsetUp - (renderHeight - offsetUp) / scale };
}

/** True when a mapping copies whole source pixels (scale 1, centres on centres). */
export function isPixelCopy(map: AxisMap): boolean {
    const shift = map.b + 0.5;
    return isIdentityScale(map.a) && Math.abs(shift - Math.round(shift)) < 1e-6;
}
