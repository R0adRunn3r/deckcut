/**
 * The print-resolution filter on the CPU: the reference for the GPU version (gl.ts) and its
 * fallback. Float32 weights and intermediate, premultiplied colour in 0..255, Uint8 rounding.
 * A window of a render comes out exactly as it does in the whole render.
 *
 * The inner loops avoid function calls and Math.min/max/sqrt per value, which are slow in Firefox.
 * cpuReference.ts is the plain version; tests hold the two equal value for value.
 */
import {
    isPixelCopy, kernelSize, lanczos, resolveResampleOptions, sharpenTables, sourceSpan, toByte,
    type AxisMap, type ResampleMethod, type ResampleOptions,
} from "./kernel";

/** A rectangle of the render, in output pixels: columns from the left, rows from the top. */
export interface Window { x: number; y: number; width: number; height: number }

interface Taps { start: Int32Array; near: Int32Array; size: number; weights: Float32Array; enlarging: boolean }

/** Taps for output positions lo .. lo + n - 1. */
function taps(lo: number, n: number, map: AxisMap): Taps {
    const { stretch, size } = kernelSize(map.a);
    const start = new Int32Array(n), near = new Int32Array(n);
    const weights = new Float32Array(n * size);
    for (let i = 0; i < n; i++) {
        const centre = (lo + i + 0.5) * map.a + map.b;
        const first = Math.floor(centre) - (size >> 1);
        start[i] = first;
        near[i] = Math.floor(centre);
        // Weights are rounded to float32 before the division, the sum is not: gl.ts must do the same
        let sum = 0;
        for (let k = 0; k < size; k++) {
            const w = lanczos((first + k - centre) / stretch);
            weights[i * size + k] = w;
            sum += w;
        }
        for (let k = 0; k < size; k++) weights[i * size + k] /= sum;
    }
    return { start, near, size, weights, enlarging: map.a < 1 };
}

const clampIndex = (i: number, n: number): number => (i < 0 ? 0 : i >= n ? n - 1 : i);

/**
 * Resizes the window `win` of a render without sharpening. RGBA with plain alpha in and out.
 * guard() and the index clamping are inlined: a call per value costs seconds in Firefox on a large picture.
 */
