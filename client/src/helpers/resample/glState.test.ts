import { describe, expect, it } from "vitest";
import { planWindows, withOwnState } from "./gl";
import { kernelSize, type AxisMap } from "./kernel";

/**
 * A WebGL2 context reduced to the state the filter saves, sets and restores:
 * enough to see that a render starts from the state it needs whatever another
 * pass left, and leaves the context as it found it.
 */
function fakeGl() {
    let n = 0x8000;
    const names = [
        "BLEND", "CULL_FACE", "DEPTH_TEST", "DITHER", "POLYGON_OFFSET_FILL", "RASTERIZER_DISCARD", "SAMPLE_ALPHA_TO_COVERAGE", "SAMPLE_COVERAGE", "SCISSOR_TEST", "STENCIL_TEST",
        "UNPACK_ALIGNMENT", "UNPACK_FLIP_Y_WEBGL", "UNPACK_PREMULTIPLY_ALPHA_WEBGL", "UNPACK_COLORSPACE_CONVERSION_WEBGL", "UNPACK_ROW_LENGTH", "UNPACK_SKIP_ROWS",
        "UNPACK_SKIP_PIXELS", "UNPACK_IMAGE_HEIGHT", "UNPACK_SKIP_IMAGES", "PACK_ALIGNMENT", "PACK_ROW_LENGTH", "PACK_SKIP_ROWS", "PACK_SKIP_PIXELS",
        "COLOR_WRITEMASK", "DRAW_FRAMEBUFFER_BINDING", "READ_FRAMEBUFFER_BINDING", "VIEWPORT", "CURRENT_PROGRAM", "VERTEX_ARRAY_BINDING", "ACTIVE_TEXTURE",
        "TEXTURE_BINDING_2D", "SAMPLER_BINDING", "PIXEL_UNPACK_BUFFER_BINDING", "PIXEL_PACK_BUFFER_BINDING", "PIXEL_UNPACK_BUFFER", "PIXEL_PACK_BUFFER",
        "FRAMEBUFFER", "DRAW_FRAMEBUFFER", "READ_FRAMEBUFFER", "TEXTURE_2D", "MAX_VIEWPORT_DIMS", "MAX_TEXTURE_SIZE",
    ];
    const K: Record<string, number> = {};
    for (const name of names) K[name] = n++;
    K.TEXTURE0 = 0x84c0;
    const caps = new Set<number>();
    const store = new Map<number, number | boolean>([
        [K.UNPACK_ALIGNMENT, 4], [K.UNPACK_FLIP_Y_WEBGL, false], [K.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false], [K.UNPACK_COLORSPACE_CONVERSION_WEBGL, 0x9244],
        [K.UNPACK_ROW_LENGTH, 0], [K.UNPACK_SKIP_ROWS, 0], [K.UNPACK_SKIP_PIXELS, 0], [K.UNPACK_IMAGE_HEIGHT, 0], [K.UNPACK_SKIP_IMAGES, 0],
        [K.PACK_ALIGNMENT, 4], [K.PACK_ROW_LENGTH, 0], [K.PACK_SKIP_ROWS, 0], [K.PACK_SKIP_PIXELS, 0],
    ]);
    const s = {
        mask: [true, true, true, true], drawFb: null as object | null, readFb: null as object | null, viewport: [0, 0, 1, 1],
        program: null as object | null, vao: null as object | null, active: K.TEXTURE0, textures: new Map<number, object | null>(), samplers: new Map<number, object | null>(),
        unpack: null as object | null, pack: null as object | null,
    };
    const gl = {
        ...K,
        isContextLost: () => false,
        flush: () => undefined,
        createVertexArray: () => ({ ours: true }),
        isEnabled: (c: number) => caps.has(c),
        enable: (c: number) => { caps.add(c); },
        disable: (c: number) => { caps.delete(c); },
        colorMask: (r: boolean, g: boolean, b: boolean, a: boolean) => { s.mask = [r, g, b, a]; },
        pixelStorei: (k: number, v: number | boolean) => { store.set(k, v); },
        bindBuffer: (t: number, b: object | null) => { if (t === K.PIXEL_UNPACK_BUFFER) s.unpack = b; else s.pack = b; },
        bindFramebuffer: (t: number, fb: object | null) => {
            if (t !== K.READ_FRAMEBUFFER) s.drawFb = fb;
            if (t !== K.DRAW_FRAMEBUFFER) s.readFb = fb;
        },
        viewport: (x: number, y: number, w: number, h: number) => { s.viewport = [x, y, w, h]; },
        useProgram: (p: object | null) => { s.program = p; },
        bindVertexArray: (v: object | null) => { s.vao = v; },
        activeTexture: (u: number) => { s.active = u; },
        bindTexture: (_t: number, tex: object | null) => { s.textures.set(s.active, tex); },
        bindSampler: (u: number, sm: object | null) => { s.samplers.set(K.TEXTURE0 + u, sm); },
        getParameter: (p: number): unknown => {
            if (store.has(p)) return store.get(p);
            switch (p) {
                case K.COLOR_WRITEMASK: return [...s.mask];
                case K.DRAW_FRAMEBUFFER_BINDING: return s.drawFb;
                case K.READ_FRAMEBUFFER_BINDING: return s.readFb;
                case K.VIEWPORT: return Int32Array.from(s.viewport);
                case K.CURRENT_PROGRAM: return s.program;
                case K.VERTEX_ARRAY_BINDING: return s.vao;
                case K.ACTIVE_TEXTURE: return s.active;
                case K.TEXTURE_BINDING_2D: return s.textures.get(s.active) ?? null;
                case K.SAMPLER_BINDING: return s.samplers.get(s.active) ?? null;
                case K.PIXEL_UNPACK_BUFFER_BINDING: return s.unpack;
                case K.PIXEL_PACK_BUFFER_BINDING: return s.pack;
                case K.MAX_VIEWPORT_DIMS: return Int32Array.from([16384, 16384]);
                case K.MAX_TEXTURE_SIZE: return 16384;
            }
            throw new Error(`unknown parameter ${p}`);
        },
    };
    const snapshot = () => ({
        caps: [...caps].sort(), store: [...store.entries()].sort((a, b) => a[0] - b[0]), mask: [...s.mask], drawFb: s.drawFb, readFb: s.readFb,
        viewport: [...s.viewport], program: s.program, vao: s.vao, active: s.active,
        // A unit bound to nothing reads the same as a unit never touched
        textures: [...s.textures.entries()].filter((e) => e[1]).sort((a, b) => a[0] - b[0]), samplers: [...s.samplers.entries()].filter((e) => e[1]).sort((a, b) => a[0] - b[0]),
        unpack: s.unpack, pack: s.pack,
    });
    return { gl: gl as unknown as WebGL2RenderingContext, K, caps, store, s, snapshot };
}

