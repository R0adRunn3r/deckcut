/**
 * The print-resolution filter on the GPU (WebGL2): the picture for a window of a render as an RGBA8
 * texture with bottom-up rows, equal to the CPU version (cpu.ts) up to float rounding.
 *
 * Three passes: horizontal into a premultiplied float intermediate, vertical back to 8 bit, then
 * the sharpening. Taps and weights are computed on the CPU, exactly as cpu.ts does, and passed as a
 * small texture. The area is cut into column strips (source too wide for the GPU) and row bands
 * (BAND_BYTES); positions are absolute, so the cuts do not change the result.
 *
 * - The WebGL context is shared with other passes, so all state is set and restored (withOwnState).
 * - Each context is checked once per kind of job against the CPU version, and uses the CPU from
 *   then on if it differs by more than CHECK_LEVELS.
 * - All pictures of a card come from the same version (onOneExecutor).
 */
import { cropBitmap } from "../imageProcessing";
import { SHARPEN_PEAK, isPixelCopy, kernelSize, lanczos, resampleKey, resolveResampleOptions, type AxisMap, type ResampleMethod, type ResampleOptions } from "./kernel";
import { resampleCpu, type Window } from "./cpu";

export type PictureMethod = Exclude<ResampleMethod, "bilinear">;

export interface PictureRequest {
    /** A picture, or its pixels with plain alpha (exact checks) */
    source: ImageBitmap | { data: Uint8ClampedArray; width: number; height: number };
    mx: AxisMap;
    /** Rows counted from the top */
    my: AxisMap;
    window: Window;
    renderWidth: number;
    renderHeight: number;
    method: PictureMethod;
    options?: ResampleOptions;
}

/** Limit of one band's float intermediate. Measured: 64 MB was no faster and held about 300 MB more at peak. */
const BAND_BYTES = 16 * 1024 * 1024;
/** Allows a reduction of up to about 170 times. */
const MAX_TAPS = 1024;
/** Largest difference from the CPU version, in levels, that the self-check accepts. */
const CHECK_LEVELS = 3;

/** One triangle over the whole target, from the vertex index: no buffer, no attribute. */
const VS = `#version 300 es
void main() {
    vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

/** Horizontal pass: one premultiplied texel per (strip column, source row). */
const FS_H = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D u_src;   // source (texelFetch), texel (0, 0) at source pixel u_srcOrigin
uniform highp sampler2D u_taps;  // per strip column: first, near, weights...
uniform ivec2 u_srcOrigin;
uniform ivec2 u_srcSize;         // whole source
uniform int u_premultiplied;     // 1: the source's colour is multiplied by its alpha already
uniform int u_row0;              // source row of intermediate row 0
uniform int u_size;
uniform float u_k;
out vec4 o;
vec4 px(int x, int y) {
    vec4 s = texelFetch(u_src, ivec2(clamp(x, 0, u_srcSize.x - 1) - u_srcOrigin.x, y - u_srcOrigin.y), 0);
    return u_premultiplied == 1 ? s : vec4(s.rgb * s.a, s.a);
}
vec4 guardV(vec4 v, vec4 a, vec4 b, float k) {
    vec4 lo = min(a, b), hi = max(a, b);
    return mix(v, clamp(v, lo, hi), k);
}
void main() {
    int col = int(gl_FragCoord.x);
    int row = clamp(u_row0 + int(gl_FragCoord.y), 0, u_srcSize.y - 1);
    int first = int(texelFetch(u_taps, ivec2(0, col), 0).r);
    int near = int(texelFetch(u_taps, ivec2(1, col), 0).r);
    vec4 acc = vec4(0.0);
    // One program for every number of taps (a loop of fixed length per count compiled no faster and cost a program per count)
    for (int t = 0; t < ${MAX_TAPS}; t++) {
        if (t >= u_size) break;
        float w = texelFetch(u_taps, ivec2(2 + t, col), 0).r;
        acc += px(first + t, row) * w;
    }
    if (u_k > 0.0) acc = guardV(acc, px(near, row), px(near + 1, row), u_k);
    o = acc;
}`;

