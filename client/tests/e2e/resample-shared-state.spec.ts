import { test, expect } from '@playwright/test';

/**
 * The print-resolution filter renders inside contexts the bleed, darkening and
 * tile passes share (helpers/resample/gl.ts). With hostile state left behind
 * by another pass (blending, a scissor, masked writes, culling, a sampler that
 * makes textures incomplete, a foreign vertex array, flipped and premultiplied
 * uploads, a bound unpack buffer, depth and stencil tests), it must give the
 * very same picture as in a clean context, and put every piece of that state
 * back.
 */
test('the filter gives the same picture whatever state another pass left, and puts it back', async ({ page }) => {
    await page.goto('/');
    // It looks inside a file of the source, which only a development server serves: a built app has it bundled
    const module = await page.request.get('/src/helpers/resample/gl.ts');
    test.skip(!(module.headers()['content-type'] ?? '').includes('javascript'), 'needs the development server: a built app does not serve its source files');
    const result = await page.evaluate(async () => {
        const gl = await import('/src/helpers/resample/gl.ts');
        const ctx = new OffscreenCanvas(64, 64).getContext('webgl2', { premultipliedAlpha: false, antialias: false, preserveDrawingBuffer: true });
        if (!ctx || !ctx.getExtension('EXT_color_buffer_float')) return { skipped: true };
        // A picture with flat blocks, edges, noise and transparency
        const w = 97, h = 131, data = new Uint8ClampedArray(w * h * 4);
        let seed = 3;
        for (let i = 0; i < w * h; i++) {
            seed = (seed * 1103515245 + 12345) & 0x7fffffff;
            const x = i % w, y = Math.floor(i / w), n = (seed >> 16) & 63;
            data.set([((x >> 3) + (y >> 4)) % 2 ? 30 + n : 220 - n, (x * 5 + y) & 255, 120 + n, x < 10 ? 0 : x < 20 ? 100 + n : 255], i * 4);
        }
        const bitmap = await createImageBitmap(new ImageData(data, w, h), { premultiplyAlpha: 'none' });
        const out: { name: string; differing: number; notRestored: string[]; error: number }[] = [];
        for (const method of ['lanczos-sharp', 'lanczos'] as const) {
            for (const source of [bitmap, { data, width: w, height: h }]) {
                const a = 1 / 2.37;
                const req = { source, mx: { a, b: -0.5 - 1.3 * a }, my: { a, b: -0.5 - 1.3 * a }, window: { x: 0, y: 0, width: 236, height: 316 }, renderWidth: 236, renderHeight: 316, method };
                let t = await gl.renderPicture(ctx, req);
                const clean = gl.readPicture(ctx, t, 236, 316);
                ctx.deleteTexture(t);
                ctx.enable(ctx.BLEND); ctx.blendFunc(ctx.ZERO, ctx.SRC_ALPHA);
                ctx.enable(ctx.SCISSOR_TEST); ctx.scissor(0, 0, 1, 1);
                ctx.colorMask(false, true, false, true);
                ctx.enable(ctx.CULL_FACE); ctx.cullFace(ctx.FRONT_AND_BACK);
                ctx.enable(ctx.DEPTH_TEST); ctx.depthFunc(ctx.NEVER);
                ctx.enable(ctx.STENCIL_TEST); ctx.stencilFunc(ctx.NEVER, 0, 0);
                ctx.enable(ctx.RASTERIZER_DISCARD);
                const sampler = ctx.createSampler()!;
                ctx.samplerParameteri(sampler, ctx.TEXTURE_MIN_FILTER, ctx.LINEAR_MIPMAP_LINEAR);
                ctx.bindSampler(0, sampler); ctx.bindSampler(1, sampler);
                const vao = ctx.createVertexArray()!;
                ctx.bindVertexArray(vao); ctx.enableVertexAttribArray(0); ctx.enableVertexAttribArray(3);
                ctx.pixelStorei(ctx.UNPACK_FLIP_Y_WEBGL, true); ctx.pixelStorei(ctx.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
                ctx.pixelStorei(ctx.UNPACK_ROW_LENGTH, 13); ctx.pixelStorei(ctx.UNPACK_ALIGNMENT, 8);
                const pbo = ctx.createBuffer()!;
                ctx.bindBuffer(ctx.PIXEL_UNPACK_BUFFER, pbo); ctx.bufferData(ctx.PIXEL_UNPACK_BUFFER, 64, ctx.STATIC_DRAW);
                ctx.viewport(1, 2, 3, 4);
                ctx.activeTexture(ctx.TEXTURE5);
                const state = () => ({
                    blend: ctx.isEnabled(ctx.BLEND), scissor: ctx.isEnabled(ctx.SCISSOR_TEST), cull: ctx.isEnabled(ctx.CULL_FACE), depth: ctx.isEnabled(ctx.DEPTH_TEST),
                    stencil: ctx.isEnabled(ctx.STENCIL_TEST), discard: ctx.isEnabled(ctx.RASTERIZER_DISCARD), dither: ctx.isEnabled(ctx.DITHER),
                    mask: String(ctx.getParameter(ctx.COLOR_WRITEMASK)), flip: ctx.getParameter(ctx.UNPACK_FLIP_Y_WEBGL), premul: ctx.getParameter(ctx.UNPACK_PREMULTIPLY_ALPHA_WEBGL),
                    rowLength: ctx.getParameter(ctx.UNPACK_ROW_LENGTH), align: ctx.getParameter(ctx.UNPACK_ALIGNMENT), viewport: String(ctx.getParameter(ctx.VIEWPORT)),
                    active: ctx.getParameter(ctx.ACTIVE_TEXTURE), pbo: ctx.getParameter(ctx.PIXEL_UNPACK_BUFFER_BINDING) === pbo, vao: ctx.getParameter(ctx.VERTEX_ARRAY_BINDING) === vao,
                });
                const before = state();
                t = await gl.renderPicture(ctx, req);
                const after = state();
                const notRestored = Object.keys(before).filter((k) => before[k as keyof typeof before] !== after[k as keyof typeof after]);
                const hostile = gl.readPicture(ctx, t, 236, 316);
                ctx.deleteTexture(t);
                let differing = 0;
                for (let i = 0; i < clean.length; i++) if (clean[i] !== hostile[i]) differing++;
                out.push({ name: `${method}, ${source instanceof ImageBitmap ? 'bitmap' : 'pixels'}`, differing, notRestored, error: ctx.getError() });
                // Back to a clean context for the next round
                ctx.disable(ctx.BLEND); ctx.disable(ctx.SCISSOR_TEST); ctx.colorMask(true, true, true, true); ctx.disable(ctx.CULL_FACE);
                ctx.disable(ctx.DEPTH_TEST); ctx.disable(ctx.STENCIL_TEST); ctx.disable(ctx.RASTERIZER_DISCARD);
                ctx.bindSampler(0, null); ctx.bindSampler(1, null); ctx.bindVertexArray(null);
                ctx.pixelStorei(ctx.UNPACK_FLIP_Y_WEBGL, false); ctx.pixelStorei(ctx.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
                ctx.pixelStorei(ctx.UNPACK_ROW_LENGTH, 0); ctx.pixelStorei(ctx.UNPACK_ALIGNMENT, 4);
                ctx.bindBuffer(ctx.PIXEL_UNPACK_BUFFER, null); ctx.activeTexture(ctx.TEXTURE0);
            }
        }
        return { skipped: false, out, gpu: gl.pictureStats.gpu, cpu: gl.pictureStats.cpu };
    });
    test.skip(result.skipped, 'no WebGL2 float targets in this browser');
    expect(result.cpu).toBe(0);
    for (const r of result.out!) {
        expect(r.differing, r.name).toBe(0);
        expect(r.notRestored, r.name).toEqual([]);
        expect(r.error, r.name).toBe(0);
    }
});
