import { describe, expect, it } from "vitest";
import {
    DEFAULT_RESAMPLE_OPTIONS, isResampleMethod, kernelSize, lanczos, resampleKey, resolveResampleOptions, sharpenTables, sharpenValue,
    tapsAt, toByte, type AxisMap, type ResampleOptions,
} from "./kernel";
import { resampleCpu } from "./cpu";
import { resampleCpuReference } from "./cpuReference";
import { bleedGeometry, pictureMapping, shaderPictureBox } from "../webglImageProcessing";
import { cardPixelSize } from "../pdf/pageLayout";
import { preparedRenderKey, renderKeyOf } from "../bleedFill";

function rnd(seed: number) {
    let s = seed >>> 0;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** Flat blocks, steps and noise, optionally with transparent and half-transparent areas. */
function picture(w: number, h: number, seed: number, alpha = false): Uint8ClampedArray {
    const r = rnd(seed), out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        out[i] = ((x >> 3) + (y >> 2)) % 3 * 100 + r() * 40;
        out[i + 1] = (x * 7 + y * 3) % 256;
        out[i + 2] = r() * 255;
        out[i + 3] = alpha ? (x < w / 3 ? 0 : x < w / 2 ? 128 + r() * 100 : 255) : 255;
    }
    return out;
}

const whole = (w: number, h: number) => ({ x: 0, y: 0, width: w, height: h });
const crop = (data: Uint8ClampedArray, w: number, x: number, y: number, cw: number, ch: number) => {
    const out = new Uint8ClampedArray(cw * ch * 4);
    for (let j = 0; j < ch; j++) out.set(data.subarray(((y + j) * w + x) * 4, ((y + j) * w + x + cw) * 4), j * cw * 4);
    return out;
};

describe("resample kernel", () => {
    it("is a three-lobe Lanczos: 1 at 0, 0 at the other whole numbers and beyond three", () => {
        expect(lanczos(0)).toBe(1);
        for (const x of [1, 2, -1, -2]) expect(Math.abs(lanczos(x))).toBeLessThan(1e-12);
        expect(lanczos(3)).toBe(0);
        expect(lanczos(-3.5)).toBe(0);
    });

    it("has 7 taps enlarging and a kernel stretched by the ratio reducing; weights sum to 1", () => {
        expect(kernelSize(0.25).size).toBe(7);
        expect(kernelSize(4).size).toBe(25);
        for (const map of [{ a: 0.37, b: -0.5 }, { a: 3.3, b: 1.2 }] as AxisMap[]) {
            for (let x = 0; x < 20; x++) {
                const { weights } = tapsAt(x, map);
                expect(weights.reduce((s, w) => s + w, 0)).toBeCloseTo(1, 12);
            }
        }
    });

    it("rounds as a Uint8ClampedArray does", () => {
        const u = new Uint8ClampedArray(1);
        for (const v of [-3, 0, 0.5, 1.5, 2.5, 127.49, 127.5, 128.5, 254.5, 255.2, 300]) {
            u[0] = v;
            expect(toByte(v)).toBe(u[0]);
        }
    });

    it("knows its method names", () => {
        expect(isResampleMethod("lanczos-sharp")).toBe(true);
        expect(isResampleMethod("lanczos")).toBe(true);
        expect(isResampleMethod("bilinear")).toBe(true);
        expect(isResampleMethod("bicubic")).toBe(false);
    });
});