function resizeWindow(src: Uint8ClampedArray, sw: number, sh: number, mx: AxisMap, my: AxisMap, win: Window, antiRing: number): Uint8ClampedArray {
    const dw = win.width, dh = win.height;
    const out = new Uint8ClampedArray(dw * dh * 4);
    const tx = taps(win.x, dw, mx), ty = taps(win.y, dh, my);
    const ringX = antiRing > 0 && tx.enlarging, ringY = antiRing > 0 && ty.enlarging;
    const k = antiRing;
    const xSize = tx.size, xWeights = tx.weights, xStart = tx.start, xNear = tx.near, lastX = sw - 1;
    const ySize = ty.size, yWeights = ty.weights, lastY = sh - 1;
    const rowOf = new Int32Array(ySize);
    // Output rows per band; bounds the size of the float intermediate
    const band = 256;
    let mid = new Float32Array(0);
    for (let y0 = 0; y0 < dh; y0 += band) {
        const y1 = Math.min(dh, y0 + band);
        let top = Infinity, bottom = -Infinity;
        for (let y = y0; y < y1; y++) {
            top = Math.min(top, ty.start[y]);
            bottom = Math.max(bottom, ty.start[y] + ty.size - 1, ty.near[y] + 1);
        }
        top = Math.max(0, top);
        bottom = Math.min(sh - 1, bottom);
        const rows = bottom - top + 1;
        if (mid.length < rows * dw * 4) mid = new Float32Array(rows * dw * 4);
        // Horizontal pass, into premultiplied floats
        for (let y = top; y <= bottom; y++) {
            const row = y * sw * 4, m = (y - top) * dw;
            for (let x = 0; x < dw; x++) {
                let r = 0, g = 0, b = 0, a = 0;
                const w0 = x * xSize, first = xStart[x];
                for (let t = 0; t < xSize; t++) {
                    const i = first + t;
                    const s = row + (i < 0 ? 0 : i > lastX ? lastX : i) * 4;
                    const alpha = src[s + 3] * xWeights[w0 + t];
                    r += src[s] * alpha;
                    g += src[s + 1] * alpha;
                    b += src[s + 2] * alpha;
                    a += alpha;
                }
                if (ringX) {
                    const n = xNear[x], n1 = n + 1;
                    const p = row + (n < 0 ? 0 : n > lastX ? lastX : n) * 4, q = row + (n1 < 0 ? 0 : n1 > lastX ? lastX : n1) * 4;
                    const pa = src[p + 3], qa = src[q + 3];
                    // guard(), inlined for each channel
                    let u = src[p] * pa, w = src[q] * qa;
                    if (u > w) { const t = u; u = w; w = t; }
                    if (r < u) r += (u - r) * k; else if (r > w) r += (w - r) * k;
                    u = src[p + 1] * pa; w = src[q + 1] * qa;
                    if (u > w) { const t = u; u = w; w = t; }
                    if (g < u) g += (u - g) * k; else if (g > w) g += (w - g) * k;
                    u = src[p + 2] * pa; w = src[q + 2] * qa;
                    if (u > w) { const t = u; u = w; w = t; }
                    if (b < u) b += (u - b) * k; else if (b > w) b += (w - b) * k;
                    u = pa; w = qa;
                    if (u > w) { const t = u; u = w; w = t; }
                    if (a < u) a += (u - a) * k; else if (a > w) a += (w - a) * k;
                }
                const d = (m + x) * 4;
                mid[d] = r; mid[d + 1] = g; mid[d + 2] = b; mid[d + 3] = a;
            }
        }
        // Vertical pass, back to plain alpha and 8 bit
        for (let y = y0; y < y1; y++) {
            const w0 = y * ySize, first = ty.start[y];
            for (let t = 0; t < ySize; t++) {
                const i = first + t;
                rowOf[t] = ((i < 0 ? 0 : i > lastY ? lastY : i) - top) * dw;
            }
            const n = ty.near[y], n1 = n + 1;
            const p0 = ((n < 0 ? 0 : n > lastY ? lastY : n) - top) * dw, q0 = ((n1 < 0 ? 0 : n1 > lastY ? lastY : n1) - top) * dw;
            const o = y * dw;
            for (let x = 0; x < dw; x++) {
                let r = 0, g = 0, b = 0, a = 0;
                for (let t = 0; t < ySize; t++) {
                    const s = (rowOf[t] + x) * 4;
                    const w = yWeights[w0 + t];
                    r += mid[s] * w; g += mid[s + 1] * w; b += mid[s + 2] * w; a += mid[s + 3] * w;
                }
                if (ringY) {
                    const p = (p0 + x) * 4, q = (q0 + x) * 4;
                    let u = mid[p], w = mid[q];
                    if (u > w) { const t = u; u = w; w = t; }
                    if (r < u) r += (u - r) * k; else if (r > w) r += (w - r) * k;
                    u = mid[p + 1]; w = mid[q + 1];
                    if (u > w) { const t = u; u = w; w = t; }
                    if (g < u) g += (u - g) * k; else if (g > w) g += (w - g) * k;
                    u = mid[p + 2]; w = mid[q + 2];
                    if (u > w) { const t = u; u = w; w = t; }
                    if (b < u) b += (u - b) * k; else if (b > w) b += (w - b) * k;
                    u = mid[p + 3]; w = mid[q + 3];
                    if (u > w) { const t = u; u = w; w = t; }
                    if (a < u) a += (u - a) * k; else if (a > w) a += (w - a) * k;
                }
                const d = (o + x) * 4;
                if (a > 0.5) {
                    out[d] = r / a; out[d + 1] = g / a; out[d + 2] = b / a; out[d + 3] = a;
                }
            }
        }
    }
    return out;
}

/** For scale 1. */
function copyWindow(src: Uint8ClampedArray, sw: number, sh: number, mx: AxisMap, my: AxisMap, win: Window): Uint8ClampedArray {
    const out = new Uint8ClampedArray(win.width * win.height * 4);
    const s32 = new Uint32Array(src.buffer, src.byteOffset, sw * sh), d32 = new Uint32Array(out.buffer);
    const dx = Math.round(mx.b + 0.5), dy = Math.round(my.b + 0.5);
    for (let y = 0; y < win.height; y++) {
        const sy = clampIndex(win.y + y + dy, sh) * sw;
        for (let x = 0; x < win.width; x++) d32[y * win.width + x] = s32[sy + clampIndex(win.x + x + dx, sw)];
    }
    return out;
}

