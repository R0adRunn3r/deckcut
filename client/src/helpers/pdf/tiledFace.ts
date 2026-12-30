/**
 * Renders cards too large for the GPU in one piece, in tiles, in the render worker.
 * - The bleed fill is generated once at a working resolution; it holds no detail, so nothing is lost.
 * - The image itself is rendered from its source pixels at the export resolution, a tile at a time.
 * Darkening and adjustments run per tile in card-wide coordinates, so tiles join without seams.
 */
import { CONSTANTS, MM_TO_PX } from "@/constants/commonConstants";
import { bleedGeometry, computeDarknessFactor, generateBleedCanvasWebGL, pictureMapping, renderBleedCanvasDirect, setOwnCorners, shaderPictureBox, type RenderFill } from "../webglImageProcessing";
import { ExecutorSwitch, renderPicture } from "../resample/gl";
import type { ResampleMethod } from "../resample/kernel";
import { BLEED_FILL_GLSL, OWN_CORNER_GLSL, PLAIN_ALPHA_GLSL } from "../webgl/shaders";
import { SOFT_BLUR_MAX_MM, cornerZonePx } from "../bleedFill";
import type { CardSize } from "../cardSize";
import { fillWorkingDpis } from "./resolution";
import { cachedProgram } from "../webgl/programCache";
import { cropBitmap } from "../imageProcessing";
import { DARKEN_FUNCTIONS_GLSL, DARKEN_UNIFORMS_GLSL } from "../../shaders/darkenEffects";
import { FS_CARD_CANVAS, overridesToRenderParams, updateUniforms, type UniformLocations } from "../cardCanvasWorker";
import { darkenModeToInt } from "../../components/CardCanvas/types";
import type { DarkenOptions } from "./cardFace";
import type { DarkenMode } from "../../../../shared/types";
import type { CardOverrides } from "../../../../shared/types";

/** Output tile edge in pixels. */
export const TILE_PX = 2048;
/** The highest resolution the bleed fill is generated at. */
export const BLEED_WORKING_DPI = 1200;

export interface TiledFaceInput {
    /** Already trimmed to the bleed it should keep */
    img: ImageBitmap;
    card: CardSize;
    /** "contain": a picture of another shape shown whole (fill mode only). Default: "cover" */
    fit?: "cover" | "contain";
    /** fill: generated bleed; direct: the source covers the whole face, bleed included */
    mode: "fill" | "direct";
    /** The user's own picture, whose clear areas are kept (see keepsClearAreas) */
    isPersons: boolean;
    bleedMm: number;
    /** Built-in bleed the source still carries */
    inputBleedMm: number;
    dpi: number;
    /** Exact output size in pixels */
    width: number;
    height: number;
    darkenMode: DarkenMode;
    darken: DarkenOptions;
    overrides?: CardOverrides;
    /** Default: extend */
    fill?: RenderFill;
    /** Default: bilinear */
    resample?: ResampleMethod;
    /** Share of the card done, 0..1, after each tile */
    onProgress?: (fraction: number) => void;
}

const VS_FULL = `#version 300 es
in vec2 a_position;
void main() { gl_Position = vec4(a_position, 0.0, 1.0); }`;

const VS_TILE_UV = `#version 300 es
in vec2 a_position;
uniform vec4 u_uvRect;
out vec2 v_texCoord;
void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
    vec2 q = vec2((a_position.x + 1.0) / 2.0, (1.0 - a_position.y) / 2.0);
    v_texCoord = u_uvRect.xy + q * u_uvRect.zw;
}`;

/**
 * One tile of the card, in card-wide pixel coordinates. Must give the same result as the whole-card
 * shaders: FS_FINAL for generated bleed, FS_DIRECT for built-in bleed.
 */