describe("resampleCpu", () => {
    const cases: [number, number, number, boolean][] = [[31, 23, 2.37, false], [40, 30, 0.43, true], [17, 13, 6.5, true]];
    for (const [sw, sh, scale, alpha] of cases) {
        for (const method of ["lanczos-sharp", "lanczos"] as const) {
            it(`gives a window exactly as its part of the whole render (x${scale}, ${method})`, () => {
                const src = picture(sw, sh, sw * 7 + sh, alpha);
                // A render with the picture offset by a fraction of a pixel, as a face lays it out
                const mx: AxisMap = { a: 1 / scale, b: -0.5 - 2.3 / scale };
                const my: AxisMap = { a: 1 / scale, b: -0.5 - 1.7 / scale };
                const rw = Math.round(sw * scale) + 5, rh = Math.round(sh * scale) + 4;
                const all = resampleCpu(src, sw, sh, mx, my, whole(rw, rh), rw, rh, method);
                const r = rnd(rw + rh);
                for (let n = 0; n < 6; n++) {
                    const x = Math.floor(r() * (rw - 4)), y = Math.floor(r() * (rh - 4));
                    const w = 1 + Math.floor(r() * (rw - x - 1)), h = 1 + Math.floor(r() * (rh - y - 1));
                    const part = resampleCpu(src, sw, sh, mx, my, { x, y, width: w, height: h }, rw, rh, method);
                    expect(part).toEqual(crop(all, rw, x, y, w, h));
                }
            });
        }
    }

    it("copies the source pixels at scale 1 on whole pixels (no sharpening)", () => {
        const src = picture(20, 15, 3);
        const id: AxisMap = { a: 1, b: -0.5 };
        for (const method of ["lanczos-sharp", "lanczos"] as const) {
            expect(resampleCpu(src, 20, 15, id, id, whole(20, 15), 20, 15, method)).toEqual(src);
        }
    });

    it("puts no dark fringe where the picture meets transparency", () => {
        // White, its left part fully transparent with black colour underneath
        const w = 24, h = 8, src = new Uint8ClampedArray(w * h * 4);
        for (let i = 0; i < w * h; i++) {
            const x = i % w;
            src.set(x < 10 ? [0, 0, 0, 0] : [255, 255, 255, 255], i * 4);
        }
        for (const method of ["lanczos-sharp", "lanczos"] as const) {
            const map: AxisMap = { a: 1 / 3.4, b: -0.5 };
            const out = resampleCpu(src, w, h, map, map, whole(80, 27), 80, 27, method);
            for (let i = 0; i < 80 * 27; i++) {
                if (out[i * 4 + 3] > 0) expect(Math.min(out[i * 4], out[i * 4 + 1], out[i * 4 + 2])).toBeGreaterThanOrEqual(254);
            }
        }
    });

    it("smooths when reducing (a one-pixel checkerboard becomes even grey)", () => {
        const w = 64, src = new Uint8ClampedArray(w * w * 4);
        for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
            const v = (x + y) % 2 ? 255 : 0;
            src.set([v, v, v, 255], (y * w + x) * 4);
        }
        const map: AxisMap = { a: 4, b: 1.5 };
        const out = resampleCpu(src, w, w, map, map, whole(16, 16), 16, 16, "lanczos");
        for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) {
            expect(Math.abs(out[(y * 16 + x) * 4] - 127.5)).toBeLessThan(3);
        }
    });

    it("draws no halo next to an edge when enlarging (the plain filter does)", () => {
        const w = 16, h = 4, src = new Uint8ClampedArray(w * h * 4);
        for (let i = 0; i < w * h; i++) {
            const v = i % w < 8 ? 64 : 192;
            src.set([v, v, v, 255], i * 4);
        }
        const map: AxisMap = { a: 0.25, b: -0.5 + 0.125 };
        const overshoot = (method: "lanczos" | "lanczos-sharp") => {
            const out = resampleCpu(src, w, h, map, { a: 0.25, b: -0.5 + 0.125 }, whole(64, 16), 64, 16, method);
            let worst = 0;
            for (let x = 0; x < 64; x++) {
                const v = out[(8 * 64 + x) * 4];
                worst = Math.max(worst, 64 - v, v - 192);
            }
            return worst;
        };
        expect(overshoot("lanczos")).toBeGreaterThan(5);
        // The guard pulls all the way and the sharpening stays within its neighbours: no halo at all
        expect(overshoot("lanczos-sharp")).toBe(0);
    });
});