/** Vertical pass: one output texel per pixel of a strip and band, plain alpha in exact bytes. */
const FS_V = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D u_mid;   // intermediate: texel (c, r - u_row0) for strip column c, source row r
uniform highp sampler2D u_taps;  // per band row: first, near, weights...
uniform int u_row0;
uniform int u_srcH;
uniform int u_size;
uniform float u_k;
uniform int u_outH;              // height of the texture drawn into (rows counted from the bottom)
uniform int u_col0;              // the strip's first column in that texture
uniform int u_band0;             // the band's first row (from the top) in that texture
out vec4 o;
vec4 mid(int r, int col) { return texelFetch(u_mid, ivec2(col, clamp(r, 0, u_srcH - 1) - u_row0), 0); }
vec4 guardV(vec4 v, vec4 a, vec4 b, float k) {
    vec4 lo = min(a, b), hi = max(a, b);
    return mix(v, clamp(v, lo, hi), k);
}
void main() {
    int col = int(gl_FragCoord.x) - u_col0;
    int trow = u_outH - 1 - int(gl_FragCoord.y) - u_band0;
    int first = int(texelFetch(u_taps, ivec2(0, trow), 0).r);
    int near = int(texelFetch(u_taps, ivec2(1, trow), 0).r);
    vec4 acc = vec4(0.0);
    for (int t = 0; t < ${MAX_TAPS}; t++) {
        if (t >= u_size) break;
        acc += mid(first + t, col) * texelFetch(u_taps, ivec2(2 + t, trow), 0).r;
    }
    if (u_k > 0.0) acc = guardV(acc, mid(near, col), mid(near + 1, col), u_k);
    // Plain alpha, rounded to the nearest byte as the processor version does
    if (acc.a * 255.0 > 0.5) {
        vec3 c = roundEven(clamp(acc.rgb / acc.a * 255.0, 0.0, 255.0));
        o = vec4(c, roundEven(clamp(acc.a * 255.0, 0.0, 255.0))) / 255.0;
    } else {
        o = vec4(0.0);
    }
}`;

/** Adaptive sharpening. Neighbours are clamped at the render's edges, not the window's. */
const FS_SHARPEN = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D u_res;   // resized area E (rows bottom-up)
uniform ivec4 u_e;               // E: x, y (from the top), width, height in render pixels
uniform ivec4 u_w;               // window: x, y (from the top), width, height
uniform ivec2 u_render;          // render width, height
uniform float u_peak;
uniform bool u_clamp;            // held within the range of the five values (kernel.ts clampSharpen)
out vec4 o;
vec4 at(int rx, int ry) {
    rx = clamp(rx, 0, u_render.x - 1);
    ry = clamp(ry, 0, u_render.y - 1);
    return texelFetch(u_res, ivec2(rx - u_e.x, u_e.w - 1 - (ry - u_e.y)), 0) * 255.0;
}
float sharpen(float ve, float vb, float vh, float vd, float vf) {
    float mn = min(ve, min(min(vb, vh), min(vd, vf)));
    float mx = max(ve, max(max(vb, vh), max(vd, vf)));
    float amp = mx > 0.0 ? sqrt(min(mn, 255.0 - mx) / mx) : 0.0;
    float wgt = amp * u_peak;
    float v = (ve + (vb + vh + vd + vf) * wgt) / (1.0 + 4.0 * wgt);
    // Held within the range of the five values, or only within 0..255 as a byte holds it
    return roundEven(clamp(u_clamp ? clamp(v, mn, mx) : v, 0.0, 255.0));
}
void main() {
    int rx = u_w.x + int(gl_FragCoord.x);
    int ry = u_w.y + (u_w.w - 1 - int(gl_FragCoord.y));
    vec4 e = at(rx, ry), b = at(rx, ry - 1), h = at(rx, ry + 1), d = at(rx - 1, ry), f = at(rx + 1, ry);
    o = vec4(sharpen(e.r, b.r, h.r, d.r, f.r), sharpen(e.g, b.g, h.g, d.g, f.g), sharpen(e.b, b.b, h.b, d.b, f.b), e.a) / 255.0;
}`;

/** Copy of whole source pixels (scale 1). */
const FS_COPY = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D u_src;
uniform ivec2 u_srcOrigin;
uniform ivec2 u_srcSize;
uniform int u_premultiplied;
uniform ivec4 u_w;
uniform ivec2 u_shift;
out vec4 o;
void main() {
    int x = clamp(u_w.x + int(gl_FragCoord.x) + u_shift.x, 0, u_srcSize.x - 1);
    int y = clamp(u_w.y + (u_w.w - 1 - int(gl_FragCoord.y)) + u_shift.y, 0, u_srcSize.y - 1);
    o = texelFetch(u_src, ivec2(x, y) - u_srcOrigin, 0);
    if (u_premultiplied == 1 && o.a > 0.0 && o.a < 1.0) o.rgb = roundEven(min(o.rgb / o.a, 1.0) * 255.0) / 255.0;
}`;

/** For tests and benches only. */
export const pictureOptions = {
    forceCpu: false,
    /** Overrides the GPU's own largest side when smaller (0: no override). */
    limit: 0,
    /** Tolerance of the self-check in levels; below 0 every check fails. */
    checkLevels: CHECK_LEVELS,
    /** The GPU fails every picture once it has made this many (0: never). */
    failAfter: 0,
};

export const pictureStats = { gpu: 0, cpu: 0, lastFallbackReason: "", checks: 0, checkMs: 0, sourceMs: 0, compileMs: 0 };

interface Prog { program: WebGLProgram; at: Map<string, WebGLUniformLocation | null> }

interface GlCtx {
    programs: Map<string, Prog>;
    vao: WebGLVertexArrayObject;
    /** The largest side the context can draw into or read from. */
    limit: number;
    /** Self-checks by kind of job: null when passed, else the reason. */
    checked: Map<string, string | null>;
    /** Why this context uses the CPU version, once a self-check failed. */
    bad: string | null;
    /** The source of the card being rendered, uploaded once per card. */
    source: { bitmap: ImageBitmap; tex: WebGLTexture } | null;
}
const contexts = new WeakMap<WebGL2RenderingContext, GlCtx>();
/** Contexts whose `source` must be released at the end of the card. */
const holding = new Set<{ gl: WebGL2RenderingContext; c: GlCtx }>();

function ctxOf(gl: WebGL2RenderingContext): GlCtx {
    let c = contexts.get(gl);
    if (c && !gl.isContextLost()) return c;
    const vao = gl.createVertexArray();
    if (!vao) throw new Error("Failed to create a vertex array");
    const dims = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
    const limit = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number, dims[0], dims[1]);
    c = { programs: new Map(), vao, limit, checked: new Map(), bad: null, source: null };
    contexts.set(gl, c);
    return c;
}

function program(gl: WebGL2RenderingContext, c: GlCtx, name: string): Prog {
    const have = c.programs.get(name);
    if (have) return have;
    const t0 = performance.now();
    const fs = name === "h" ? FS_H : name === "v" ? FS_V : name === "s" ? FS_SHARPEN : FS_COPY;
    const shader = (type: number, source: string) => {
        const s = gl.createShader(type);
        if (!s) throw new Error("Failed to create shader");
        gl.shaderSource(s, source);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
            const log = gl.getShaderInfoLog(s);
            gl.deleteShader(s);
            throw new Error(`Failed to compile the filter's shader ${name}: ${log}`);
        }
        return s;
    };
    const vs = shader(gl.VERTEX_SHADER, VS), f = shader(gl.FRAGMENT_SHADER, fs);
    const p = gl.createProgram();
    if (!p) throw new Error("Failed to create program");
    gl.attachShader(p, vs);
    gl.attachShader(p, f);
    gl.linkProgram(p);
    gl.deleteShader(vs);
    gl.deleteShader(f);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Failed to link the filter's program ${name}: ${gl.getProgramInfoLog(p)}`);
    const made = { program: p, at: new Map<string, WebGLUniformLocation | null>() };
    c.programs.set(name, made);
    pictureStats.compileMs += performance.now() - t0;
    return made;
}