export const FS_COMPOSE = `#version 300 es
precision highp float;

uniform sampler2D u_src;        // crop of the source covering this tile
uniform vec4 u_srcCrop;         // crop rectangle in source pixels (y down)
uniform vec2 u_srcSize;         // whole source size
uniform sampler2D u_fill;       // bleed fill at working resolution (whole card)
uniform vec2 u_fillSize;
uniform vec4 u_fillMap;         // fill pixel = xy + content * zw
uniform int u_mode;             // 0 = generated bleed, 1 = built-in bleed (direct)
uniform vec2 u_origin;          // output pixel of the target's top-left corner
uniform vec2 u_targetSize;
uniform vec2 u_outSize;         // output card size
uniform vec2 u_virtScale;       // whole-card render pixels per output pixel
uniform vec2 u_resolution;      // whole-card render size (darkening uses it)
uniform vec2 u_imageSize;       // content size
uniform vec2 u_offset;          // content origin (the bleed)
uniform vec2 u_scale;
uniform vec2 u_srcOffset;
uniform float u_cornerRadius;
uniform int u_usePicture;       // 1: the picture at print resolution for this tile (u_picture), the bleed made here
uniform sampler2D u_picture;    // its window of the card, rows bottom-up, with mipmaps for mirror-soft
uniform vec4 u_picWin;          // that window: x, y (from the top), width, height in output pixels

${DARKEN_UNIFORMS_GLSL}

out vec4 outColor;

${DARKEN_FUNCTIONS_GLSL}

// The picture at an output position (y down)
vec2 picUv(vec2 outPos) {
    return vec2((outPos.x - u_picWin.x) / u_picWin.z, (u_picWin.y + u_picWin.w - outPos.y) / u_picWin.w);
}
vec4 pictureAt(vec2 c) { return textureLod(u_picture, picUv((c + u_offset) / u_virtScale), 0.0); }

// The colour the whole-card render's nearest-picture-pixel search finds, where it is
// sure to be the pixel straight across the edge: on a straight part of the edge (not
// in a corner zone) and opaque. Elsewhere (corner zones, see-through pixels) false.
bool edgePixel(vec2 c, out vec3 rgb) {
    vec2 p = clamp(c, vec2(0.5), u_imageSize - 0.5);
    float r = u_cornerRadius;
    rgb = vec3(0.0);
    if ((p.x < r || p.x > u_imageSize.x - r) && (p.y < r || p.y > u_imageSize.y - r)) return false;
    vec4 s = pictureAt(p);
    rgb = s.rgb;
    return s.a == 1.0;
}
vec4 pictureAtLod(vec2 c, float lod) { return textureLod(u_picture, picUv((c + u_offset) / u_virtScale), lod); }
float pictureScale() { return 1.0; }

${BLEED_FILL_GLSL}

vec3 darken(vec3 c, vec2 p) {
    if (u_darkenMode == 1) return applyDarkenAll(c);
    if (u_darkenMode == 2) return applyEdgeContrast(c, p);
    if (u_darkenMode == 3) return applyFullContrast(c);
    return c;
}

${PLAIN_ALPHA_GLSL}

vec4 sampleSrc(vec2 srcPx) {
    return plainAlpha(texture(u_src, (srcPx - u_srcCrop.xy) / u_srcCrop.zw));
}

// Same mapping as FS_INIT / FS_FINAL (their y axis points up), in y-down pixels
vec2 contentToSource(vec2 c) {
    float sx = c.x / u_scale.x + u_srcOffset.x;
    float syUp = (u_imageSize.y - c.y) / u_scale.y + u_srcOffset.y;
    return vec2(sx, u_srcSize.y - syUp);
}

${OWN_CORNER_GLSL}

bool insideRounded(vec2 c) {
    float r = u_cornerRadius;
    if ((c.x < r || c.x > u_imageSize.x - r) && (c.y < r || c.y > u_imageSize.y - r)) {
        float cx = c.x < r ? r : u_imageSize.x - r;
        float cy = c.y < r ? r : u_imageSize.y - r;
        return distance(c, vec2(cx, cy)) <= r;
    }
    return true;
}

// Whether a place of the picture shows it as it is, clear or not
bool showsOwn(vec2 p) { return besideClearCorner(p) || (insideRounded(p) && !inFilledCorner(p)); }

void main() {
    vec2 local = vec2(gl_FragCoord.x, u_targetSize.y - gl_FragCoord.y);
    vec2 outPx = clamp(u_origin + local, vec2(0.5), u_outSize - 0.5);
    vec2 v = outPx * u_virtScale;

    if (u_usePicture == 1) {
        // The picture at print resolution; outside it the fill is made here, at this
        // resolution, from the picture (the working render gives the extend colour, undarkened)
        if (u_mode == 1) {
            vec4 color = textureLod(u_picture, picUv(outPx), 0.0);
            outColor = vec4(darken(color.rgb, v), color.a);
            return;
        }
        vec2 c = v - u_offset;
        bool inside = c.x >= 0.0 && c.y >= 0.0 && c.x < u_imageSize.x && c.y < u_imageSize.y;
        bool rounded = inside && insideRounded(c);
        // What the picture shows, its own colour and opacity where it is partly see-through:
        // here, or at its edge for the bleed beside one whose clear areas are kept
        vec2 p = inside ? c : ontoPicture(c);
        bool own = (inside || u_keepsClear == 1) && showsOwn(p);
        vec4 src = inside ? pictureAt(c) : own ? continued(pictureAt(p)) : vec4(0.0);
        if (inside && (rounded && src.a == 1.0 || own && src.a > 0.0)) {
            outColor = vec4(darken(src.rgb, v), src.a);
            return;
        }
        // Extend: the picture's edge pixel at this resolution (one partly see-through where
        // it is kept so); in corner zones and on other see-through pixels the working
        // render's nearest colour
        vec3 ext = src.rgb;
        if (!(own && src.a > 0.0 && src.a < 1.0) && !edgePixel(c, ext)) {
            vec2 fillPx = u_fillMap.xy + c * u_fillMap.zw;
            ext = texture(u_fill, fillPx / u_fillSize).rgb;
        }
        vec3 col = ext;
        bool exactColor = false;
        if (!inside && u_fillType != 0) {
            col = bleedFillColor(c, ext);
            exactColor = u_fillType == 3 && u_fillExact == 1;
        }
        outColor = vec4(exactColor ? col : darken(col, v), own ? src.a : 1.0);
        return;
    }

    if (u_mode == 1) {
        vec4 color = sampleSrc(v / u_resolution * u_srcSize);
        outColor = vec4(darken(color.rgb, v), color.a);
        return;
    }

    vec2 c = v - u_offset;
    bool inside = c.x >= 0.0 && c.y >= 0.0 && c.x < u_imageSize.x && c.y < u_imageSize.y;
    bool rounded = inside && insideRounded(c);
    vec2 p = inside ? c : ontoPicture(c);
    bool own = (inside || u_keepsClear == 1) && showsOwn(p);
    vec4 src = inside || own ? sampleSrc(contentToSource(p)) : vec4(0.0);
    if (!inside) src = continued(src);
    if (inside && (rounded && src.a == 1.0 || own && src.a > 0.0)) {
        outColor = vec4(darken(src.rgb, v), src.a);
        return;
    }
    vec2 fillPx = u_fillMap.xy + c * u_fillMap.zw;
    vec3 fill = texture(u_fill, fillPx / u_fillSize).rgb;
    outColor = vec4(fill, own ? src.a : 1.0);
}
`;