describe("resampleCpu against the plain version (cpuReference.ts), value for value", () => {
    /** Candidscale's photograph values, Deckcut's (the defaults) and two more. */
    const OPTIONS: (ResampleOptions | undefined)[] = [undefined, { antiRing: 0.7, clampSharpen: false }, { antiRing: 0, clampSharpen: true }, { antiRing: 0.35, clampSharpen: false }];
    const label = (o: ResampleOptions | undefined) => (o ? `guard ${o.antiRing}, ${o.clampSharpen ? "limited" : "free"}` : "defaults");
    // [source w, h, scale x, scale y, transparency, picture offset in output pixels]
    const cases: [string, number, number, number, number, boolean, number][] = [
        ["enlarge x2.37, opaque", 61, 47, 2.37, 2.37, false, 2.3],
        ["enlarge x6.5, transparent areas", 23, 19, 6.5, 6.5, true, 1.7],
        ["card thumbnail to 1200 dpi (x14.88)", 12, 9, 14.88, 14.88, false, 0],
        ["reduce x0.43, transparent areas", 90, 70, 0.43, 0.43, true, 0.4],
        ["reduce x0.2", 150, 120, 0.2, 0.2, false, 0],
        ["non-integer, different per axis (x1.997, x0.997)", 70, 90, 1.997, 0.997, true, 17.3],
        ["scale 1 shifted by a fraction of a pixel (filtered, not copied)", 40, 30, 1, 1, true, 0.37],
        ["scale 1 on whole pixels (copied)", 40, 30, 1, 1, true, 0],
    ];
    for (const [name, sw, sh, sx, sy, alpha, off] of cases) {
        for (const method of ["lanczos-sharp", "lanczos"] as const) {
            for (const opt of method === "lanczos" ? [undefined] : OPTIONS) {
                it(`${name}, ${method}, ${label(opt)}: whole render and windows`, () => {
                    const src = picture(sw, sh, sw * 31 + sh, alpha);
                    const mx: AxisMap = { a: 1 / sx, b: -0.5 - off / sx };
                    const my: AxisMap = { a: 1 / sy, b: -0.5 - off / sy };
                    const rw = Math.round(sw * sx + 2 * off), rh = Math.round(sh * sy + 2 * off);
                    expect(resampleCpu(src, sw, sh, mx, my, whole(rw, rh), rw, rh, method, opt))
                        .toEqual(resampleCpuReference(src, sw, sh, mx, my, whole(rw, rh), rw, rh, method, opt));
                    const r = rnd(rw * 3 + rh);
                    for (let n = 0; n < 5; n++) {
                        const x = Math.floor(r() * (rw - 2)), y = Math.floor(r() * (rh - 2));
                        const win = { x, y, width: 1 + Math.floor(r() * (rw - x - 1)), height: 1 + Math.floor(r() * (rh - y - 1)) };
                        expect(resampleCpu(src, sw, sh, mx, my, win, rw, rh, method, opt))
                            .toEqual(resampleCpuReference(src, sw, sh, mx, my, win, rw, rh, method, opt));
                    }
                });
            }
        }
    }

    it("a larger picture with hard edges and flat areas, both settings", () => {
        // Flat blocks, one-pixel lines and steps: every branch of the guard and the sharpening's limit
        const sw = 110, sh = 80, src = new Uint8ClampedArray(sw * sh * 4);
        for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
            const i = (y * sw + x) * 4, line = x % 17 === 0 || y % 13 === 0;
            const v = line ? 10 : ((x >> 4) + (y >> 4)) % 2 ? 245 : 120;
            src.set([v, 255 - v, (x * y) & 255, x > 140 ? (y * 9) & 255 : 255], i);
        }
        const m: AxisMap = { a: 1 / 3.31, b: -0.5 };
        const rw = Math.round(sw * 3.31), rh = Math.round(sh * 3.31);
        for (const opt of OPTIONS) {
            expect(resampleCpu(src, sw, sh, m, m, whole(rw, rh), rw, rh, "lanczos-sharp", opt))
                .toEqual(resampleCpuReference(src, sw, sh, m, m, whole(rw, rh), rw, rh, "lanczos-sharp", opt));
        }
    });
});

describe("filter options", () => {
    const src = picture(31, 23, 5, true);
    const m: AxisMap = { a: 1 / 2.6, b: -0.5 };
    const run = (opt?: ResampleOptions) => resampleCpu(src, 31, 23, m, m, whole(81, 60), 81, 60, "lanczos-sharp", opt);

    it("default to Deckcut's: guard 1, sharpening limited", () => {
        expect(DEFAULT_RESAMPLE_OPTIONS).toEqual({ antiRing: 1, clampSharpen: true });
        expect(resolveResampleOptions(undefined)).toEqual(DEFAULT_RESAMPLE_OPTIONS);
        expect(resolveResampleOptions({})).toEqual(DEFAULT_RESAMPLE_OPTIONS);
        expect(resolveResampleOptions({ antiRing: Number.NaN })).toEqual(DEFAULT_RESAMPLE_OPTIONS);
        expect(resolveResampleOptions({ antiRing: 3, clampSharpen: false })).toEqual({ antiRing: 1, clampSharpen: false });
        expect(resolveResampleOptions({ antiRing: -1 })).toEqual({ antiRing: 0, clampSharpen: true });
        const plain = run();
        expect(run({})).toEqual(plain);
        expect(run({ antiRing: 1, clampSharpen: true })).toEqual(plain);
    });

    it("change the picture when set otherwise (Candidscale's photograph values)", () => {
        expect(run({ antiRing: 0.7, clampSharpen: false })).not.toEqual(run());
        expect(run({ antiRing: 0.7 })).not.toEqual(run());
        expect(run({ clampSharpen: false })).not.toEqual(run());
    });

    it("leave the plain filter and the copy at scale 1 alone", () => {
        const a = resampleCpu(src, 31, 23, m, m, whole(81, 60), 81, 60, "lanczos");
        expect(resampleCpu(src, 31, 23, m, m, whole(81, 60), 81, 60, "lanczos", { antiRing: 0.7, clampSharpen: false })).toEqual(a);
        const id: AxisMap = { a: 1, b: -0.5 };
        expect(resampleCpu(src, 31, 23, id, id, whole(31, 23), 31, 23, "lanczos-sharp", { antiRing: 0.7, clampSharpen: false })).toEqual(src);
    });

    it("are part of the key a picture is cached by, and leave the key as it was with the defaults", () => {
        expect(resampleKey("lanczos-sharp")).toBe("lanczos-sharp");
        expect(resampleKey("lanczos-sharp", { antiRing: 1, clampSharpen: true })).toBe("lanczos-sharp");
        expect(resampleKey("lanczos", { antiRing: 0.7, clampSharpen: false })).toBe("lanczos");
        expect(resampleKey("bilinear", { antiRing: 0.7 })).toBe("bilinear");
        const keys = new Set([
            resampleKey("lanczos-sharp"), resampleKey("lanczos-sharp", { antiRing: 0.7 }), resampleKey("lanczos-sharp", { clampSharpen: false }),
            resampleKey("lanczos-sharp", { antiRing: 0.7, clampSharpen: false }), resampleKey("lanczos-sharp", { antiRing: 0.35, clampSharpen: false }),
        ]);
        expect(keys.size).toBe(5);
        expect(renderKeyOf("extend", resampleKey("lanczos-sharp"))).toBe("extend|lanczos-sharp");
        expect(renderKeyOf("extend", resampleKey("lanczos-sharp", { antiRing: 0.7, clampSharpen: false }))).not.toBe(renderKeyOf("extend", "lanczos-sharp"));
    });
});