/** Uniform types follow the values: number is float, boolean and [n] are int, [a, b] and [a, b, c, d] are int vectors. */
function bindProgram(gl: WebGL2RenderingContext, c: GlCtx, name: string, values: Record<string, number | boolean | number[]>): void {
    const p = program(gl, c, name);
    gl.useProgram(p.program);
    const loc = (k: string) => {
        if (!p.at.has(k)) p.at.set(k, gl.getUniformLocation(p.program, k));
        return p.at.get(k)!;
    };
    for (const [k, v] of Object.entries(values)) {
        if (typeof v === "boolean") gl.uniform1i(loc(k), v ? 1 : 0);
        else if (typeof v === "number") gl.uniform1f(loc(k), v);
        else if (v.length === 1) gl.uniform1i(loc(k), v[0]);
        else if (v.length === 2) gl.uniform2i(loc(k), v[0], v[1]);
        else gl.uniform4i(loc(k), v[0], v[1], v[2], v[3]);
    }
}

const draw = (gl: WebGL2RenderingContext) => gl.drawArrays(gl.TRIANGLES, 0, 3);

/** Capabilities that would change these draws if another pass left them on. */
const CAPS = ["BLEND", "CULL_FACE", "DEPTH_TEST", "DITHER", "POLYGON_OFFSET_FILL", "RASTERIZER_DISCARD", "SAMPLE_ALPHA_TO_COVERAGE", "SAMPLE_COVERAGE", "SCISSOR_TEST", "STENCIL_TEST"] as const;
/** Pixel-store settings the uploads and read-backs depend on, with the values they need. */
const STORE = [
    ["UNPACK_ALIGNMENT", 1], ["UNPACK_FLIP_Y_WEBGL", false], ["UNPACK_PREMULTIPLY_ALPHA_WEBGL", false],
    ["UNPACK_COLORSPACE_CONVERSION_WEBGL", 0x9244 /* BROWSER_DEFAULT_WEBGL */],
    ["UNPACK_ROW_LENGTH", 0], ["UNPACK_SKIP_ROWS", 0], ["UNPACK_SKIP_PIXELS", 0], ["UNPACK_IMAGE_HEIGHT", 0], ["UNPACK_SKIP_IMAGES", 0],
    ["PACK_ALIGNMENT", 1], ["PACK_ROW_LENGTH", 0], ["PACK_SKIP_ROWS", 0], ["PACK_SKIP_PIXELS", 0],
] as const;
/** Texture units the passes bind. */
const UNITS = [0, 1];

interface SavedState {
    caps: boolean[];
    colorMask: boolean[];
    store: (number | boolean)[];
    drawFb: WebGLFramebuffer | null;
    readFb: WebGLFramebuffer | null;
    viewport: Int32Array;
    program: WebGLProgram | null;
    vao: WebGLVertexArrayObject | null;
    activeTexture: number;
    textures: (WebGLTexture | null)[];
    samplers: (WebGLSampler | null)[];
    unpackBuffer: WebGLBuffer | null;
    packBuffer: WebGLBuffer | null;
}

function saveState(gl: WebGL2RenderingContext): SavedState {
    const activeTexture = gl.getParameter(gl.ACTIVE_TEXTURE) as number;
    const textures: (WebGLTexture | null)[] = [], samplers: (WebGLSampler | null)[] = [];
    for (const u of UNITS) {
        gl.activeTexture(gl.TEXTURE0 + u);
        textures.push(gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null);
        samplers.push(gl.getParameter(gl.SAMPLER_BINDING) as WebGLSampler | null);
    }
    gl.activeTexture(activeTexture);
    return {
        caps: CAPS.map((k) => gl.isEnabled(gl[k])),
        colorMask: gl.getParameter(gl.COLOR_WRITEMASK) as boolean[],
        store: STORE.map(([k]) => gl.getParameter(gl[k]) as number | boolean),
        drawFb: gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null,
        readFb: gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null,
        viewport: gl.getParameter(gl.VIEWPORT) as Int32Array,
        program: gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram | null,
        vao: gl.getParameter(gl.VERTEX_ARRAY_BINDING) as WebGLVertexArrayObject | null,
        activeTexture,
        textures,
        samplers,
        unpackBuffer: gl.getParameter(gl.PIXEL_UNPACK_BUFFER_BINDING) as WebGLBuffer | null,
        packBuffer: gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING) as WebGLBuffer | null,
    };
}

