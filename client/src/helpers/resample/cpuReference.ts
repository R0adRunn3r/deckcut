/**
 * Plain, slow version of cpu.ts, which the tests compare with it value for value. Used only by
 * tests and the dev bench.
 */
import {
    guard, isPixelCopy, kernelSize, lanczos, resolveResampleOptions, sharpenValue,
    type AxisMap, type ResampleMethod, type ResampleOptions,
} from "./kernel";
import type { Window } from "./cpu";

interface Taps { start: Int32Array; near: Int32Array; size: number; weights: Float32Array; enlarging: boolean }

function taps(lo: number, n: number, map: AxisMap): Taps {
    const { stretch, size } = kernelSize(map.a);
    const start = new Int32Array(n), near = new Int32Array(n);
    const weights = new Float32Array(n * size);
    for (let i = 0; i < n; i++) {
        const centre = (lo + i + 0.5) * map.a + map.b;
        const first = Math.floor(centre) - (size >> 1);
        start[i] = first;
        near[i] = Math.floor(centre);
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

function resizeWindow(src: Uint8ClampedArray, sw: number, sh: number, mx: AxisMap, my: AxisMap, win: Window, antiRing: number): Uint8ClampedArray {
    const dw = win.width, dh = win.height;
    const out = new Uint8ClampedArray(dw * dh * 4);
    const tx = taps(win.x, dw, mx), ty = taps(win.y, dh, my);
    const ringX = antiRing > 0 && tx.enlarging, ringY = antiRing > 0 && ty.enlarging;
    const k = antiRing;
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
        for (let y = top; y <= bottom; y++) {
            const row = y * sw * 4, m = (y - top) * dw;
            for (let x = 0; x < dw; x++) {
                let r = 0, g = 0, b = 0, a = 0;
                const w0 = x * tx.size, first = tx.start[x];
                for (let t = 0; t < tx.size; t++) {
                    const s = row + clampIndex(first + t, sw) * 4;
                    const alpha = src[s + 3] * tx.weights[w0 + t];
                    r += src[s] * alpha;
                    g += src[s + 1] * alpha;
                    b += src[s + 2] * alpha;
                    a += alpha;
                }
                if (ringX) {
                    const p = row + clampIndex(tx.near[x], sw) * 4, q = row + clampIndex(tx.near[x] + 1, sw) * 4;
                    const pa = src[p + 3], qa = src[q + 3];
                    r = guard(r, src[p] * pa, src[q] * qa, k);
                    g = guard(g, src[p + 1] * pa, src[q + 1] * qa, k);
                    b = guard(b, src[p + 2] * pa, src[q + 2] * qa, k);
                    a = guard(a, pa, qa, k);
                }
                const d = (m + x) * 4;
                mid[d] = r; mid[d + 1] = g; mid[d + 2] = b; mid[d + 3] = a;
            }
        }
        for (let y = y0; y < y1; y++) {
            const w0 = y * ty.size, first = ty.start[y];
            const p0 = (clampIndex(ty.near[y], sh) - top) * dw, q0 = (clampIndex(ty.near[y] + 1, sh) - top) * dw;
            for (let x = 0; x < dw; x++) {
                let r = 0, g = 0, b = 0, a = 0;
                for (let t = 0; t < ty.size; t++) {
                    const s = ((clampIndex(first + t, sh) - top) * dw + x) * 4;
                    const w = ty.weights[w0 + t];
                    r += mid[s] * w; g += mid[s + 1] * w; b += mid[s + 2] * w; a += mid[s + 3] * w;
                }
                if (ringY) {
                    const p = (p0 + x) * 4, q = (q0 + x) * 4;
                    r = guard(r, mid[p], mid[q], k);
                    g = guard(g, mid[p + 1], mid[q + 1], k);
                    b = guard(b, mid[p + 2], mid[q + 2], k);
                    a = guard(a, mid[p + 3], mid[q + 3], k);
                }
                const d = (y * dw + x) * 4;
                if (a > 0.5) {
                    out[d] = r / a; out[d + 1] = g / a; out[d + 2] = b / a; out[d + 3] = a;
                }
            }
        }
    }
    return out;
}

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

export function resampleCpuReference(
    src: Uint8ClampedArray, sw: number, sh: number,
    mx: AxisMap, my: AxisMap, win: Window, renderWidth: number, renderHeight: number,
    method: Exclude<ResampleMethod, "bilinear">, options?: ResampleOptions,
): Uint8ClampedArray {
    const opt = resolveResampleOptions(options);
    if (isPixelCopy(mx) && isPixelCopy(my)) return copyWindow(src, sw, sh, mx, my, win);
    if (method === "lanczos") return resizeWindow(src, sw, sh, mx, my, win, 0);
    const ex0 = Math.max(0, win.x - 1), ey0 = Math.max(0, win.y - 1);
    const ex1 = Math.min(renderWidth, win.x + win.width + 1), ey1 = Math.min(renderHeight, win.y + win.height + 1);
    const ew = ex1 - ex0, eh = ey1 - ey0;
    const res = resizeWindow(src, sw, sh, mx, my, { x: ex0, y: ey0, width: ew, height: eh }, opt.antiRing);
    const out = new Uint8ClampedArray(win.width * win.height * 4);
    const at = (x: number, y: number) => ((clampIndex(y, renderHeight) - ey0) * ew + (clampIndex(x, renderWidth) - ex0)) * 4;
    for (let y = 0; y < win.height; y++) {
        const ry = win.y + y;
        for (let x = 0; x < win.width; x++) {
            const rx = win.x + x;
            const e = at(rx, ry), b = at(rx, ry - 1), h = at(rx, ry + 1), d = at(rx - 1, ry), f = at(rx + 1, ry);
            const o = (y * win.width + x) * 4;
            for (let c = 0; c < 3; c++) out[o + c] = sharpenValue(res[e + c], res[b + c], res[h + c], res[d + c], res[f + c], opt.clampSharpen);
            out[o + 3] = res[e + 3];
        }
    }
    return out;
}