describe("sharpening tables", () => {
    it("hold the very weights sharpenValue works out", () => {
        const { weight, divide } = sharpenTables();
        const r = rnd(99);
        const vals = () => {
            const pick = () => (r() < 0.2 ? [0, 1, 127, 128, 254, 255][Math.floor(r() * 6)] : Math.floor(r() * 256));
            return [pick(), pick(), pick(), pick(), pick()];
        };
        for (let n = 0; n < 20000; n++) {
            const [ve, vb, vh, vd, vf] = vals();
            const mn = Math.min(ve, vb, vh, vd, vf), mx = Math.max(ve, vb, vh, vd, vf);
            const t = (mn << 8) | mx;
            const v = (ve + (vb + vh + vd + vf) * weight[t]) / divide[t];
            expect(v).toBe(sharpenValue(ve, vb, vh, vd, vf, false));
            expect(v < mn ? mn : v > mx ? mx : v).toBe(sharpenValue(ve, vb, vh, vd, vf));
        }
    });
});

describe("exact face geometry", () => {
    for (const [bleed, dpi, inputBleed] of [[0, 1200, 0], [3, 2400, 0], [1.5, 600, 3.175], [2, 1800, 0]] as const) {
        it(`lays the face out as the page does (bleed ${bleed} mm, ${dpi} dpi, built in ${inputBleed} mm)`, () => {
            const g = bleedGeometry(745, 1040, bleed, { card: { widthMm: 63, heightMm: 88 }, unit: "mm", dpi, inputBleed, exact: true });
            const size = cardPixelSize(bleed, dpi, { cardWidthMm: 63, cardHeightMm: 88 });
            expect([g.finalWidth, g.finalHeight]).toEqual([size.width, size.height]);
            // The picture centred, its mapping onto the source's edges
            expect(g.picOffsetX * 2 + g.picWidth).toBeCloseTo(g.finalWidth, 6);
            const { mx } = pictureMapping(g, 1040);
            expect((g.picOffsetX) * mx.a + mx.b + 0.5).toBeCloseTo(g.picSrcOffsetX, 6);
            // The shaders' box: whole pixels, within half a pixel of the picture
            const box = shaderPictureBox(g, true);
            expect(Number.isInteger(box.x) && Number.isInteger(box.w)).toBe(true);
            expect(Math.abs(box.x - g.picOffsetX)).toBeLessThanOrEqual(0.5);
        });
    }
});

describe("render keys", () => {
    it("keep the fill key alone for bilinear (images prepared before keep their key)", () => {
        expect(renderKeyOf("extend", "bilinear")).toBe("extend");
        expect(renderKeyOf("extend", undefined)).toBe("extend");
        expect(preparedRenderKey({ generatedBleedFill: "mirror" })).toBe("mirror");
    });

    it("add the filter otherwise", () => {
        expect(renderKeyOf("extend", "lanczos-sharp")).toBe("extend|lanczos-sharp");
        expect(preparedRenderKey({ generatedBleedFill: "solid:#000000", generatedResample: "lanczos" })).toBe("solid:#000000|lanczos");
        expect(preparedRenderKey({})).not.toBe(renderKeyOf("extend", "lanczos-sharp"));
    });
});