function setOwnState(gl: WebGL2RenderingContext, c: GlCtx): void {
    for (const k of CAPS) gl.disable(gl[k]);
    gl.colorMask(true, true, true, true);
    for (const [k, v] of STORE) gl.pixelStorei(gl[k], v as number);
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.bindVertexArray(c.vao);
    for (const u of UNITS) gl.bindSampler(u, null);
}

function restoreState(gl: WebGL2RenderingContext, s: SavedState): void {
    CAPS.forEach((k, i) => (s.caps[i] ? gl.enable(gl[k]) : gl.disable(gl[k])));
    gl.colorMask(s.colorMask[0], s.colorMask[1], s.colorMask[2], s.colorMask[3]);
    STORE.forEach(([k], i) => gl.pixelStorei(gl[k], s.store[i] as number));
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, s.unpackBuffer);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, s.packBuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, s.drawFb);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, s.readFb);
    gl.viewport(s.viewport[0], s.viewport[1], s.viewport[2], s.viewport[3]);
    gl.useProgram(s.program);
    gl.bindVertexArray(s.vao);
    UNITS.forEach((u, i) => {
        gl.activeTexture(gl.TEXTURE0 + u);
        gl.bindTexture(gl.TEXTURE_2D, s.textures[i]);
        gl.bindSampler(u, s.samplers[i]);
    });
    gl.activeTexture(s.activeTexture);
}

/** Runs `fn` with the state the passes need, then restores what was there: the context is shared with other passes. */
export async function withOwnState<T>(gl: WebGL2RenderingContext, fn: (c: GlCtx) => Promise<T> | T): Promise<T> {
    const { c, saved } = enter(gl);
    try {
        return await fn(c);
    } finally {
        leave(gl, saved);
    }
}

function enter(gl: WebGL2RenderingContext): { c: GlCtx; saved: SavedState } {
    const c = ctxOf(gl);
    const saved = saveState(gl);
    setOwnState(gl, c);
    return { c, saved };
}

function leave(gl: WebGL2RenderingContext, saved: SavedState): void {
    if (!gl.isContextLost()) restoreState(gl, saved);
    // Some browsers keep deleted textures until a flush
    gl.flush();
}

function storage(gl: WebGL2RenderingContext, internal: number, w: number, h: number): WebGLTexture {
    const t = gl.createTexture();
    if (!t) throw new Error("Failed to create texture");
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, internal, w, h);
    params(gl);
    return t;
}

function params(gl: WebGL2RenderingContext): void {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

/** Mutable storage, unlike storage(): callers may build mipmaps on the result. */
function newTexture(gl: WebGL2RenderingContext, w: number, h: number, data: ArrayBufferView | null = null): WebGLTexture {
    const t = gl.createTexture();
    if (!t) throw new Error("Failed to create texture");
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    params(gl);
    return t;
}

function targetFor(gl: WebGL2RenderingContext, tex: WebGLTexture): WebGLFramebuffer {
    const fb = gl.createFramebuffer();
    if (!fb) throw new Error("Failed to create framebuffer");
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.deleteFramebuffer(fb);
        throw new Error("Framebuffer is not complete");
    }
    return fb;
}

/** Taps of output positions lo .. lo + n - 1 as rows of (first, near, weights...). Must match taps() in cpu.ts. */
export function tapRows(lo: number, n: number, map: AxisMap): { data: Float32Array; size: number } {
    const { stretch, size } = kernelSize(map.a);
    const width = size + 2;
    const data = new Float32Array(width * n);
    for (let i = 0; i < n; i++) {
        const centre = (lo + i + 0.5) * map.a + map.b;
        const first = Math.floor(centre) - (size >> 1);
        const row = i * width;
        data[row] = first;
        data[row + 1] = Math.floor(centre);
        let sum = 0;
        for (let k = 0; k < size; k++) {
            const w = lanczos((first + k - centre) / stretch);
            data[row + 2 + k] = w;
            sum += w;
        }
        for (let k = 0; k < size; k++) data[row + 2 + k] /= sum;
    }
    return { data, size };
}

/** Columns c0 .. c1 - 1 of the area and the source columns they read (inclusive). */
export interface Strip { c0: number; c1: number; sx0: number; sx1: number }
/** Rows b0 .. b1 - 1 of the area and the source rows they read (inclusive). */
export interface Band { b0: number; b1: number; r0: number; r1: number }

/** Source indices (inclusive, clamped) read for area positions a0 .. a1 - 1, where the area starts at `lo`. */
function readSpan(lo: number, a0: number, a1: number, map: AxisMap, size: number, n: number): [number, number] {
    const u0 = (lo + a0 + 0.5) * map.a + map.b, u1 = (lo + a1 - 0.5) * map.a + map.b;
    return [
        Math.max(0, Math.min(n - 1, Math.floor(Math.min(u0, u1)) - (size >> 1))),
        Math.max(0, Math.min(n - 1, Math.floor(Math.max(u0, u1)) + (size >> 1) + 1)),
    ];
}