/**
 * The picture for a window of a render, RGBA with plain alpha, rows from the top. A render at
 * scale 1 copies the source pixels and is not sharpened. `options` applies to "lanczos-sharp" only.
 */
export function resampleCpu(
    src: Uint8ClampedArray, sw: number, sh: number,
    mx: AxisMap, my: AxisMap, win: Window, renderWidth: number, renderHeight: number,
    method: Exclude<ResampleMethod, "bilinear">, options?: ResampleOptions,
): Uint8ClampedArray {
    if (isPixelCopy(mx) && isPixelCopy(my)) return copyWindow(src, sw, sh, mx, my, win);
    if (method === "lanczos") return resizeWindow(src, sw, sh, mx, my, win, 0);
    const { antiRing, clampSharpen } = resolveResampleOptions(options);
    // The sharpening reads one pixel around the window
    const ex0 = Math.max(0, win.x - 1), ey0 = Math.max(0, win.y - 1);
    const ex1 = Math.min(renderWidth, win.x + win.width + 1), ey1 = Math.min(renderHeight, win.y + win.height + 1);
    const ew = ex1 - ex0, eh = ey1 - ey0;
    const res = resizeWindow(src, sw, sh, mx, my, { x: ex0, y: ey0, width: ew, height: eh }, antiRing);
    const out = new Uint8ClampedArray(win.width * win.height * 4);
    const { weight, divide } = sharpenTables();
    const lastX = renderWidth - 1, lastY = renderHeight - 1;
    // Offsets in `res` of the left, own and right columns, clamped at the render's edges and not the window's
    const colL = new Int32Array(win.width), colE = new Int32Array(win.width), colR = new Int32Array(win.width);
    for (let x = 0; x < win.width; x++) {
        const rx = win.x + x, l = rx - 1, r = rx + 1;
        colL[x] = ((l < 0 ? 0 : l > lastX ? lastX : l) - ex0) * 4;
        colE[x] = ((rx < 0 ? 0 : rx > lastX ? lastX : rx) - ex0) * 4;
        colR[x] = ((r < 0 ? 0 : r > lastX ? lastX : r) - ex0) * 4;
    }
    const ew4 = ew * 4;
    for (let y = 0; y < win.height; y++) {
        const ry = win.y + y, u = ry - 1, dn = ry + 1;
        const rowE = ((ry < 0 ? 0 : ry > lastY ? lastY : ry) - ey0) * ew4;
        const rowB = ((u < 0 ? 0 : u > lastY ? lastY : u) - ey0) * ew4;
        const rowH = ((dn < 0 ? 0 : dn > lastY ? lastY : dn) - ey0) * ew4;
        let o = y * win.width * 4;
        for (let x = 0; x < win.width; x++, o += 4) {
            const ce = colE[x], e = rowE + ce, b = rowB + ce, h = rowH + ce, d = rowE + colL[x], f = rowE + colR[x];
            for (let c = 0; c < 3; c++) {
                // sharpenValue(), inlined
                const ve = res[e + c], vb = res[b + c], vh = res[h + c], vd = res[d + c], vf = res[f + c];
                let mn = ve, mxv = ve;
                if (vb < mn) mn = vb; else if (vb > mxv) mxv = vb;
                if (vh < mn) mn = vh; else if (vh > mxv) mxv = vh;
                if (vd < mn) mn = vd; else if (vd > mxv) mxv = vd;
                if (vf < mn) mn = vf; else if (vf > mxv) mxv = vf;
                const t = (mn << 8) | mxv;
                const v = (ve + (vb + vh + vd + vf) * weight[t]) / divide[t];
                out[o + c] = !clampSharpen ? v : v < mn ? mn : v > mxv ? mxv : v;
            }
            out[o + 3] = res[e + 3];
        }
    }
    return out;
}

/** The source rectangle (inclusive) a window reads, with the sharpening's margin. */
export function sourceRegion(mx: AxisMap, my: AxisMap, win: Window, sw: number, sh: number): { x0: number; x1: number; y0: number; y1: number } {
    const [x0, x1] = sourceSpan(win.x - 1, win.x + win.width, mx, sw);
    const [y0, y1] = sourceSpan(win.y - 1, win.y + win.height, my, sh);
    return { x0, x1, y0, y1 };
}

export { toByte };