describe("the filter's state in a shared context", () => {
    it("starts from the state it needs whatever was left, and puts back what it found", async () => {
        const f = fakeGl();
        const { gl, K } = f;
        // Hostile state, as another pass could leave it
        for (const c of ["BLEND", "CULL_FACE", "DEPTH_TEST", "DITHER", "SCISSOR_TEST", "STENCIL_TEST", "RASTERIZER_DISCARD", "SAMPLE_COVERAGE"]) gl.enable(K[c]);
        gl.colorMask(false, true, false, false);
        gl.pixelStorei(K.UNPACK_FLIP_Y_WEBGL, true);
        gl.pixelStorei(K.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.pixelStorei(K.UNPACK_ROW_LENGTH, 17);
        gl.pixelStorei(K.UNPACK_SKIP_PIXELS, 3);
        gl.pixelStorei(K.UNPACK_COLORSPACE_CONVERSION_WEBGL, 0);
        gl.pixelStorei(K.PACK_ROW_LENGTH, 9);
        const theirs = { fb: { fb: 1 }, read: { fb: 2 }, program: { p: 1 }, vao: { v: 1 }, tex0: { t: 0 }, tex1: { t: 1 }, sampler: { s: 1 }, pbo: { b: 1 } };
        gl.bindFramebuffer(K.DRAW_FRAMEBUFFER, theirs.fb as WebGLFramebuffer);
        gl.bindFramebuffer(K.READ_FRAMEBUFFER, theirs.read as WebGLFramebuffer);
        gl.viewport(3, 4, 50, 60);
        gl.useProgram(theirs.program as WebGLProgram);
        gl.bindVertexArray(theirs.vao as WebGLVertexArrayObject);
        gl.activeTexture(K.TEXTURE0);
        gl.bindTexture(K.TEXTURE_2D, theirs.tex0 as WebGLTexture);
        gl.bindSampler(0, theirs.sampler as WebGLSampler);
        gl.activeTexture(K.TEXTURE0 + 1);
        gl.bindTexture(K.TEXTURE_2D, theirs.tex1 as WebGLTexture);
        gl.bindBuffer(K.PIXEL_UNPACK_BUFFER, theirs.pbo as WebGLBuffer);
        gl.activeTexture(K.TEXTURE0 + 5);
        const before = f.snapshot();

        await withOwnState(gl, () => {
            // What our passes need
            expect(f.caps.size).toBe(0);
            expect(f.s.mask).toEqual([true, true, true, true]);
            expect(f.store.get(K.UNPACK_FLIP_Y_WEBGL)).toBe(false);
            expect(f.store.get(K.UNPACK_PREMULTIPLY_ALPHA_WEBGL)).toBe(false);
            expect(f.store.get(K.UNPACK_ROW_LENGTH)).toBe(0);
            expect(f.store.get(K.UNPACK_SKIP_PIXELS)).toBe(0);
            expect(f.store.get(K.UNPACK_COLORSPACE_CONVERSION_WEBGL)).toBe(0x9244);
            expect(f.store.get(K.PACK_ROW_LENGTH)).toBe(0);
            expect(f.s.unpack).toBeNull();
            expect(f.s.vao).toEqual({ ours: true });
            expect(f.s.samplers.get(K.TEXTURE0)).toBeNull();
            expect(f.s.samplers.get(K.TEXTURE0 + 1)).toBeNull();
            // and a render of ours changes bindings freely
            gl.bindFramebuffer(K.FRAMEBUFFER, { mine: 1 } as WebGLFramebuffer);
            gl.activeTexture(K.TEXTURE0 + 1);
            gl.bindTexture(K.TEXTURE_2D, { mine: 2 } as WebGLTexture);
            gl.viewport(0, 0, 7, 7);
            gl.useProgram({ mine: 3 } as WebGLProgram);
        });
        expect(f.snapshot()).toEqual(before);
    });

    it("puts the state back when the render throws", async () => {
        const f = fakeGl();
        const { gl, K } = f;
        gl.enable(K.SCISSOR_TEST);
        gl.viewport(1, 2, 3, 4);
        const before = f.snapshot();
        await expect(withOwnState(gl, () => { gl.viewport(0, 0, 9, 9); throw new Error("boom"); })).rejects.toThrow("boom");
        expect(f.snapshot()).toEqual(before);
    });
});

describe("planWindows", () => {
    const cover = (parts: [number, number][], n: number) => {
        expect(parts[0][0]).toBe(0);
        expect(parts[parts.length - 1][1]).toBe(n);
        for (let i = 1; i < parts.length; i++) expect(parts[i][0]).toBe(parts[i - 1][1]);
    };

    it("keeps the intermediate of a band within the byte limit, the bands covering the area", () => {
        const m: AxisMap = { a: 1 / 2, b: -0.5 };
        const e = { x: 0, y: 0, width: 3260, height: 4441 };
        for (const bytes of [16, 64].map((mb) => mb * 1024 * 1024)) {
            const p = planWindows(e, m, m, 1630, 2221, 16384, bytes, true);
            expect(p.strips).toHaveLength(1);
            cover(p.bands.map((b) => [b.b0, b.b1]), e.height);
            for (const b of p.bands) expect((b.r1 - b.r0 + 1) * 16 * e.width).toBeLessThanOrEqual(bytes);
        }
        expect(planWindows(e, m, m, 1630, 2221, 16384, 16 * 1024 * 1024, true).bands.length)
            .toBeGreaterThan(planWindows(e, m, m, 1630, 2221, 16384, 64 * 1024 * 1024, true).bands.length);
    });

    it("cuts strips of columns when the source read is wider than the card's limit", () => {
        // A 9000 px wide source reduced to 3000 px on a card that reads 4096
        const m: AxisMap = { a: 3, b: 1 };
        const e = { x: 0, y: 0, width: 3000, height: 200 };
        const p = planWindows(e, m, { a: 3, b: 1 }, 9000, 600, 4096, 16 * 1024 * 1024, false);
        expect(p.strips.length).toBeGreaterThan(1);
        cover(p.strips.map((s) => [s.c0, s.c1]), e.width);
        for (const s of p.strips) {
            expect(s.sx1 - s.sx0 + 1).toBeLessThanOrEqual(4096);
            expect(s.c1 - s.c0).toBeLessThanOrEqual(4096);
        }
        expect(p.sizeX).toBe(kernelSize(3).size);
        // Whole on the card, the source columns do not limit the strips
        expect(() => planWindows(e, m, m, 9000, 600, 4096, 16 * 1024 * 1024, true)).not.toThrow();
    });

    it("refuses a cut that cannot fit", () => {
        const m: AxisMap = { a: 1, b: -0.5 };
        expect(() => planWindows({ x: 0, y: 0, width: 10, height: 10 }, m, { a: 600, b: 0 }, 10, 6000, 64, 1024, false)).toThrow();
    });
});