function cut(n: number, each: number): [number, number][] {
    const parts = Math.ceil(n / each), size = Math.ceil(n / parts);
    const out: [number, number][] = [];
    for (let a = 0; a < n; a += size) out.push([a, Math.min(n, a + size)]);
    return out;
}

/**
 * Cuts the area `e` so that each strip is within `limit`, both in width and (unless `sourceWhole`)
 * in source columns read, and each band's intermediate within `bandBytes` and `limit`. Throws when
 * no cut fits.
 */
export function planWindows(e: Window, mx: AxisMap, my: AxisMap, sw: number, sh: number, limit: number, bandBytes: number, sourceWhole: boolean): { strips: Strip[]; bands: Band[]; sizeX: number; sizeY: number } {
    const sizeX = kernelSize(mx.a).size, sizeY = kernelSize(my.a).size;
    const strip = ([c0, c1]: [number, number]): Strip => { const [sx0, sx1] = readSpan(e.x, c0, c1, mx, sizeX, sw); return { c0, c1, sx0, sx1 }; };
    const stripOk = (s: Strip) => s.c1 - s.c0 <= limit && (sourceWhole || s.sx1 - s.sx0 + 1 <= limit);
    let each = Math.min(e.width, limit);
    let strips = cut(e.width, each).map(strip);
    while (each > 1 && !strips.every(stripOk)) {
        each = Math.ceil(each / 2);
        strips = cut(e.width, each).map(strip);
    }
    if (!strips.every(stripOk)) throw new Error("The picture is wider than the video card can read");
    const widest = Math.max(...strips.map((s) => s.c1 - s.c0));
    const maxRows = Math.min(limit, Math.floor(bandBytes / (16 * widest)));
    const band = ([b0, b1]: [number, number]): Band => { const [r0, r1] = readSpan(e.y, b0, b1, my, sizeY, sh); return { b0, b1, r0, r1 }; };
    const bandOk = (b: Band) => b.r1 - b.r0 + 1 <= maxRows;
    let rows = e.height;
    let bands = cut(e.height, rows).map(band);
    while (rows > 1 && !bands.every(bandOk)) {
        rows = Math.ceil(rows / 2);
        bands = cut(e.height, rows).map(band);
    }
    if (!bands.every(bandOk)) throw new Error("The reduction is too strong for the video card's passes");
    return { strips, bands, sizeX, sizeY };
}

/**
 * The source as a texture: whole (origin 0, 0) or a rectangle of it. `premultiplied` is 1 for an
 * ImageBitmap, which is uploaded premultiplied whatever UNPACK_PREMULTIPLY_ALPHA_WEBGL says.
 */
interface Source { tex: WebGLTexture; x: number; y: number; owned: boolean; premultiplied: 0 | 1 }

/**
 * Sources up to this size are uploaded whole, once per card: a canvas crop per tile cost a 2400 dpi
 * card about 150 ms more in Firefox. Larger ones are cut, so they are never held whole.
 */
const WHOLE_SOURCE_BYTES = 64 * 1024 * 1024;

function fitsWhole(c: GlCtx, src: PictureRequest["source"]): boolean {
    return src instanceof ImageBitmap && src.width <= limitOf(c) && src.height <= limitOf(c) && src.width * src.height * 4 <= WHOLE_SOURCE_BYTES;
}

const limitOf = (c: GlCtx) => (pictureOptions.limit > 0 ? Math.min(pictureOptions.limit, c.limit) : c.limit);

/**
 * A source covering the rectangle x0..x1, y0..y1 (inclusive). An ImageBitmap that does not fit
 * whole is cropped through a canvas, never as a cropped ImageBitmap: Firefox uploads those whole.
 */
async function sourceOf(gl: WebGL2RenderingContext, c: GlCtx, src: PictureRequest["source"], x0: number, x1: number, y0: number, y1: number, into: WebGLTexture | null): Promise<Source> {
    const t0 = performance.now();
    try {
        if (src instanceof ImageBitmap && fitsWhole(c, src)) {
            if (c.source?.bitmap !== src) {
                releaseSource(gl, c);
                const tex = newTexture(gl, src.width, src.height);
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src);
                c.source = { bitmap: src, tex };
                holding.add({ gl, c });
            }
            return { tex: c.source.tex, x: 0, y: 0, owned: false, premultiplied: 1 };
        }
        const w = x1 - x0 + 1, h = y1 - y0 + 1;
        const tex = into ?? storage(gl, gl.RGBA8, w, h);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        if (src instanceof ImageBitmap) {
            const whole = x0 === 0 && y0 === 0 && w === src.width && h === src.height;
            const part = whole ? src : await cropBitmap(src, x0, y0, w, h);
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, part);
            if (part !== src) part.close();
        } else {
            gl.pixelStorei(gl.UNPACK_ROW_LENGTH, src.width);
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, src.data, (y0 * src.width + x0) * 4);
            gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
        }
        return { tex, x: x0, y: y0, owned: !into, premultiplied: src instanceof ImageBitmap ? 1 : 0 };
    } finally {
        pictureStats.sourceMs += performance.now() - t0;
    }
}