/** The card editor's adjustment shader, reading its input through a tile window. */
export function tiledAdjustmentShader(fragment: string = FS_CARD_CANVAS): string {
    const decl = "uniform sampler2D u_baseTexture;";
    if (!fragment.includes(decl)) throw new Error("Unexpected adjustment shader");
    const helper = `${decl}
uniform vec4 u_tileMap;   // input texture: left and bottom edge in output pixels (y down), texture size
uniform vec2 u_cardPx;    // output card size
vec4 sampleBase(vec2 uv) {
    vec2 px = uv * u_cardPx;
    // The input was rendered bottom-up, so its first row is the region's bottom edge
    return texture(u_baseTexture, vec2((px.x - u_tileMap.x) / u_tileMap.z, (u_tileMap.y - px.y) / u_tileMap.w));
}`;
    // The order matters: the helper's own texture() read must not be replaced
    return fragment.replace(/texture\(u_baseTexture,\s*/g, "sampleBase(").replace(decl, helper);
}

const ADJUST_UNIFORMS = [
    "u_baseTexture", "u_resolution", "u_brightness", "u_contrast", "u_saturation", "u_sharpness", "u_pop",
    "u_hueShift", "u_sepia", "u_tintColor", "u_tintAmount", "u_redBalance", "u_greenBalance", "u_blueBalance",
    "u_cyanBalance", "u_magentaBalance", "u_yellowBalance", "u_blackBalance", "u_shadowsIntensity",
    "u_midtonesIntensity", "u_highlightsIntensity", "u_noiseReduction", "u_cmykPreview", "u_holoEffect",
    "u_holoStrength", "u_holoAreaMode", "u_holoAreaThreshold", "u_holoAngle", "u_holoSweepWidth",
    "u_holoStarSize", "u_holoStarVariety", "u_holoBlur", "u_holoProbability", "u_holoUvOffset", "u_holoUvScale",
    "u_colorReplaceEnabled", "u_colorReplaceSource", "u_colorReplaceTarget", "u_colorReplaceThreshold",
    "u_gamma", "u_vignetteAmount", "u_vignetteSize", "u_vignetteFeather",
] as const;

interface TileGl {
    canvas: OffscreenCanvas;
    gl: WebGL2RenderingContext;
    compose: WebGLProgram;
    adjust: WebGLProgram | null;
    quad: WebGLBuffer;
}

let shared: { canvas: OffscreenCanvas; gl: WebGL2RenderingContext; quad: WebGLBuffer } | null = null;
let adjustSource: string | null = null;

/** One GL context per worker, kept between cards. cachedProgram resets every uniform to zero. */
function tileGl(needAdjust: boolean): TileGl {
    if (shared && shared.gl.isContextLost()) shared = null;
    if (!shared) {
        const canvas = new OffscreenCanvas(TILE_PX, TILE_PX);
        const gl = canvas.getContext("webgl2", { premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false });
        if (!gl) throw new Error("WebGL2 not supported");
        const quad = gl.createBuffer();
        if (!quad) throw new Error("Failed to create buffer");
        gl.bindBuffer(gl.ARRAY_BUFFER, quad);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        shared = { canvas, gl, quad };
    }
    const { gl } = shared;
    const adjust = needAdjust ? cachedProgram(gl, VS_TILE_UV, (adjustSource ??= tiledAdjustmentShader())) : null;
    return { ...shared, compose: cachedProgram(gl, VS_FULL, FS_COMPOSE), adjust };
}

function texture(gl: WebGL2RenderingContext, source: TexImageSource | null, w: number, h: number, linear: boolean): WebGLTexture {
    const t = gl.createTexture();
    if (!t) throw new Error("Failed to create texture");
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    if (source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const f = linear ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
}

function drawQuad(gl: WebGL2RenderingContext, prog: WebGLProgram, quad: WebGLBuffer): void {
    const loc = gl.getAttribLocation(prog, "a_position");
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

/** Throws when the device cannot hold the canvas. Allocation is lazy, so one pixel is drawn and read back. */
export function createOutputCanvas(width: number, height: number): OffscreenCanvas {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error(`Could not create a ${width}x${height} canvas`);
    ctx.fillStyle = "#000";
    ctx.fillRect(width - 1, height - 1, 1, 1);
    if (ctx.getImageData(width - 1, height - 1, 1, 1).data[3] !== 255) {
        canvas.width = 0;
        canvas.height = 0;
        throw new Error(`This device cannot hold a ${width}x${height} card image`);
    }
    ctx.clearRect(width - 1, height - 1, 1, 1);
    return canvas;
}

/**
 * The whole card at low resolution, made by the whole-card renderer, to check every tile against.
 * A tile that shows the wrong part of the card fails the render, and the export retries at a lower
 * resolution. Guards against browser faults such as Firefox uploading a cropped ImageBitmap whole.
 */
interface TileGuard { w: number; h: number; data: Uint8ClampedArray }
/** Width of the reference in pixels. */
const GUARD_WIDTH = 768;
/** Side of the compared blocks in output pixels; GUARD_GRID x GUARD_GRID blocks per tile. */
const GUARD_BLOCK = 32;
const GUARD_GRID = 5;
/** Which of a tile's sorted block differences decides (0.5: the median). */
const GUARD_QUANTILE = 0.5;
/**
 * Largest accepted difference from the reference (0..255, premultiplied RGB). Measured: correct
 * tiles stay within about 3, tiles showing another part of the card start at about 20.
 */
export const TILE_GUARD_LIMIT = 12;

export class TileMismatchError extends Error {}

/** Replaceable by tests that need a broken crop. */
export const tileSourceCrop = { crop: cropBitmap };

function tileGuard(card: OffscreenCanvas): TileGuard {
    const w = Math.min(GUARD_WIDTH, card.width);
    const h = Math.max(1, Math.round((card.height * w) / card.width));
    const c = new OffscreenCanvas(w, h);
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(card, 0, 0, w, h);
    return { w, h, data: ctx.getImageData(0, 0, w, h).data };
}

/**
 * Mean premultiplied RGB of the reference over a rectangle of the card (0..1). Pixels are weighted
 * by coverage, so a sharp edge weighs the same here as in the block it is compared with.
 */
function guardSample(g: TileGuard, fx0: number, fy0: number, fx1: number, fy1: number): number[] {
    const gx0 = fx0 * g.w, gx1 = fx1 * g.w, gy0 = fy0 * g.h, gy1 = fy1 * g.h;
    const acc = [0, 0, 0];
    let n = 0;
    for (let y = Math.max(0, Math.floor(gy0)); y < Math.min(g.h, Math.ceil(gy1)); y++) {
        const wy = Math.min(y + 1, gy1) - Math.max(y, gy0);
        for (let x = Math.max(0, Math.floor(gx0)); x < Math.min(g.w, Math.ceil(gx1)); x++) {
            const wgt = wy * (Math.min(x + 1, gx1) - Math.max(x, gx0));
            if (wgt <= 0) continue;
            const i = (y * g.w + x) * 4;
            const a = (g.data[i + 3] / 255) * wgt;
            acc[0] += g.data[i] * a; acc[1] += g.data[i + 1] * a; acc[2] += g.data[i + 2] * a;
            n += wgt;
        }
    }
    return acc.map((v) => v / Math.max(1e-9, n));
}

/** Set `tiles` to an array to collect every tile's sorted block differences (tests). */
export const tileGuardTrace: { tiles: number[][] | null } = { tiles: null };

/** Sorted block differences between the reference and the tile in the bound framebuffer, before any adjustment. */
export function tileGuardDifferences(
    gl: WebGL2RenderingContext, g: TileGuard,
    t: { tx: number; ty: number; tw: number; th: number; cx0: number; cy0: number; cw: number; ch: number; width: number; height: number },
): number[] {
    const n = GUARD_GRID;
    const bs = Math.max(2, Math.min(GUARD_BLOCK, Math.floor(t.tw / n), Math.floor(t.th / n)));
    const px = new Uint8Array(bs * bs * 4);
    const diffs: number[] = [];
    const at = Array.from({ length: n }, (_, i) => (i + 0.5) / n);
    for (const fy of at) {
        for (const fx of at) {
            const ox = Math.round(t.tx + fx * t.tw), oy = Math.round(t.ty + fy * t.th);
            // Framebuffer rows count from the bottom of the composed area
            const bx = Math.min(Math.max(0, ox - t.cx0 - (bs >> 1)), t.cw - bs);
            const by = Math.min(Math.max(0, t.ch - (oy - t.cy0) - (bs >> 1)), t.ch - bs);
            gl.readPixels(bx, by, bs, bs, gl.RGBA, gl.UNSIGNED_BYTE, px);
            const acc = [0, 0, 0];
            for (let i = 0; i < px.length; i += 4) {
                const a = px[i + 3] / 255;
                acc[0] += px[i] * a; acc[1] += px[i + 1] * a; acc[2] += px[i + 2] * a;
            }
            const mean = acc.map((v) => v / (bs * bs));
            // Back to card pixels, rows from the top
            const x0 = t.cx0 + bx, y0 = t.cy0 + t.ch - by - bs;
            const ref = guardSample(g, x0 / t.width, y0 / t.height, (x0 + bs) / t.width, (y0 + bs) / t.height);
            diffs.push(Math.max(...mean.map((v, i) => Math.abs(v - ref[i]))));
        }
    }
    diffs.sort((a, b) => a - b);
    tileGuardTrace.tiles?.push(diffs);
    return diffs;
}

export function tileGuardVerdict(diffs: number[]): number {
    return diffs[Math.floor(diffs.length * GUARD_QUANTILE)];
}

/**
 * The window of the card a tile's picture must cover: the composed area plus the picture pixels its
 * bleed reads (edge pixels for extend, reflections for mirror) with `reach` around, snapped to
 * `grid`. `box` is the picture in output pixels, rows from the top; null without generated bleed.
 */
function pictureWindow(
    cx0: number, cy0: number, cw: number, ch: number, width: number, height: number,
    box: { x0: number; x1: number; y0: number; y1: number } | null, mirror: boolean, reach: number, grid: number,
): { x: number; y: number; width: number; height: number } {
    let x0 = Math.max(0, cx0), y0 = Math.max(0, cy0);
    let x1 = Math.min(width, cx0 + cw), y1 = Math.min(height, cy0 + ch);
    if (box && (x0 < box.x0 || x1 > box.x1 || y0 < box.y0 || y1 > box.y1)) {
        const span = (a: number, b: number, lo: number, hi: number): [number, number] => {
            let s0 = a, s1 = b;
            if (a < lo) s1 = Math.max(s1, mirror ? Math.min(hi, 2 * lo - a) : lo + 1);
            if (b > hi) s0 = Math.min(s0, mirror ? Math.max(lo, 2 * hi - b) : hi - 1);
            return [s0, s1];
        };
        [x0, x1] = span(x0, x1, box.x0, box.x1);
        [y0, y1] = span(y0, y1, box.y0, box.y1);
        x0 -= reach; y0 -= reach; x1 += reach; y1 += reach;
    }
    const gx0 = Math.max(0, Math.floor(x0 / grid) * grid), gy0 = Math.max(0, Math.floor(y0 / grid) * grid);
    const gx1 = Math.ceil(Math.min(x1, width + reach) / grid) * grid, gy1 = Math.ceil(Math.min(y1, height + reach) / grid) * grid;
    return { x: gx0, y: gy0, width: Math.max(grid, gx1 - gx0), height: Math.max(grid, gy1 - gy0) };
}

/** A copy of the source no larger than the working-resolution fill needs. */
async function fillSource(img: ImageBitmap, contentWidthAtWorking: number, inputBleedFraction: number): Promise<ImageBitmap> {
    const wanted = Math.ceil(contentWidthAtWorking * (1 + 2 * inputBleedFraction) * 1.5);
    if (img.width <= wanted) return img;
    const scale = wanted / img.width;
    return createImageBitmap(img, { resizeWidth: wanted, resizeHeight: Math.max(1, Math.round(img.height * scale)), resizeQuality: "high" });
}

export async function renderFaceTiled(input: TiledFaceInput): Promise<OffscreenCanvas> {
    const { img, dpi, width, height } = input;
    const darkenInt = darkenModeToInt(input.darkenMode);

    // The content starts at a whole output pixel, so a source already at the export resolution
    // lands pixel for pixel, without resampling
    const method = input.resample ?? "bilinear";
    const picMode = method !== "bilinear";
    const card = input.card;
    const fit = input.mode === "fill" ? input.fit : undefined;
    const geo = bleedGeometry(img.width, img.height, input.mode === "fill" ? input.bleedMm : 0, {
        card, fit, unit: "mm", dpi, inputBleed: input.mode === "fill" ? input.inputBleedMm : 0, exact: picMode,
    });
    const box = shaderPictureBox(geo, picMode);
    const virtW = width;
    const virtH = height;

    let fill: OffscreenCanvas | null = null;
    let fillMap = [0, 0, 1, 1];
    let darknessFactor = 0.5;
    if (input.mode === "fill") {
        let lastError: unknown = null;
        for (const workDpi of fillWorkingDpis({ widthMm: card.widthMm + 2 * input.bleedMm, heightMm: card.heightMm + 2 * input.bleedMm })) {
            if (picMode) {
                // Only the extend colours are needed, undarkened: the tiles darken and fill themselves.
                // Made by the same filter, without browser resizing
                try {
                    darknessFactor = darkenInt > 0 ? computeDarknessFactor(img) : 0.5;
                    fill = await generateBleedCanvasWebGL(img, input.bleedMm, {
                        card, fit, isPersons: input.isPersons, unit: "mm", dpi: workDpi, inputBleed: input.inputBleedMm, darkenMode: "none", resample: method,
                    });
                    const rx = fill.width / width, ry = fill.height / height;
                    fillMap = [box.x * rx, box.y * ry, rx, ry];
                    lastError = null;
                    break;
                } catch (e) {
                    // Restarts the whole card on the CPU, so no lower resolution is tried
                    if (e instanceof ExecutorSwitch) throw e;
                    lastError = e;
                    continue;
                }
            }
            const contentW = MM_TO_PX(card.widthMm, workDpi);
            const small = await fillSource(img, contentW, input.inputBleedMm / card.widthMm);
            try {
                darknessFactor = darkenInt > 0 ? computeDarknessFactor(small) : 0.5;
                fill = await generateBleedCanvasWebGL(small, input.bleedMm, {
                    card, fit, isPersons: input.isPersons, unit: "mm", dpi: workDpi, inputBleed: input.inputBleedMm, darkenMode: input.darkenMode, ...input.darken, fill: input.fill,
                });
                // Maps a picture pixel to the same one in the working render; both layouts centre the picture
                const work = bleedGeometry(small.width, small.height, input.bleedMm, { card, fit, unit: "mm", dpi: workDpi, inputBleed: input.inputBleedMm });
                fillMap = [work.picOffsetX, work.picOffsetY, work.picWidth / geo.picWidth, work.picHeight / geo.picHeight];
                lastError = null;
                break;
            } catch (e) {
                lastError = e;
            } finally {
                if (small !== img) small.close();
            }
        }
        if (!fill) throw lastError ?? new Error("The bleed could not be generated");
    } else if (darkenInt > 0) {
        darknessFactor = computeDarknessFactor(img);
    }

    // The reference must be darkened and filled like the tiles
    let guard: TileGuard;
    if (picMode) {
        const refPx = GUARD_WIDTH;
        const ref = input.mode === "fill"
            ? await generateBleedCanvasWebGL(img, input.bleedMm, {
                card, fit, isPersons: input.isPersons, unit: "mm", dpi: (refPx / (card.widthMm + 2 * input.bleedMm)) * CONSTANTS.MM_PER_IN,
                inputBleed: input.inputBleedMm, darkenMode: input.darkenMode, ...input.darken, fill: input.fill, resample: "lanczos",
            })
            : await renderBleedCanvasDirect(img, refPx, Math.max(1, Math.round((height * refPx) / width)), {
                darkenMode: darkenInt, ...input.darken, mimeType: "image/png", resample: "lanczos",
            });
        guard = tileGuard(ref);
        ref.width = 0;
        ref.height = 0;
    } else if (fill) {
        guard = tileGuard(fill);
    } else {
        const rw = GUARD_WIDTH;
        const rh = Math.max(1, Math.round((height * rw) / width));
        const small = await createImageBitmap(img, { resizeWidth: rw, resizeHeight: rh, resizeQuality: "high" });
        try {
            const ref = await renderBleedCanvasDirect(small, rw, rh, { darkenMode: darkenInt, ...input.darken, mimeType: "image/png" });
            guard = tileGuard(ref);
            ref.width = 0;
            ref.height = 0;
        } finally {
            small.close();
        }
    }

    const out = createOutputCanvas(width, height);
    const outCtx = out.getContext("2d", { willReadFrequently: true })!;

    const adjustParams = input.overrides ? overridesToRenderParams(input.overrides, input.darkenMode) : null;
    if (adjustParams) adjustParams.dpi = dpi;
    const t = tileGl(!!adjustParams);
    const { gl } = t;

    const fillTex = fill ? texture(gl, fill, fill.width, fill.height, true) : texture(gl, null, 1, 1, false);
    const fillSize = fill ? [fill.width, fill.height] : [1, 1];
    if (fill) { fill.width = 0; fill.height = 0; }

    // Adjustments read neighbours up to kernelScale pixels away
    const kernelScale = Math.max(1, dpi / CONSTANTS.SCREEN_DPI);
    const margin = adjustParams ? Math.ceil(kernelScale) + 2 : 0;
    const virtScaleX = virtW / width;
    const virtScaleY = virtH / height;

    gl.useProgram(t.compose);
    const u = (name: string) => gl.getUniformLocation(t.compose, name);
    gl.uniform1i(u("u_src"), 0);
    gl.uniform1i(u("u_fill"), 1);
    gl.uniform2f(u("u_srcSize"), img.width, img.height);
    gl.uniform2f(u("u_fillSize"), fillSize[0], fillSize[1]);
    gl.uniform4f(u("u_fillMap"), fillMap[0], fillMap[1], fillMap[2], fillMap[3]);
    gl.uniform1i(u("u_mode"), input.mode === "fill" ? 0 : 1);
    gl.uniform2f(u("u_outSize"), width, height);
    gl.uniform2f(u("u_virtScale"), virtScaleX, virtScaleY);
    gl.uniform2f(u("u_resolution"), virtW, virtH);
    gl.uniform2f(u("u_imageSize"), box.w, box.h);
    gl.uniform2f(u("u_offset"), box.x, box.y);
    gl.uniform2f(u("u_scale"), geo.scaleX, geo.scaleY);
    gl.uniform2f(u("u_srcOffset"), geo.picSrcOffsetX, geo.picSrcOffsetY);
    gl.uniform1f(u("u_cornerRadius"), fit === "contain" ? 0 : cornerZonePx(card.cornerRadiusMm, box.w, box.h, dpi));
    setOwnCorners(gl, t.compose, { img, isPersons: input.isPersons, card, dpi }, geo, "down");
    gl.uniform1i(u("u_darkenMode"), darkenInt);
    gl.uniform1f(u("u_darknessFactor"), darknessFactor);
    gl.uniform1f(u("u_darkenThreshold"), input.darken.darkenThreshold);
    gl.uniform1f(u("u_darkenContrast"), input.darken.darkenContrast);
    gl.uniform1f(u("u_darkenEdgeWidth"), input.darken.darkenEdgeWidth);
    gl.uniform1f(u("u_darkenAmount"), input.darken.darkenAmount);
    gl.uniform1f(u("u_darkenBrightness"), input.darken.darkenBrightness);
    gl.uniform1i(u("u_usePicture"), picMode ? 1 : 0);
    gl.uniform1i(u("u_picture"), 2);
    if (picMode) {
        const f = input.fill ?? { type: "extend" as const, rgb: [0, 0, 0] as [number, number, number] };
        gl.uniform1i(u("u_fillType"), { extend: 0, mirror: 1, "mirror-soft": 2, solid: 3 }[f.type]);
        gl.uniform3f(u("u_fillColor"), f.rgb[0] / 255, f.rgb[1] / 255, f.rgb[2] / 255);
        gl.uniform1i(u("u_fillExact"), f.type === "solid" && f.exact ? 1 : 0);
        gl.uniform1f(u("u_pxPerMm"), dpi / CONSTANTS.MM_PER_IN);
    }
    const fillType = input.mode === "fill" ? (input.fill?.type ?? "extend") : "extend";
    const picMapping = picMode
        ? (input.mode === "fill"
            ? pictureMapping(geo, img.height)
            : { mx: { a: img.width / width, b: -0.5 }, my: { a: img.height / height, b: -0.5 } })
        : null;
    // Picture windows sit on a grid so that the mipmap blocks read by the soft blur line up across tiles
    const softRadius = SOFT_BLUR_MAX_MM * (dpi / CONSTANTS.MM_PER_IN);
    const reach = fillType === "mirror-soft" ? Math.ceil(softRadius) + 2 : 1;
    const grid = fillType === "mirror-soft" ? Math.max(64, 2 ** Math.ceil(Math.log2(Math.max(1, (2 * softRadius) / Math.sqrt(32))))) : 64;
    const picBox = input.mode === "fill" ? { x0: box.x, x1: box.x + box.w, y0: height - box.y - box.h, y1: height - box.y } : null;

    /** Output pixels to source pixels */
    const toSource = (ox: number, oy: number): [number, number] => {
        const vx = ox * virtScaleX;
        const vy = oy * virtScaleY;
        if (input.mode === "direct") return [(vx / virtW) * img.width, (vy / virtH) * img.height];
        const cx = vx - geo.bleed;
        const cy = vy - geo.bleed;
        const sx = cx / geo.scaleX + geo.sourceOffsetX;
        const syUp = (geo.targetCardHeight - cy) / geo.scaleY + geo.sourceOffsetY;
        return [sx, img.height - syUp];
    };

    const cols = Math.ceil(width / TILE_PX);
    const rows = Math.ceil(height / TILE_PX);
    const total = cols * rows;
    let done = 0;
    let composed: WebGLTexture | null = null;
    let fbo: WebGLFramebuffer | null = null;
    try {
        if (adjustParams) {
            composed = texture(gl, null, TILE_PX + 2 * margin, TILE_PX + 2 * margin, false);
            fbo = gl.createFramebuffer();
            gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, composed, 0);
            if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("Framebuffer is not complete");
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        }
        for (let row = 0; row < rows; row++) {
            for (let col = 0; col < cols; col++) {
                const tx = col * TILE_PX;
                const ty = row * TILE_PX;
                const tw = Math.min(TILE_PX, width - tx);
                const th = Math.min(TILE_PX, height - ty);
                const cx0 = tx - margin, cy0 = ty - margin, cw = tw + 2 * margin, ch = th + 2 * margin;

                // Source pixels this area reads, with 2 px of room for bilinear filtering. An area
                // entirely in the bleed still reads the edge it continues
                const corners = [toSource(Math.max(0, cx0), Math.max(0, cy0)), toSource(Math.min(width, cx0 + cw), Math.min(height, cy0 + ch))];
                const sx0 = Math.min(img.width - 1, Math.max(0, Math.floor(Math.min(corners[0][0], corners[1][0])) - 2));
                const sy0 = Math.min(img.height - 1, Math.max(0, Math.floor(Math.min(corners[0][1], corners[1][1])) - 2));
                const sx1 = Math.max(1, Math.min(img.width, Math.ceil(Math.max(corners[0][0], corners[1][0])) + 2));
                const sy1 = Math.max(1, Math.min(img.height, Math.ceil(Math.max(corners[0][1], corners[1][1])) + 2));
                let srcTex: WebGLTexture | null = null;
                let crop: ImageBitmap | null = null;
                let pic: WebGLTexture | null = null;
                try {
                    if (picMode && picMapping) {
                        const win = pictureWindow(cx0, cy0, cw, ch, width, height, picBox, fillType === "mirror" || fillType === "mirror-soft", reach, grid);
                        pic = await renderPicture(gl, { source: img, mx: picMapping.mx, my: picMapping.my, window: win, renderWidth: width, renderHeight: height, method: method as Exclude<ResampleMethod, "bilinear"> });
                        gl.bindTexture(gl.TEXTURE_2D, pic);
                        const mips = fillType === "mirror-soft";
                        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
                        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
                        if (mips) gl.generateMipmap(gl.TEXTURE_2D);
                        gl.useProgram(t.compose);
                        gl.uniform4f(u("u_picWin"), win.x, win.y, win.width, win.height);
                        srcTex = texture(gl, null, 1, 1, false);
                    } else if (sx1 > sx0 && sy1 > sy0) {
                        // A canvas copy, not a cropped ImageBitmap: Firefox would upload the whole image
                        crop = await tileSourceCrop.crop(img, sx0, sy0, sx1 - sx0, sy1 - sy0);
                        srcTex = texture(gl, crop, crop.width, crop.height, true);
                    } else {
                        srcTex = texture(gl, null, 1, 1, false);
                    }
                    gl.useProgram(t.compose);
                    gl.uniform4f(u("u_srcCrop"), sx0, sy0, Math.max(1, sx1 - sx0), Math.max(1, sy1 - sy0));
                    gl.uniform2f(u("u_origin"), cx0, cy0);
                    gl.uniform2f(u("u_targetSize"), cw, ch);
                    gl.activeTexture(gl.TEXTURE0);
                    gl.bindTexture(gl.TEXTURE_2D, srcTex);
                    gl.activeTexture(gl.TEXTURE1);
                    gl.bindTexture(gl.TEXTURE_2D, fillTex);
                    gl.activeTexture(gl.TEXTURE2);
                    gl.bindTexture(gl.TEXTURE_2D, pic);
                    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
                    gl.viewport(0, 0, cw, ch);
                    drawQuad(gl, t.compose, t.quad);
                    const off = tileGuardVerdict(tileGuardDifferences(gl, guard, { tx, ty, tw, th, cx0, cy0, cw, ch, width, height }));
                    if (off > TILE_GUARD_LIMIT) {
                        throw new TileMismatchError(`A part of the card at ${dpi} dpi did not match the card (difference ${Math.round(off)}); it is printed at a lower resolution`);
                    }

                    if (adjustParams && t.adjust && composed) {
                        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
                        gl.useProgram(t.adjust);
                        const au = (name: string) => gl.getUniformLocation(t.adjust!, name);
                        const locs = Object.fromEntries(ADJUST_UNIFORMS.map((n) => [n, au(n)])) as unknown as UniformLocations;
                        updateUniforms(gl, locs, adjustParams, width, height);
                        gl.uniform4f(au("u_tileMap"), cx0, cy0 + ch, TILE_PX + 2 * margin, TILE_PX + 2 * margin);
                        gl.uniform2f(au("u_cardPx"), width, height);
                        gl.uniform4f(au("u_uvRect"), tx / width, ty / height, tw / width, th / height);
                        gl.activeTexture(gl.TEXTURE0);
                        gl.bindTexture(gl.TEXTURE_2D, composed);
                        gl.uniform1i(au("u_baseTexture"), 0);
                        gl.viewport(0, 0, tw, th);
                        drawQuad(gl, t.adjust, t.quad);
                        outCtx.drawImage(t.canvas, 0, TILE_PX - th, tw, th, tx, ty, tw, th);
                    } else {
                        outCtx.drawImage(t.canvas, 0, TILE_PX - th, tw, th, tx, ty, tw, th);
                    }
                } finally {
                    if (srcTex) gl.deleteTexture(srcTex);
                    if (pic) gl.deleteTexture(pic);
                    crop?.close();
                    // Firefox keeps deleted textures until a flush
                    gl.flush();
                }
                done++;
                input.onProgress?.(done / total);
                if (gl.isContextLost()) throw new Error("The GPU context was lost");
            }
        }
    } catch (e) {
        out.width = 0;
        out.height = 0;
        throw e;
    } finally {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        if (fbo) gl.deleteFramebuffer(fbo);
        if (composed) gl.deleteTexture(composed);
        gl.deleteTexture(fillTex);
        gl.flush();
    }
    return out;
}