function releaseSource(gl: WebGL2RenderingContext, c: GlCtx): void {
    if (!c.source) return;
    if (!gl.isContextLost()) gl.deleteTexture(c.source.tex);
    c.source = null;
}

/** Resizes area `e` into a new RGBA8 texture, without sharpening. `k` is the guard's strength. */
async function resizeGl(gl: WebGL2RenderingContext, c: GlCtx, req: PictureRequest, e: Window, k: number): Promise<WebGLTexture> {
    const sw = req.source.width, sh = req.source.height;
    const limit = limitOf(c);
    if (e.width > limit || e.height > limit) throw new Error("The picture is larger than the video card can draw");
    const whole = fitsWhole(c, req.source);
    const plan = planWindows(e, req.mx, req.my, sw, sh, limit, BAND_BYTES, whole);
    const { strips, bands, sizeX, sizeY } = plan;
    const kx = req.mx.a < 1 ? k : 0, ky = req.my.a < 1 ? k : 0;
    const tapsX = tapRows(e.x, e.width, req.mx), tapsY = tapRows(e.y, e.height, req.my);
    // Textures are sized for the largest strip and band and reused: one per band took 2 to 6 times as long
    const maxW = Math.max(...strips.map((s) => s.c1 - s.c0));
    const maxBand = Math.max(...bands.map((b) => b.b1 - b.b0));
    const maxRows = Math.max(...bands.map((b) => b.r1 - b.r0 + 1));
    const maxCols = Math.max(...strips.map((s) => s.sx1 - s.sx0 + 1));
    const temp: WebGLTexture[] = [], fbs: WebGLFramebuffer[] = [];
    const keep = <T extends WebGLTexture | WebGLFramebuffer>(list: T[], x: T) => { list.push(x); return x; };
    const out = newTexture(gl, e.width, e.height);
    let ok = false;
    try {
        const outFb = keep(fbs, targetFor(gl, out));
        const tx = keep(temp, storage(gl, gl.R32F, sizeX + 2, maxW));
        const ty = keep(temp, storage(gl, gl.R32F, sizeY + 2, maxBand));
        const midTex = keep(temp, storage(gl, gl.RGBA32F, maxW, maxRows));
        const midFb = keep(fbs, targetFor(gl, midTex));
        const srcInto = whole ? null : keep(temp, storage(gl, gl.RGBA8, maxCols, maxRows));
        for (const s of strips) {
            const cw = s.c1 - s.c0;
            gl.bindTexture(gl.TEXTURE_2D, tx);
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, sizeX + 2, cw, gl.RED, gl.FLOAT, tapsX.data, s.c0 * (sizeX + 2));
            for (const b of bands) {
                const bh = b.b1 - b.b0, rows = b.r1 - b.r0 + 1;
                const src = await sourceOf(gl, c, req.source, s.sx0, s.sx1, b.r0, b.r1, srcInto);
                try {
                    gl.bindTexture(gl.TEXTURE_2D, ty);
                    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, sizeY + 2, bh, gl.RED, gl.FLOAT, tapsY.data, b.b0 * (sizeY + 2));
                    // Horizontal pass
                    gl.bindFramebuffer(gl.FRAMEBUFFER, midFb);
                    gl.viewport(0, 0, cw, rows);
                    gl.activeTexture(gl.TEXTURE0);
                    gl.bindTexture(gl.TEXTURE_2D, src.tex);
                    gl.activeTexture(gl.TEXTURE1);
                    gl.bindTexture(gl.TEXTURE_2D, tx);
                    bindProgram(gl, c, "h", { u_src: [0], u_taps: [1], u_srcOrigin: [src.x, src.y], u_srcSize: [sw, sh], u_premultiplied: [src.premultiplied], u_row0: [b.r0], u_size: [sizeX], u_k: kx });
                    draw(gl);
                    // Vertical pass; output rows count from the bottom
                    gl.bindFramebuffer(gl.FRAMEBUFFER, outFb);
                    gl.viewport(s.c0, e.height - b.b1, cw, bh);
                    gl.activeTexture(gl.TEXTURE0);
                    gl.bindTexture(gl.TEXTURE_2D, midTex);
                    gl.activeTexture(gl.TEXTURE1);
                    gl.bindTexture(gl.TEXTURE_2D, ty);
                    bindProgram(gl, c, "v", { u_mid: [0], u_taps: [1], u_row0: [b.r0], u_srcH: [sh], u_size: [sizeY], u_k: ky, u_outH: [e.height], u_col0: [s.c0], u_band0: [b.b0] });
                    draw(gl);
                } finally {
                    if (src.owned) gl.deleteTexture(src.tex);
                }
                if (gl.isContextLost()) throw new Error("The GPU context was lost");
            }
        }
        ok = true;
        return out;
    } finally {
        for (const fb of fbs) gl.deleteFramebuffer(fb);
        for (const t of temp) gl.deleteTexture(t);
        if (!ok) gl.deleteTexture(out);
    }
}

/** Throws when the device cannot make the picture (no float targets, size limits, lost context). */
async function pictureGl(gl: WebGL2RenderingContext, c: GlCtx, req: PictureRequest): Promise<WebGLTexture> {
    if (!gl.getExtension("EXT_color_buffer_float")) throw new Error("No float render targets");
    if (kernelSize(req.mx.a).size > MAX_TAPS || kernelSize(req.my.a).size > MAX_TAPS) throw new Error("The reduction is too strong for the video card's passes");
    const w = req.window;
    const sw = req.source.width, sh = req.source.height;
    if (isPixelCopy(req.mx) && isPixelCopy(req.my)) {
        const dx = Math.round(req.mx.b + 0.5), dy = Math.round(req.my.b + 0.5);
        const x0 = Math.max(0, Math.min(sw - 1, w.x + dx)), x1 = Math.max(0, Math.min(sw - 1, w.x + w.width - 1 + dx));
        const y0 = Math.max(0, Math.min(sh - 1, w.y + dy)), y1 = Math.max(0, Math.min(sh - 1, w.y + w.height - 1 + dy));
        if (w.width > limitOf(c) || w.height > limitOf(c) || (!fitsWhole(c, req.source) && (x1 - x0 + 1 > limitOf(c) || y1 - y0 + 1 > limitOf(c)))) {
            throw new Error("The picture is larger than the video card can draw");
        }
        const src = await sourceOf(gl, c, req.source, x0, x1, y0, y1, null);
        const out = newTexture(gl, w.width, w.height);
        let fb: WebGLFramebuffer | null = null;
        try {
            fb = targetFor(gl, out);
            gl.viewport(0, 0, w.width, w.height);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, src.tex);
            bindProgram(gl, c, "c", { u_src: [0], u_srcOrigin: [src.x, src.y], u_srcSize: [sw, sh], u_premultiplied: [src.premultiplied], u_w: [w.x, w.y, w.width, w.height], u_shift: [dx, dy] });
            draw(gl);
        } catch (err) {
            gl.deleteTexture(out);
            throw err;
        } finally {
            if (fb) gl.deleteFramebuffer(fb);
            if (src.owned) gl.deleteTexture(src.tex);
        }
        return out;
    }
    if (req.method === "lanczos") return resizeGl(gl, c, req, w, 0);
    // The sharpening reads one pixel around the window
    const ex0 = Math.max(0, w.x - 1), ey0 = Math.max(0, w.y - 1);
    const ex1 = Math.min(req.renderWidth, w.x + w.width + 1), ey1 = Math.min(req.renderHeight, w.y + w.height + 1);
    const e: Window = { x: ex0, y: ey0, width: ex1 - ex0, height: ey1 - ey0 };
    const opt = resolveResampleOptions(req.options);
    const res = await resizeGl(gl, c, req, e, opt.antiRing);
    const out = newTexture(gl, w.width, w.height);
    let fb: WebGLFramebuffer | null = null;
    try {
        fb = targetFor(gl, out);
        gl.viewport(0, 0, w.width, w.height);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, res);
        bindProgram(gl, c, "s", { u_res: [0], u_e: [e.x, e.y, e.width, e.height], u_w: [w.x, w.y, w.width, w.height], u_render: [req.renderWidth, req.renderHeight], u_peak: SHARPEN_PEAK, u_clamp: opt.clampSharpen });
        draw(gl);
    } catch (err) {
        gl.deleteTexture(out);
        throw err;
    } finally {
        if (fb) gl.deleteFramebuffer(fb);
        gl.deleteTexture(res);
    }
    return out;
}

/** The self-check's picture: flat blocks with sharp edges, noise, full and partial transparency. */
function checkPicture(side: number): Uint8ClampedArray {
    const p = new Uint8ClampedArray(side * side * 4);
    let seed = 7;
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        const i = (y * side + x) * 4, n = (seed >> 16) & 63;
        const edge = (x >> 3) % 2 === (y >> 4) % 2;
        p[i] = edge ? 20 + n : 230 - n;
        p[i + 1] = ((x >> 2) * 37 + (y >> 2) * 11 + n) & 255;
        p[i + 2] = x + y < side ? 40 + n * 2 : 200 - n;
        p[i + 3] = x < side / 8 ? 0 : y < side / 4 ? 120 + n : 255;
    }
    return p;
}

/** Jobs of one kind use the same programs and settings, so one self-check covers them all. */
function kindOf(req: PictureRequest): string {
    if (isPixelCopy(req.mx) && isPixelCopy(req.my)) return "copy";
    return `${req.mx.a < 1 ? "up" : "down"}${req.my.a < 1 ? "up" : "down"}|${req.method === "lanczos" ? "lanczos" : resampleKey(req.method, req.options)}`;
}

/** RGBA rows from the top. The caller must have set the state (see readPicture). */
function readBack(gl: WebGL2RenderingContext, tex: WebGLTexture, width: number, height: number): Uint8ClampedArray {
    const fb = targetFor(gl, tex);
    const data = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb);
    const out = new Uint8ClampedArray(data.length);
    for (let y = 0; y < height; y++) out.set(data.subarray(y * width * 4, (y + 1) * width * 4), (height - 1 - y) * width * 4);
    return out;
}

/** Compares the context with the CPU version at the request's scales and settings: null when it passes, else the reason. */
async function selfCheck(gl: WebGL2RenderingContext, c: GlCtx, req: PictureRequest): Promise<string | null> {
    const t0 = performance.now();
    try {
        const side = 64, data = checkPicture(side);
        const copy = isPixelCopy(req.mx) && isPixelCopy(req.my);
        const axis = (a: number): AxisMap => (copy ? { a: 1, b: -0.5 } : { a, b: -0.5 - 1.3 * a });
        const mx = axis(req.mx.a), my = axis(req.my.a);
        const rw = Math.max(4, Math.round(side / mx.a) + 3), rh = Math.max(4, Math.round(side / my.a) + 3);
        const check: PictureRequest = { ...req, source: { data, width: side, height: side }, mx, my, window: { x: 0, y: 0, width: rw, height: rh }, renderWidth: rw, renderHeight: rh };
        const tex = await pictureGl(gl, c, check);
        const a = readBack(gl, tex, rw, rh);
        gl.deleteTexture(tex);
        const b = resampleCpu(data, side, side, mx, my, check.window, rw, rh, req.method, req.options);
        let worst = 0;
        for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); if (d > worst) worst = d; }
        return worst > pictureOptions.checkLevels ? `The video card's filter differs from the processor's by ${worst} levels on a known picture` : null;
    } catch (e) {
        if (gl.isContextLost()) throw e;
        return `The video card's filter failed its check: ${e instanceof Error ? e.message : String(e)}`;
    } finally {
        pictureStats.checks++;
        pictureStats.checkMs += performance.now() - t0;
    }
}

/** Thrown when the GPU fails after making some of a card's pictures; onOneExecutor then restarts the card on the CPU. */
export class ExecutorSwitch extends Error {
    constructor(reason: string) {
        super(reason);
        this.name = "ExecutorSwitch";
    }
}

interface Session { executor: "gpu" | "cpu" | null; reason: string }
let session: Session | null = null;

/**
 * Renders a card so that all its pictures come from one version of the filter: if the GPU fails
 * half way, the card is rendered again entirely on the CPU. `processor` is the reason when the card
 * ended on the CPU. The session is module state, so a worker must render one card at a time; nested
 * calls join the outer one.
 */
export async function onOneExecutor<T>(render: () => Promise<T>): Promise<{ value: T; processor: string | null }> {
    if (session) return { value: await render(), processor: null };
    session = { executor: null, reason: "" };
    try {
        let value: T;
        try {
            value = await render();
        } catch (e) {
            if (!(e instanceof ExecutorSwitch)) throw e;
            releaseSources();
            session = { executor: "cpu", reason: e.message };
            value = await render();
        }
        return { value, processor: session.executor === "cpu" ? session.reason : null };
    } finally {
        session = null;
        releaseSources();
    }
}

function releaseSources(): void {
    for (const h of holding) releaseSource(h.gl, h.c);
    holding.clear();
}

/** Cached because a tiled card asks for the same source once per tile. */
let lastSource: { bitmap: ImageBitmap; data: Uint8ClampedArray } | null = null;

function sourcePixels(src: PictureRequest["source"]): Uint8ClampedArray {
    if (!(src instanceof ImageBitmap)) return src.data;
    if (lastSource?.bitmap === src && src.width > 0) return lastSource.data;
    const c = new OffscreenCanvas(src.width, src.height);
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Could not read the picture");
    ctx.drawImage(src, 0, 0);
    const data = ctx.getImageData(0, 0, src.width, src.height).data;
    lastSource = { bitmap: src, data };
    return data;
}

/**
 * The picture for a window of a render, as an RGBA8 texture with bottom-up rows. Falls back to the
 * CPU version when the GPU cannot make it; throws when the context is lost. The caller deletes it.
 */
export async function renderPicture(gl: WebGL2RenderingContext, req: PictureRequest): Promise<WebGLTexture> {
    try {
        return await renderIn(gl, req);
    } finally {
        if (!session) releaseSources();
    }
}

function renderIn(gl: WebGL2RenderingContext, req: PictureRequest): Promise<WebGLTexture> {
    return withOwnState(gl, async (c) => {
        const s = session;
        let reason = pictureOptions.forceCpu ? "forced" : s?.executor === "cpu" ? s.reason : null;
        if (!reason) {
            try {
                const kind = kindOf(req);
                if (!c.checked.has(kind)) {
                    const failed = await selfCheck(gl, c, req);
                    c.checked.set(kind, failed);
                    if (failed) c.bad = failed;
                }
                if (c.bad) throw new Error(c.bad);
                if (pictureOptions.failAfter > 0 && pictureStats.gpu >= pictureOptions.failAfter) throw new Error("The video card was made to fail (check)");
                const t = await pictureGl(gl, c, req);
                pictureStats.gpu++;
                if (s) s.executor = "gpu";
                return t;
            } catch (err) {
                if (gl.isContextLost()) throw err;
                reason = err instanceof Error ? err.message : String(err);
                pictureStats.lastFallbackReason = reason;
            }
        }
        if (s?.executor === "gpu") throw new ExecutorSwitch(reason);
        if (s) { s.executor = "cpu"; s.reason ||= reason; }
        const sw = req.source.width, sh = req.source.height;
        const pixels = resampleCpu(sourcePixels(req.source), sw, sh, req.mx, req.my, req.window, req.renderWidth, req.renderHeight, req.method, req.options);
        // Bottom-up rows, as the GPU version produces them
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        const tex = newTexture(gl, req.window.width, req.window.height, pixels);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        pictureStats.cpu++;
        return tex;
    });
}

/** Reads a picture texture back as RGBA rows from the top (tests). */
export function readPicture(gl: WebGL2RenderingContext, tex: WebGLTexture, width: number, height: number): Uint8ClampedArray {
    const { saved } = enter(gl);
    try {
        return readBack(gl, tex, width, height);
    } finally {
        leave(gl, saved);
    }
}
