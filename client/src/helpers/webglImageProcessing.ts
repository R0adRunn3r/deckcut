import {
    getBleedInPixels,
    computeDarknessFactorFromPixels,
} from "./imageProcessing";
import {
    createTexture,
    createFramebuffer,
    createQuadBuffer,
} from "./webgl/webglUtils";
import { cachedProgram } from "./webgl/programCache";
import { VS_QUAD, FS_INIT, FS_STEP, FS_FINAL, FS_DIRECT } from "./webgl/shaders";
import type { BleedFill, DarkenMode } from "@/types";
import { darkenModeToInt } from "../components/CardCanvas/types";
import { cornerZonePx, hexToRgb255 } from "./bleedFill";
import type { CardSize } from "./cardSize";
import { borderColorOfBitmap } from "./borderColor";
import { cornersOf } from "./pictureEdges";
import { debugLog } from "./debug";
import { axisFromGeometry, rowAxisFromGeometry, type AxisMap, type ResampleMethod } from "./resample/kernel";
import { onOneExecutor, renderPicture } from "./resample/gl";
import { CONSTANTS, MM_TO_PX } from "../constants/commonConstants";

const WEBGL_DEBUG = true;
let webglContextCount = 0;
let webglContextsCreated = 0;

function webglLog(message: string, ...args: unknown[]) {
    if (WEBGL_DEBUG) {
        debugLog(`[WebGL] ${message}`, ...args);
    }
}

function trackContextCreation(source: string): number {
    webglContextCount++;
    webglContextsCreated++;
    const id = webglContextsCreated;
    webglLog(`Context CREATED #${id} by ${source} (active: ${webglContextCount})`);
    return id;
}

function trackContextRelease(id: number, source: string) {
    webglContextCount--;
    webglLog(`Context RELEASED #${id} by ${source} (active: ${webglContextCount})`);
}

/** Keeps one WebGL context per purpose and reuses it for every render, because browsers limit the number of contexts. */
class WebGLContextManager {
    private canvas: OffscreenCanvas | null = null;
    private gl: WebGL2RenderingContext | null = null;
    private isContextLost = false;
    private contextId = 0;
    private readonly purpose: string;

    constructor(purpose: string) {
        this.purpose = purpose;
    }

    getContext(width: number, height: number): { canvas: OffscreenCanvas; gl: WebGL2RenderingContext; isNew: boolean } {
        if (this.canvas && this.gl && !this.isContextLost) {
            // A context can be lost before its event is delivered
            if (this.gl.isContextLost()) {
                webglLog(`Context for ${this.purpose} was silently lost, recreating...`);
                this.isContextLost = true;
            } else {
                if (this.canvas.width !== width || this.canvas.height !== height) {
                    this.canvas.width = width;
                    this.canvas.height = height;
                    this.gl.viewport(0, 0, width, height);
                }
                this.requireSize(width, height);
                return { canvas: this.canvas, gl: this.gl, isNew: false };
            }
        }

        this.canvas = new OffscreenCanvas(width, height);
        this.gl = this.canvas.getContext("webgl2", {
            premultipliedAlpha: false,
            preserveDrawingBuffer: true,
            antialias: false,
        });

        if (!this.gl) {
            throw new Error("WebGL2 not supported");
        }

        this.canvas.addEventListener('webglcontextlost', (e) => {
            e.preventDefault();
            webglLog(`Context lost event for ${this.purpose}`);
            this.isContextLost = true;
        });

        this.isContextLost = false;
        this.contextId = trackContextCreation(this.purpose);
        webglLog(`Context manager created new context for ${this.purpose}: ${width}x${height}`);
        this.requireSize(width, height);

        return { canvas: this.canvas, gl: this.gl, isNew: true };
    }

    /**
     * Browsers silently give a smaller drawing buffer when they cannot allocate the requested size, and
     * a render into it would show an enlarged corner of the card. Throws, so that the caller can render
     * smaller (at a lower resolution or in tiles) or report it.
     */
    private requireSize(width: number, height: number): void {
        const gl = this.gl;
        if (!gl || !this.canvas) return;
        if (gl.drawingBufferWidth === width && gl.drawingBufferHeight === height) return;
        const got = `${gl.drawingBufferWidth}x${gl.drawingBufferHeight}`;
        // Frees the memory for the next picture, which may be smaller
        this.canvas.width = 1;
        this.canvas.height = 1;
        throw new Error(`This device cannot render a ${width}x${height} picture in one piece (it offered ${got})`);
    }

    handleContextLost() {
        if (this.contextId > 0) {
            trackContextRelease(this.contextId, this.purpose);
        }
        this.isContextLost = true;
        this.gl = null;
        this.canvas = null;
        webglLog(`Context lost for ${this.purpose}`);
    }

    /** Only when all processing is done: the context is meant to be reused. */
    release() {
        if (this.gl && !this.isContextLost) {
            this.gl.getExtension("WEBGL_lose_context")?.loseContext();
            trackContextRelease(this.contextId, this.purpose);
        }
        this.gl = null;
        this.canvas = null;
        this.isContextLost = false;
        this.contextId = 0;
    }
}

const exportContextManager = new WebGLContextManager('export');
const displayContextManager = new WebGLContextManager('display');
const jfaContextManager = new WebGLContextManager('jfa');
const bleedGenContextManager = new WebGLContextManager('bleed-gen');

const darknessFactorCache = new WeakMap<ImageBitmap, number>();

/** See computeDarknessFactorFromPixels; measured on a copy of at most 256 px. */
export function computeDarknessFactor(img: ImageBitmap): number {
    if (darknessFactorCache.has(img)) {
        return darknessFactorCache.get(img)!;
    }
    const sampleSize = 256;
    const scale = Math.min(1, sampleSize / Math.max(img.width, img.height));
    const w = Math.round(img.width * scale);
    const h = Math.round(img.height * scale);

    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
        return 0.5;
    }
    ctx.drawImage(img, 0, 0, w, h);

    const imageData = ctx.getImageData(0, 0, w, h);

    const factor = computeDarknessFactorFromPixels(imageData.data);
    darknessFactorCache.set(img, factor);
    return factor;
}

/** The passes of the jump flood algorithm (JFA) that generates bleed. */
export interface WebGLPrograms {
    init: WebGLProgram;
    step: WebGLProgram;
    final: WebGLProgram;
}

/** Cached per context, with every uniform reset to zero: do not delete them after a render. */
function initWebGLPrograms(gl: WebGL2RenderingContext): WebGLPrograms {
    return {
        init: cachedProgram(gl, VS_QUAD, FS_INIT),
        step: cachedProgram(gl, VS_QUAD, FS_STEP),
        final: cachedProgram(gl, VS_QUAD, FS_FINAL),
    };
}

/** Returns the texture (texA or texB) that holds the final seed map. */
function runJfaSteps(
    gl: WebGL2RenderingContext,
    stepProgram: WebGLProgram,
    texA: WebGLTexture,
    texB: WebGLTexture,
    fbA: WebGLFramebuffer,
    fbB: WebGLFramebuffer,
    width: number,
    height: number
): WebGLTexture {
    gl.useProgram(stepProgram);
    gl.uniform2f(gl.getUniformLocation(stepProgram, "u_resolution"), width, height);
    const uStepLoc = gl.getUniformLocation(stepProgram, "u_step");
    const uSeedsLoc = gl.getUniformLocation(stepProgram, "u_seeds");

    let currentFb = fbA;
    let currentTex = texA;
    let nextFb = fbB;
    let nextTex = texB;

    const maxDim = Math.max(width, height);
    const steps = Math.ceil(Math.log2(maxDim));

    for (let i = steps - 1; i >= 0; i--) {
        const stepSize = Math.pow(2, i);

        gl.bindFramebuffer(gl.FRAMEBUFFER, nextFb);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, currentTex);
        gl.uniform1i(uSeedsLoc, 0);
        gl.uniform1f(uStepLoc, stepSize);

        gl.drawArrays(gl.TRIANGLES, 0, 6);

        const tempFb = currentFb;
        currentFb = nextFb;
        nextFb = tempFb;

        const tempTex = currentTex;
        currentTex = nextTex;
        nextTex = tempTex;
    }

    return currentTex;
}

/** Covers the target in proportion; the offsets are what overflows on each side. */
function calculateImagePlacement(
    img: { width: number; height: number },
    targetWidth: number,
    targetHeight: number
): {
    drawWidth: number;
    drawHeight: number;
    offsetX: number;
    offsetY: number;
} {
    const aspectRatio = img.width / img.height;
    const targetAspect = targetWidth / targetHeight;

    let drawWidth = targetWidth;
    let drawHeight = targetHeight;
    let offsetX = 0;
    let offsetY = 0;

    if (aspectRatio > targetAspect) {
        drawHeight = targetHeight;
        drawWidth = img.width * (targetHeight / img.height);
        offsetX = (drawWidth - targetWidth) / 2;
    } else {
        drawWidth = targetWidth;
        drawHeight = img.height * (targetWidth / img.width);
        offsetY = (drawHeight - targetHeight) / 2;
    }

    return { drawWidth, drawHeight, offsetX, offsetY };
}

/** The two float render targets the JFA passes alternate between. Frees everything if the GPU cannot allocate them. */
function allocatePingPong(gl: WebGL2RenderingContext, width: number, height: number) {
    const made: { textures: WebGLTexture[]; framebuffers: WebGLFramebuffer[] } = { textures: [], framebuffers: [] };
    try {
        const texA = createTexture(gl, width, height, null, gl.RG32F, gl.RG, gl.FLOAT);
        made.textures.push(texA);
        const texB = createTexture(gl, width, height, null, gl.RG32F, gl.RG, gl.FLOAT);
        made.textures.push(texB);
        const fbA = createFramebuffer(gl, texA);
        made.framebuffers.push(fbA);
        const fbB = createFramebuffer(gl, texB);
        made.framebuffers.push(fbB);
        return { texA, texB, fbA, fbB };
    } catch (error) {
        made.framebuffers.forEach((f) => gl.deleteFramebuffer(f));
        made.textures.forEach((t) => gl.deleteTexture(t));
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.flush();
        throw error;
    }
}

/**
 * Position of the card and its source in a bleed render, shared by the whole-card and the tiled
 * renders. The shaders map srcCoord = contentCoord / scale + sourceOffset, with y upwards.
 *
 * `fit`, for a source without built-in bleed: "cover" (default) covers the trim, centred and cropped;
 * "contain" fits the whole picture inside the trim, and the generated fill covers the gap and the bleed.
 * The picture is never drawn out of proportion.
 */
export function bleedGeometry(
    imgWidth: number,
    imgHeight: number,
    bleedWidth: number,
    opts: { card: Pick<CardSize, "widthMm" | "heightMm">; fit?: "cover" | "contain"; unit?: "mm" | "in"; dpi: number; inputBleed?: number; exact?: boolean },
) {
    const contain = opts.fit === "contain";
    if (opts.exact) return exactBleedGeometry(imgWidth, imgHeight, (opts.unit ?? "mm") === "in" ? bleedWidth * CONSTANTS.MM_PER_IN : bleedWidth, opts.dpi, opts.inputBleed ?? 0, opts.card, contain);
    const dpi = opts.dpi;
    const targetCardWidth = MM_TO_PX(opts.card.widthMm, dpi);
    const targetCardHeight = MM_TO_PX(opts.card.heightMm, dpi);
    const bleed = Math.round(getBleedInPixels(bleedWidth, opts.unit ?? "mm", dpi));
    const finalWidth = Math.ceil(targetCardWidth + bleed * 2);
    const finalHeight = Math.ceil(targetCardHeight + bleed * 2);
    const inputBleedMm = opts.inputBleed ?? 0;

    let scaleX: number, scaleY: number, sourceOffsetX: number, sourceOffsetY: number;
    // "pic": the output area the source covers and the generated bleed starts from: the trim, plus any built-in bleed
    let picOffsetX: number, picOffsetY: number, picWidth: number, picHeight: number, picSrcOffsetX: number, picSrcOffsetY: number;

    if (contain) {
        const scale = Math.min(targetCardWidth / imgWidth, targetCardHeight / imgHeight);
        scaleX = scale;
        scaleY = scale;
        sourceOffsetX = imgWidth / 2 - targetCardWidth / 2 / scale;
        sourceOffsetY = imgHeight / 2 - targetCardHeight / 2 / scale;
        picOffsetX = bleed - sourceOffsetX * scale;
        picOffsetY = bleed - sourceOffsetY * scale;
        picWidth = imgWidth * scale;
        picHeight = imgHeight * scale;
        picSrcOffsetX = 0;
        picSrcOffsetY = 0;
    } else if (inputBleedMm > 0) {
        // The source is the card's width plus its bleed on each side
        const srcBleedX = (inputBleedMm / (opts.card.widthMm + 2 * inputBleedMm)) * imgWidth;
        const scale = targetCardWidth / (imgWidth - 2 * srcBleedX);
        scaleX = scale;
        scaleY = scale;
        sourceOffsetX = imgWidth / 2 - targetCardWidth / 2 / scale;
        sourceOffsetY = imgHeight / 2 - targetCardHeight / 2 / scale;
        // The built-in bleed is kept, and more is generated around it
        picOffsetX = bleed - sourceOffsetX * scale;
        picOffsetY = bleed - sourceOffsetY * scale;
        picWidth = imgWidth * scale;
        picHeight = imgHeight * scale;
        picSrcOffsetX = 0;
        picSrcOffsetY = 0;
    } else {
        const placement = calculateImagePlacement(
            { width: imgWidth, height: imgHeight },
            targetCardWidth,
            targetCardHeight
        );
        scaleX = placement.drawWidth / imgWidth;
        scaleY = placement.drawHeight / imgHeight;
        sourceOffsetX = placement.offsetX / scaleX;
        sourceOffsetY = placement.offsetY / scaleY;
        picOffsetX = bleed;
        picOffsetY = bleed;
        picWidth = targetCardWidth;
        picHeight = targetCardHeight;
        picSrcOffsetX = sourceOffsetX;
        picSrcOffsetY = sourceOffsetY;
    }

    return {
        targetCardWidth,
        targetCardHeight,
        bleed,
        finalWidth,
        finalHeight,
        scaleX,
        scaleY,
        /** Source pixel of the trim's corner (y measured upwards) */
        sourceOffsetX,
        sourceOffsetY,
        /** In output pixels, origin at the lower left */
        picOffsetX,
        picOffsetY,
        picWidth,
        picHeight,
        picSrcOffsetX,
        picSrcOffsetY,
    };
}

/**
 * bleedGeometry for the print-resolution filter: the size of the face (card plus bleed) is rounded
 * only once, as on the page (cardPixelSize), and the picture keeps its fractional position.
 */
function exactBleedGeometry(imgWidth: number, imgHeight: number, bleedMm: number, dpi: number, inputBleedMm: number, card: Pick<CardSize, "widthMm" | "heightMm">, contain: boolean) {
    const W = card.widthMm, H = card.heightMm;
    const finalWidth = Math.round(((W + 2 * bleedMm) / CONSTANTS.MM_PER_IN) * dpi);
    const finalHeight = Math.round(((H + 2 * bleedMm) / CONSTANTS.MM_PER_IN) * dpi);
    // Pixels per mm on each axis, which spreads the rounding of the size evenly
    const kx = finalWidth / (W + 2 * bleedMm), ky = finalHeight / (H + 2 * bleedMm);
    const targetCardWidth = W * kx, targetCardHeight = H * ky;
    const bleedX = bleedMm * kx, bleedY = bleedMm * ky;
    let mmPerSrc: number, sourceOffsetX: number, sourceOffsetY: number;
    let picOffsetX: number, picOffsetY: number, picWidth: number, picHeight: number, picSrcOffsetX: number, picSrcOffsetY: number;
    if (contain) {
        mmPerSrc = Math.min(W / imgWidth, H / imgHeight);
        sourceOffsetX = imgWidth / 2 - W / 2 / mmPerSrc;
        sourceOffsetY = imgHeight / 2 - H / 2 / mmPerSrc;
        picOffsetX = bleedX - sourceOffsetX * mmPerSrc * kx;
        picOffsetY = bleedY - sourceOffsetY * mmPerSrc * ky;
        picWidth = imgWidth * mmPerSrc * kx;
        picHeight = imgHeight * mmPerSrc * ky;
        picSrcOffsetX = 0;
        picSrcOffsetY = 0;
    } else if (inputBleedMm > 0) {
        const srcBleedX = (inputBleedMm / (W + 2 * inputBleedMm)) * imgWidth;
        mmPerSrc = W / (imgWidth - 2 * srcBleedX);
        sourceOffsetX = imgWidth / 2 - W / 2 / mmPerSrc;
        sourceOffsetY = imgHeight / 2 - H / 2 / mmPerSrc;
        picOffsetX = bleedX - sourceOffsetX * mmPerSrc * kx;
        picOffsetY = bleedY - sourceOffsetY * mmPerSrc * ky;
        picWidth = imgWidth * mmPerSrc * kx;
        picHeight = imgHeight * mmPerSrc * ky;
        picSrcOffsetX = 0;
        picSrcOffsetY = 0;
    } else {
        mmPerSrc = Math.max(W / imgWidth, H / imgHeight);
        sourceOffsetX = (imgWidth - W / mmPerSrc) / 2;
        sourceOffsetY = (imgHeight - H / mmPerSrc) / 2;
        picOffsetX = bleedX;
        picOffsetY = bleedY;
        picWidth = targetCardWidth;
        picHeight = targetCardHeight;
        picSrcOffsetX = sourceOffsetX;
        picSrcOffsetY = sourceOffsetY;
    }
    return {
        targetCardWidth,
        targetCardHeight,
        bleed: bleedX,
        bleedY,
        finalWidth,
        finalHeight,
        scaleX: mmPerSrc * kx,
        scaleY: mmPerSrc * ky,
        sourceOffsetX,
        sourceOffsetY,
        picOffsetX,
        picOffsetY,
        picWidth,
        picHeight,
        picSrcOffsetX,
        picSrcOffsetY,
    };
}

/**
 * The box by which the shaders classify pixels as picture, bleed or corner zone. `snap` aligns it to
 * whole pixels, for a picture at print resolution: mirrored bleed then falls on pixel centres and
 * stays as sharp as the picture.
 */
export function shaderPictureBox(g: ReturnType<typeof bleedGeometry>, snap: boolean): { x: number; y: number; w: number; h: number } {
    if (!snap) return { x: g.picOffsetX, y: g.picOffsetY, w: g.picWidth, h: g.picHeight };
    const x = Math.round(g.picOffsetX), y = Math.round(g.picOffsetY);
    return { x, y, w: Math.round(g.picOffsetX + g.picWidth) - x, h: Math.round(g.picOffsetY + g.picHeight) - y };
}

/** For the print-resolution filter: output pixels (rows from the top) to source pixel centres. */
export function pictureMapping(g: ReturnType<typeof bleedGeometry>, sourceHeight: number): { mx: AxisMap; my: AxisMap } {
    return {
        mx: axisFromGeometry(g.scaleX, g.picOffsetX, g.picSrcOffsetX),
        my: rowAxisFromGeometry(g.scaleY, g.picOffsetY, g.picSrcOffsetY, g.finalHeight, sourceHeight),
    };
}

/** A bleed fill with its colour resolved (0..255). */
export interface RenderFill {
    type: BleedFill;
    rgb: [number, number, number];
    /** Solid only: a colour the user chose, which darkening must not change */
    exact?: boolean;
}

const FILL_INT: Record<BleedFill, number> = { extend: 0, mirror: 1, "mirror-soft": 2, solid: 3 };

/** Paper white, for the gap beside a picture shown whole on a card without bleed. */
export const BLANK_FILL: RenderFill = { type: "solid", rgb: [255, 255, 255], exact: true };

/** A solid fill without a colour gets that of the picture's border, measured inside the built-in bleed, or on the whole picture when `whole`. */
export function renderFillFor(
    fill: { type: BleedFill; color: string | null } | undefined,
    img: ImageBitmap,
    builtInBleedMm: number,
    card: CardSize,
    whole = false,
): RenderFill {
    if (!fill || fill.type !== "solid") return { type: fill?.type ?? "extend", rgb: [0, 0, 0] };
    if (fill.color) return { type: "solid", rgb: hexToRgb255(fill.color), exact: true };
    // Black when the border has no opaque pixel
    const measured = borderColorOfBitmap(img, builtInBleedMm, card, whole);
    return { type: "solid", rgb: measured?.rgb ?? [0, 0, 0] };
}

/** Rounded-corner zone in output pixels; 0 for a picture shown whole, whose corners are inside the card. */
function renderCornerZone(card: CardSize, contain: boolean, picW: number, picH: number, dpi: number): number {
    return contain ? 0 : cornerZonePx(card.cornerRadiusMm, picW, picH, dpi);
}

export interface CornerSource {
    img: ImageBitmap;
    /** The user's own picture, whose transparent areas are kept (keepsClearAreas) */
    isPersons: boolean;
    card: CardSize;
    dpi: number;
}

/**
 * Sets the uniforms of OWN_CORNER_GLSL: how far each transparent corner of the picture is filled, or
 * that it is kept, and whether transparent areas are kept, so that no bleed is generated beside them.
 * Corners get a margin of a few pixels for the filter's spread; those cropped away are ignored.
 * @param rows direction of the picture's rows in the program: "down" as in a file
 */
export function setOwnCorners(gl: WebGL2RenderingContext, prog: WebGLProgram, { img, isPersons, card, dpi }: CornerSource, g: ReturnType<typeof bleedGeometry>, rows: "up" | "down"): void {
    const zone = cornerZonePx(card.cornerRadiusMm, g.picWidth, g.picHeight, dpi);
    const cut = Math.max(g.picSrcOffsetX, g.picSrcOffsetY, 0);
    const corners = cornersOf(img, isPersons, zone / g.scaleX).map(({ fill, isKept }) => isKept ? [0, 0, 1]
        : fill.side > cut ? [Math.ceil(fill.side * g.scaleX) + 2, Math.ceil((fill.diagonal - cut) * g.scaleX) + 4, 0]
            : [0, 0, 0]);
    const [topLeft, topRight, bottomLeft, bottomRight] = corners;
    gl.uniform1i(gl.getUniformLocation(prog, "u_keepsClear"), isPersons ? 1 : 0);
    gl.uniform3fv(gl.getUniformLocation(prog, "u_ownCorners"),
        rows === "up" ? [bottomLeft, bottomRight, topLeft, topRight].flat() : [topLeft, topRight, bottomLeft, bottomRight].flat());
}

/** The mipmaps give mirror-soft its blur. */
function createMipTexture(gl: WebGL2RenderingContext, img: ImageBitmap): WebGLTexture {
    const t = gl.createTexture();
    if (!t) throw new Error("Failed to create texture");
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, img.width, img.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.generateMipmap(gl.TEXTURE_2D);
    return t;
}

/**
 * Sets the fill's uniforms, and binds the source on texture unit 2, with mipmaps for mirror-soft.
 * Returns the texture the caller must delete, if any. With `picture`, mirror-soft reads the mipmaps
 * of the print-resolution picture instead.
 */
function bindFill(gl: WebGL2RenderingContext, prog: WebGLProgram, fill: RenderFill, pxPerMm: number, img: ImageBitmap, plain: WebGLTexture, picture = false): WebGLTexture | null {
    const loc = (n: string) => gl.getUniformLocation(prog, n);
    gl.uniform1i(loc("u_fillType"), FILL_INT[fill.type]);
    gl.uniform3f(loc("u_fillColor"), fill.rgb[0] / 255, fill.rgb[1] / 255, fill.rgb[2] / 255);
    gl.uniform1i(loc("u_fillExact"), fill.type === "solid" && fill.exact ? 1 : 0);
    gl.uniform1f(loc("u_pxPerMm"), pxPerMm);
    const mip = fill.type === "mirror-soft" && !picture ? createMipTexture(gl, img) : null;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, mip ?? plain);
    gl.uniform1i(loc("u_imageMip"), 2);
    return mip;
}

/** The picture at print resolution, aligned with the render, rows bottom-up. Must run before the render sets its GL state: it uses the same context. */
async function wholePicture(gl: WebGL2RenderingContext, img: ImageBitmap, g: ReturnType<typeof bleedGeometry>, method: Exclude<ResampleMethod, "bilinear">, mipmaps: boolean): Promise<WebGLTexture> {
    const { mx, my } = pictureMapping(g, img.height);
    const tex = await renderPicture(gl, {
        source: img, mx, my, window: { x: 0, y: 0, width: g.finalWidth, height: g.finalHeight },
        renderWidth: g.finalWidth, renderHeight: g.finalHeight, method,
    });
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (mipmaps) gl.generateMipmap(gl.TEXTURE_2D);
    return tex;
}

/** On texture unit 3; with null the shaders read the source instead. */
function bindPicture(gl: WebGL2RenderingContext, prog: WebGLProgram, picture: WebGLTexture | null): void {
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, picture);
    gl.uniform1i(gl.getUniformLocation(prog, "u_picture"), 3);
    gl.uniform1i(gl.getUniformLocation(prog, "u_usePicture"), picture ? 1 : 0);
}

/** With a `resample` other than bilinear, the source is first resampled to the render's resolution, and the bleed is generated from the result. */
export async function generateBleedCanvasWebGL(
    img: ImageBitmap,
    bleedWidth: number,
    opts: { card: CardSize; fit?: "cover" | "contain"; isPersons?: boolean; unit?: "mm" | "in"; dpi?: number; inputBleed?: number; darkenMode?: DarkenMode; darkenThreshold?: number; darkenContrast?: number; darkenEdgeWidth?: number; darkenAmount?: number; darkenBrightness?: number; darkenAutoDetect?: boolean; fill?: RenderFill; resample?: ResampleMethod }
): Promise<OffscreenCanvas> {
    const dpi = opts?.dpi ?? CONSTANTS.DEFAULT_DISPLAY_DPI;
    const method = opts?.resample ?? "bilinear";
    const geometry = bleedGeometry(img.width, img.height, bleedWidth, {
        card: opts.card, fit: opts.fit, unit: opts?.unit ?? "mm", dpi, inputBleed: opts?.inputBleed ?? 0, exact: method !== "bilinear",
    });
    const { finalWidth, finalHeight, scaleX, scaleY } = geometry;
    const box = shaderPictureBox(geometry, method !== "bilinear");
    const picW = box.w, picH = box.h, picX = box.x, picY = box.y;
    const srcOffX = geometry.picSrcOffsetX, srcOffY = geometry.picSrcOffsetY;
    const fill: RenderFill = opts?.fill ?? { type: "extend", rgb: [0, 0, 0] };

    const { canvas, gl, isNew } = bleedGenContextManager.getContext(finalWidth, finalHeight);

    webglLog(`Bleed generation: ${finalWidth}x${finalHeight}, bleed=${bleedWidth}${opts?.unit ?? 'mm'}, reused=${!isNew}`);

    const picture = method !== "bilinear" ? await wholePicture(gl, img, geometry, method, fill.type === "mirror-soft") : null;

    const progs = initWebGLPrograms(gl);
    const quadBuffer = createQuadBuffer(gl);

    gl.viewport(0, 0, finalWidth, finalHeight);

    // With `picture` the shaders do not read the source
    const imgTexture = picture ? createTexture(gl, 1, 1, null) : createTexture(gl, img.width, img.height, img);

    gl.bindTexture(gl.TEXTURE_2D, imgTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    // Required for rendering to the float textures that hold the seed coordinates
    gl.getExtension("EXT_color_buffer_float");

    // Too large for this GPU: everything is freed, so that the caller can retry smaller
    let pingPong: ReturnType<typeof allocatePingPong>;
    try {
        pingPong = allocatePingPong(gl, finalWidth, finalHeight);
    } catch (error) {
        gl.deleteTexture(imgTexture);
        if (picture) gl.deleteTexture(picture);
        gl.deleteBuffer(quadBuffer);
        gl.flush();
        throw error;
    }
    const { texA, texB, fbA, fbB } = pingPong;

    const aPositionLoc = 0; // layout(location = 0) in VS_QUAD
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.enableVertexAttribArray(aPositionLoc);
    gl.vertexAttribPointer(aPositionLoc, 2, gl.FLOAT, false, 0, 0);

    // JFA: seeds
    gl.useProgram(progs.init);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbA);
    gl.clearColor(-1, -1, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    // Masked in the shader, so that the JFA fills the rounded corners
    const targetCornerRadiusPx = renderCornerZone(opts.card, opts.fit === "contain", picW, picH, dpi);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, imgTexture);
    gl.uniform1i(gl.getUniformLocation(progs.init, "u_image"), 0);
    gl.uniform2f(gl.getUniformLocation(progs.init, "u_resolution"), finalWidth, finalHeight);
    gl.uniform2f(gl.getUniformLocation(progs.init, "u_imageSize"), picW, picH);
    gl.uniform2f(gl.getUniformLocation(progs.init, "u_offset"), picX, picY);
    gl.uniform1f(gl.getUniformLocation(progs.init, "u_cornerRadius"), targetCornerRadiusPx);
    gl.uniform2f(gl.getUniformLocation(progs.init, "u_srcImageSize"), img.width, img.height);
    gl.uniform2f(gl.getUniformLocation(progs.init, "u_srcOffset"), srcOffX, srcOffY);
    gl.uniform2f(gl.getUniformLocation(progs.init, "u_scale"), scaleX, scaleY);
    bindPicture(gl, progs.init, picture);

    gl.drawArrays(gl.TRIANGLES, 0, 6);

    const finalSeedTex = runJfaSteps(gl, progs.step, texA, texB, fbA, fbB, finalWidth, finalHeight);

    // Final render, to the canvas
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(progs.final);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, finalSeedTex);
    gl.uniform1i(gl.getUniformLocation(progs.final, "u_seeds"), 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, imgTexture);
    gl.uniform1i(gl.getUniformLocation(progs.final, "u_image"), 1);

    const darkenModeInt = darkenModeToInt(opts.darkenMode || 'none');
    const darknessFactor = darkenModeInt > 0 ? computeDarknessFactor(img) : 0.5;

    gl.uniform2f(gl.getUniformLocation(progs.final, "u_resolution"), finalWidth, finalHeight);
    gl.uniform2f(gl.getUniformLocation(progs.final, "u_imageSize"), picW, picH);
    gl.uniform2f(gl.getUniformLocation(progs.final, "u_offset"), picX, picY);
    gl.uniform1f(gl.getUniformLocation(progs.final, "u_cornerRadius"), targetCornerRadiusPx);
    setOwnCorners(gl, progs.final, { img, isPersons: !!opts.isPersons, card: opts.card, dpi }, geometry, "up");
    gl.uniform1i(gl.getUniformLocation(progs.final, "u_darkenMode"), darkenModeInt);
    gl.uniform1f(gl.getUniformLocation(progs.final, "u_darknessFactor"), darknessFactor);
    gl.uniform1f(gl.getUniformLocation(progs.final, "u_darkenThreshold"), opts.darkenThreshold ?? 30);
    gl.uniform1f(gl.getUniformLocation(progs.final, "u_darkenContrast"), opts.darkenContrast ?? 2.0);
    gl.uniform1f(gl.getUniformLocation(progs.final, "u_darkenEdgeWidth"), opts.darkenEdgeWidth ?? 0.1);
    gl.uniform1f(gl.getUniformLocation(progs.final, "u_darkenAmount"), opts.darkenAmount ?? 1.0);
    gl.uniform1f(gl.getUniformLocation(progs.final, "u_darkenBrightness"), opts.darkenBrightness ?? -50);

    gl.uniform2f(gl.getUniformLocation(progs.final, "u_srcImageSize"), img.width, img.height);
    gl.uniform2f(gl.getUniformLocation(progs.final, "u_srcOffset"), srcOffX, srcOffY);
    gl.uniform2f(gl.getUniformLocation(progs.final, "u_scale"), scaleX, scaleY);
    const mipTex = bindFill(gl, progs.final, fill, dpi / CONSTANTS.MM_PER_IN, img, imgTexture, !!picture);
    bindPicture(gl, progs.final, picture);

    gl.drawArrays(gl.TRIANGLES, 0, 6);

    if (mipTex) gl.deleteTexture(mipTex);
    if (picture) gl.deleteTexture(picture);
    gl.deleteTexture(texA);
    gl.deleteTexture(texB);
    gl.deleteTexture(imgTexture);
    gl.deleteFramebuffer(fbA);
    gl.deleteFramebuffer(fbB);
    gl.deleteBuffer(quadBuffer);
    // Firefox frees deleted resources only at the next flush: without this, a deck can hold many GB
    gl.flush();

    // Copied because the context manager reuses its canvas
    const resultCanvas = new OffscreenCanvas(canvas.width, canvas.height);
    const resultCtx = resultCanvas.getContext('2d');
    if (!resultCtx) throw new Error(`This device cannot hold a ${canvas.width}x${canvas.height} picture`);
    resultCtx.drawImage(canvas, 0, 0);
    return resultCanvas;
}

/** Export and display versions of a card with generated bleed, not darkened and in the selected darken mode. The JFA runs once for all of them. */
export async function processCardImageWebGL(
    img: ImageBitmap,
    bleedWidthMm: number,
    opts: { card: CardSize; fit?: "cover" | "contain"; isPersons?: boolean; unit?: "mm" | "in"; exportDpi?: number; displayDpi?: number; inputHasBleedMm?: number; darkenMode?: number; darkenThreshold?: number; darkenContrast?: number; darkenEdgeWidth?: number; darkenAmount?: number; darkenBrightness?: number; darkenAutoDetect?: boolean; fill?: RenderFill; resample?: ResampleMethod }
): Promise<{
    exportBlob: Blob;
    exportDpi: number;
    exportBleedWidth: number;
    displayBlob: Blob;
    displayDpi: number;
    displayBleedWidth: number;
    // Only the selected darken mode is present
    exportBlobDarkenAll?: Blob;
    displayBlobDarkenAll?: Blob;
    exportBlobContrastEdges?: Blob;
    displayBlobContrastEdges?: Blob;
    exportBlobContrastFull?: Blob;
    displayBlobContrastFull?: Blob;
    // Legacy
    exportBlobDarkened?: Blob;
    displayBlobDarkened?: Blob;
    // Not darkened, for the card editor's live preview
    baseDisplayBlob: Blob;
    detectedHasBuiltInBleed?: boolean;
    darknessFactor: number;
}> {
    // All versions of the card must come from the same implementation of the filter
    return (await onOneExecutor(() => processCardImageWebGLOnce(img, bleedWidthMm, opts))).value;
}

async function processCardImageWebGLOnce(
    img: ImageBitmap,
    bleedWidthMm: number,
    opts: { card: CardSize; fit?: "cover" | "contain"; isPersons?: boolean; unit?: "mm" | "in"; exportDpi?: number; displayDpi?: number; inputHasBleedMm?: number; darkenMode?: number; darkenThreshold?: number; darkenContrast?: number; darkenEdgeWidth?: number; darkenAmount?: number; darkenBrightness?: number; darkenAutoDetect?: boolean; fill?: RenderFill; resample?: ResampleMethod }
): Promise<{
    exportBlob: Blob;
    exportDpi: number;
    exportBleedWidth: number;
    displayBlob: Blob;
    displayDpi: number;
    displayBleedWidth: number;
    // Only the selected darken mode is present
    exportBlobDarkenAll?: Blob;
    displayBlobDarkenAll?: Blob;
    exportBlobContrastEdges?: Blob;
    displayBlobContrastEdges?: Blob;
    exportBlobContrastFull?: Blob;
    displayBlobContrastFull?: Blob;
    // Legacy
    exportBlobDarkened?: Blob;
    displayBlobDarkened?: Blob;
    // Not darkened, for the card editor's live preview
    baseDisplayBlob: Blob;
    detectedHasBuiltInBleed?: boolean;
    darknessFactor: number;
}> {

    const exportDpi = opts?.exportDpi ?? 300;
    const displayDpi = opts?.displayDpi ?? 300;
    const unit = opts?.unit ?? "mm";
    const inputHasBleedMm = opts?.inputHasBleedMm ?? 0;
    const processFill: RenderFill = opts?.fill ?? { type: "extend", rgb: [0, 0, 0] };
    const method = opts?.resample ?? "bilinear";

    // Despite its name, bleedWidthMm is in `unit`
    const totalBleedMm = unit === 'in' ? bleedWidthMm * CONSTANTS.MM_PER_IN : bleedWidthMm;

    // Must be the geometry of the export's renders, so that the preview shows what is printed
    const geometry = bleedGeometry(img.width, img.height, totalBleedMm, { card: opts.card, fit: opts.fit, unit: "mm", dpi: exportDpi, inputBleed: inputHasBleedMm, exact: method !== "bilinear" });
    const { finalWidth, finalHeight, scaleX, scaleY } = geometry;
    const box = shaderPictureBox(geometry, method !== "bilinear");
    const picW = box.w, picH = box.h, picX = box.x, picY = box.y;
    const srcOffX = geometry.picSrcOffsetX, srcOffY = geometry.picSrcOffsetY;

    const { canvas, gl, isNew } = jfaContextManager.getContext(finalWidth, finalHeight);

    webglLog(`JFA processing: ${finalWidth}x${finalHeight}, bleed=${totalBleedMm}mm (built in ${inputHasBleedMm}mm), reused=${!isNew}`);

    const picture = method !== "bilinear" ? await wholePicture(gl, img, geometry, method, processFill.type === "mirror-soft") : null;

    const progs = initWebGLPrograms(gl);
    const quadBuffer = createQuadBuffer(gl);

    gl.viewport(0, 0, finalWidth, finalHeight);

    // With `picture` the shaders do not read the source
    const imgTexture = picture ? createTexture(gl, 1, 1, null) : createTexture(gl, img.width, img.height, img);
    gl.bindTexture(gl.TEXTURE_2D, imgTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    // Required for rendering to float textures
    gl.getExtension("EXT_color_buffer_float");
    const texA = createTexture(gl, finalWidth, finalHeight, null, gl.RG32F, gl.RG, gl.FLOAT);
    const texB = createTexture(gl, finalWidth, finalHeight, null, gl.RG32F, gl.RG, gl.FLOAT);
    const fbA = createFramebuffer(gl, texA);
    const fbB = createFramebuffer(gl, texB);

    const aPositionLoc = 0;
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.enableVertexAttribArray(aPositionLoc);
    gl.vertexAttribPointer(aPositionLoc, 2, gl.FLOAT, false, 0, 0);

    // Masked in the shader, so that the JFA fills the rounded corners
    const targetCornerRadiusPx = renderCornerZone(opts.card, opts.fit === "contain", picW, picH, exportDpi);

    // JFA: seeds
    gl.useProgram(progs.init);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbA);
    gl.clearColor(-1, -1, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, imgTexture);
    gl.uniform1i(gl.getUniformLocation(progs.init, "u_image"), 0);
    gl.uniform2f(gl.getUniformLocation(progs.init, "u_resolution"), finalWidth, finalHeight);
    gl.uniform2f(gl.getUniformLocation(progs.init, "u_imageSize"), picW, picH);
    gl.uniform2f(gl.getUniformLocation(progs.init, "u_offset"), picX, picY);
    gl.uniform1f(gl.getUniformLocation(progs.init, "u_cornerRadius"), targetCornerRadiusPx);
    gl.uniform2f(gl.getUniformLocation(progs.init, "u_srcImageSize"), img.width, img.height);
    gl.uniform2f(gl.getUniformLocation(progs.init, "u_srcOffset"), srcOffX, srcOffY);
    gl.uniform2f(gl.getUniformLocation(progs.init, "u_scale"), scaleX, scaleY);
    bindPicture(gl, progs.init, picture);

    gl.drawArrays(gl.TRIANGLES, 0, 6);

    const finalSeedTex = runJfaSteps(gl, progs.step, texA, texB, fbA, fbB, finalWidth, finalHeight);

    async function renderFinalAndExtract(
        glCtx: WebGL2RenderingContext,
        darkenMode: number,
        darknessFactor: number
    ): Promise<{ exportBlob: Blob; displayBlob: Blob; darknessFactor: number }> {
        glCtx.bindFramebuffer(glCtx.FRAMEBUFFER, null);
        glCtx.useProgram(progs.final);

        glCtx.activeTexture(glCtx.TEXTURE0);
        glCtx.bindTexture(glCtx.TEXTURE_2D, finalSeedTex);
        glCtx.uniform1i(glCtx.getUniformLocation(progs.final, "u_seeds"), 0);

        glCtx.activeTexture(glCtx.TEXTURE1);
        glCtx.bindTexture(glCtx.TEXTURE_2D, imgTexture);
        glCtx.uniform1i(glCtx.getUniformLocation(progs.final, "u_image"), 1);

        glCtx.uniform2f(glCtx.getUniformLocation(progs.final, "u_resolution"), finalWidth, finalHeight);
        glCtx.uniform2f(glCtx.getUniformLocation(progs.final, "u_imageSize"), picW, picH);
        glCtx.uniform2f(glCtx.getUniformLocation(progs.final, "u_offset"), picX, picY);
        glCtx.uniform1f(glCtx.getUniformLocation(progs.final, "u_cornerRadius"), targetCornerRadiusPx);
        setOwnCorners(glCtx, progs.final, { img, isPersons: !!opts.isPersons, card: opts.card, dpi: exportDpi }, geometry, "up");
        glCtx.uniform1i(glCtx.getUniformLocation(progs.final, "u_darkenMode"), darkenMode);
        glCtx.uniform1f(glCtx.getUniformLocation(progs.final, "u_darknessFactor"), darknessFactor);
        glCtx.uniform1f(glCtx.getUniformLocation(progs.final, "u_darkenThreshold"), opts?.darkenThreshold ?? 30);
        glCtx.uniform1f(glCtx.getUniformLocation(progs.final, "u_darkenContrast"), opts?.darkenContrast ?? 2.0);
        glCtx.uniform1f(glCtx.getUniformLocation(progs.final, "u_darkenEdgeWidth"), opts?.darkenEdgeWidth ?? 0.1);
        glCtx.uniform1f(glCtx.getUniformLocation(progs.final, "u_darkenAmount"), opts?.darkenAmount ?? 1.0);
        glCtx.uniform1f(glCtx.getUniformLocation(progs.final, "u_darkenBrightness"), opts?.darkenBrightness ?? -50);

        glCtx.uniform2f(glCtx.getUniformLocation(progs.final, "u_srcImageSize"), img.width, img.height);
        glCtx.uniform2f(glCtx.getUniformLocation(progs.final, "u_srcOffset"), srcOffX, srcOffY);
        glCtx.uniform2f(glCtx.getUniformLocation(progs.final, "u_scale"), scaleX, scaleY);
        const mipTex = bindFill(glCtx, progs.final, processFill, exportDpi / CONSTANTS.MM_PER_IN, img, imgTexture, !!picture);
        bindPicture(glCtx, progs.final, picture);

        glCtx.drawArrays(glCtx.TRIANGLES, 0, 6);
        if (mipTex) { glCtx.deleteTexture(mipTex); glCtx.flush(); }

        const exportBlob = await canvas.convertToBlob({ type: "image/png" });

        const displayWidth = (finalWidth / exportDpi) * displayDpi;
        const displayHeight = (finalHeight / exportDpi) * displayDpi;
        const lowResCanvas = new OffscreenCanvas(displayWidth, displayHeight);
        const lowResCtx = lowResCanvas.getContext("2d");
        if (!lowResCtx) {
            throw new Error("Failed to get 2d context for display canvas");
        }
        lowResCtx.imageSmoothingQuality = "high";
        lowResCtx.drawImage(canvas, 0, 0, displayWidth, displayHeight);
        // WebP uses less memory than PNG
        const displayBlob = await lowResCanvas.convertToBlob({ type: "image/webp", quality: 0.95 });

        return { exportBlob, displayBlob, darknessFactor };
    }

    const darknessFactor = computeDarknessFactor(img);

    const currentDarkenMode = opts?.darkenMode ?? 0;

    // Mode 0 (none) is always generated
    const normalResult = await renderFinalAndExtract(gl, 0, darknessFactor);

    let darkenAllResult: { exportBlob: Blob; displayBlob: Blob } | undefined;
    let contrastEdgesResult: { exportBlob: Blob; displayBlob: Blob } | undefined;
    let contrastFullResult: { exportBlob: Blob; displayBlob: Blob } | undefined;

    if (currentDarkenMode === 1) {
        darkenAllResult = await renderFinalAndExtract(gl, 1, darknessFactor);
    } else if (currentDarkenMode === 2) {
        contrastEdgesResult = await renderFinalAndExtract(gl, 2, darknessFactor);
    } else if (currentDarkenMode === 3) {
        contrastFullResult = await renderFinalAndExtract(gl, 3, darknessFactor);
    }

    gl.deleteTexture(texA);
    gl.deleteTexture(texB);
    gl.deleteTexture(imgTexture);
    if (picture) gl.deleteTexture(picture);
    gl.deleteFramebuffer(fbA);
    gl.deleteFramebuffer(fbB);
    gl.deleteBuffer(quadBuffer);
    // Firefox frees deleted resources only at the next flush: without this, a deck can hold many GB
    gl.flush();

    return {
        exportBlob: normalResult.exportBlob,
        exportDpi,
        exportBleedWidth: totalBleedMm, // Built-in and generated
        displayBlob: normalResult.displayBlob,
        displayDpi,
        displayBleedWidth: totalBleedMm,
        exportBlobDarkenAll: darkenAllResult?.exportBlob,
        displayBlobDarkenAll: darkenAllResult?.displayBlob,
        exportBlobContrastEdges: contrastEdgesResult?.exportBlob,
        displayBlobContrastEdges: contrastEdgesResult?.displayBlob,
        exportBlobContrastFull: contrastFullResult?.exportBlob,
        displayBlobContrastFull: contrastFullResult?.displayBlob,
        // Legacy
        exportBlobDarkened: contrastEdgesResult?.exportBlob,
        displayBlobDarkened: contrastEdgesResult?.displayBlob,
        baseDisplayBlob: normalResult.displayBlob,
        darknessFactor,
    };
}

/** processCardImageWebGL for images that already have their bleed (MPC cards): resizes and darkens, without the JFA. */
export async function processExistingBleedWebGL(
    img: ImageBitmap,
    bleedWidthMm: number,
    opts: { card: CardSize; unit?: "mm" | "in"; exportDpi?: number; displayDpi?: number; darkenMode?: number; darkenThreshold?: number; darkenContrast?: number; darkenEdgeWidth?: number; darkenAmount?: number; darkenBrightness?: number; darkenAutoDetect?: boolean; inputBleedMm?: number; resample?: ResampleMethod }
): Promise<{
    exportBlob: Blob;
    exportDpi: number;
    exportBleedWidth: number;
    displayBlob: Blob;
    displayDpi: number;
    displayBleedWidth: number;
    // Only the selected darken mode is present
    exportBlobDarkenAll?: Blob;
    displayBlobDarkenAll?: Blob;
    exportBlobContrastEdges?: Blob;
    displayBlobContrastEdges?: Blob;
    exportBlobContrastFull?: Blob;
    displayBlobContrastFull?: Blob;
    // Legacy
    exportBlobDarkened?: Blob;
    displayBlobDarkened?: Blob;
    // Not darkened, for the card editor's live preview
    baseDisplayBlob: Blob;
    baseExportBlob: Blob;
    darknessFactor: number;
    detectedHasBuiltInBleed?: boolean;
}> {
    // All versions of the card must come from the same implementation of the filter
    return (await onOneExecutor(() => processExistingBleedWebGLOnce(img, bleedWidthMm, opts))).value;
}

async function processExistingBleedWebGLOnce(
    img: ImageBitmap,
    bleedWidthMm: number,
    opts: { card: CardSize; unit?: "mm" | "in"; exportDpi?: number; displayDpi?: number; darkenMode?: number; darkenThreshold?: number; darkenContrast?: number; darkenEdgeWidth?: number; darkenAmount?: number; darkenBrightness?: number; darkenAutoDetect?: boolean; inputBleedMm?: number; resample?: ResampleMethod }
): Promise<{
    exportBlob: Blob;
    exportDpi: number;
    exportBleedWidth: number;
    displayBlob: Blob;
    displayDpi: number;
    displayBleedWidth: number;
    // Only the selected darken mode is present
    exportBlobDarkenAll?: Blob;
    displayBlobDarkenAll?: Blob;
    exportBlobContrastEdges?: Blob;
    displayBlobContrastEdges?: Blob;
    exportBlobContrastFull?: Blob;
    displayBlobContrastFull?: Blob;
    // Legacy
    exportBlobDarkened?: Blob;
    displayBlobDarkened?: Blob;
    // Not darkened, for the card editor's live preview
    baseDisplayBlob: Blob;
    baseExportBlob: Blob;
    darknessFactor: number;
    detectedHasBuiltInBleed?: boolean;
}> {
    const exportDpi = opts?.exportDpi ?? 300;
    const displayDpi = opts?.displayDpi ?? 300;
    const unit = opts?.unit ?? "mm";

    // Despite its name, bleedWidthMm is in `unit`
    const bleedMm = unit === "in" ? bleedWidthMm * CONSTANTS.MM_PER_IN : bleedWidthMm;

    const exportBleedPx = Math.round(getBleedInPixels(bleedMm, "mm", exportDpi));
    const displayBleedPx = Math.round(getBleedInPixels(bleedMm, "mm", displayDpi));
    // With a print-resolution filter, the size is rounded once, as on the page and in the export
    const exact = (opts?.resample ?? "bilinear") !== "bilinear";
    const cardW = opts.card.widthMm, cardH = opts.card.heightMm;
    const faceSize = (d: number) => [
        Math.round(((cardW + 2 * bleedMm) / CONSTANTS.MM_PER_IN) * d),
        Math.round(((cardH + 2 * bleedMm) / CONSTANTS.MM_PER_IN) * d),
    ];
    const [exportWidth, exportHeight] = exact ? faceSize(exportDpi) : [
        Math.ceil(MM_TO_PX(cardW, exportDpi) + exportBleedPx * 2),
        Math.ceil(MM_TO_PX(cardH, exportDpi) + exportBleedPx * 2),
    ];
    const [displayWidth, displayHeight] = exact ? faceSize(displayDpi) : [
        Math.ceil(MM_TO_PX(cardW, displayDpi) + displayBleedPx * 2),
        Math.ceil(MM_TO_PX(cardH, displayDpi) + displayBleedPx * 2),
    ];

    const darknessFactor = computeDarknessFactor(img);

    const currentDarkenMode = opts?.darkenMode ?? 0;
    // Mode 0 (none) is always generated
    const modesToGenerate = currentDarkenMode === 0 ? [0] : [0, currentDarkenMode];

    async function renderSelectedModes(
        targetWidth: number,
        targetHeight: number,
        mimeType: "image/png" | "image/webp" = "image/png"
    ): Promise<Map<number, Blob>> {
        const blobs = new Map<number, Blob>();

        for (const mode of modesToGenerate) {
            const canvas = await renderBleedCanvasDirect(img, targetWidth, targetHeight, {
                ...opts,
                darkenMode: mode,
                darkenAutoDetect: opts?.darkenAutoDetect,
                mimeType
            });

            blobs.set(mode, await canvas.convertToBlob({
                type: mimeType,
                quality: mimeType === "image/webp" ? 0.95 : undefined
            }));
        }

        return blobs;
    }

    // Not in parallel: Firefox reclaims WebGL contexts aggressively, and using several at once causes crashes
    const exportBlobs = await renderSelectedModes(exportWidth, exportHeight, "image/png");
    const displayBlobs = await renderSelectedModes(displayWidth, displayHeight, "image/webp");

    const exportBlob = exportBlobs.get(0)!;
    const displayBlob = displayBlobs.get(0)!;

    return {
        exportBlob,
        exportDpi,
        exportBleedWidth: bleedMm,
        displayBlob,
        displayDpi,
        displayBleedWidth: bleedMm,
        exportBlobDarkenAll: exportBlobs.get(1),
        displayBlobDarkenAll: displayBlobs.get(1),
        exportBlobContrastEdges: exportBlobs.get(2),
        displayBlobContrastEdges: displayBlobs.get(2),
        exportBlobContrastFull: exportBlobs.get(3),
        displayBlobContrastFull: displayBlobs.get(3),
        // Legacy
        exportBlobDarkened: exportBlobs.get(2),
        displayBlobDarkened: displayBlobs.get(2),
        baseDisplayBlob: displayBlob,
        baseExportBlob: exportBlob,
        darknessFactor,
    };
}

/**
 * Draws the whole image over the whole target, darkened, without generating bleed. Returns a canvas,
 * which spares the PDF export from encoding and decoding a Blob. `resample` defaults to the GPU's
 * bilinear sampling, which is enough for an image that already has the target's size.
 */
export async function renderBleedCanvasDirect(
    img: ImageBitmap,
    targetWidth: number,
    targetHeight: number,
    opts: {
        darkenMode?: number;
        darkenThreshold?: number;
        darkenContrast?: number;
        darkenEdgeWidth?: number;
        darkenAmount?: number;
        darkenBrightness?: number;
        darkenAutoDetect?: boolean;
        mimeType?: "image/png" | "image/webp";
        resample?: ResampleMethod;
    }
): Promise<OffscreenCanvas> {
    const isExport = opts.mimeType === 'image/png';
    const contextManager = (!opts.mimeType || isExport) ? exportContextManager : displayContextManager;

    const { canvas, gl } = contextManager.getContext(targetWidth, targetHeight);

    // Must run before the render sets its GL state: renderPicture uses the same context
    const method = opts.resample ?? "bilinear";
    let picture: WebGLTexture | null = null;
    if (method !== "bilinear") {
        const ax = img.width / targetWidth, ay = img.height / targetHeight;
        picture = await renderPicture(gl, {
            source: img, mx: { a: ax, b: -0.5 }, my: { a: ay, b: -0.5 },
            window: { x: 0, y: 0, width: targetWidth, height: targetHeight }, renderWidth: targetWidth, renderHeight: targetHeight, method,
        });
        gl.bindTexture(gl.TEXTURE_2D, picture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    }

    // Cached per context: do not delete
    const program = cachedProgram(gl, VS_QUAD, FS_DIRECT);

    const quadBuffer = createQuadBuffer(gl);

    const imgTexture = createTexture(gl, img.width, img.height, img);
    gl.bindTexture(gl.TEXTURE_2D, imgTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    gl.viewport(0, 0, targetWidth, targetHeight);
    const aPositionLoc = 0;
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.enableVertexAttribArray(aPositionLoc);
    gl.vertexAttribPointer(aPositionLoc, 2, gl.FLOAT, false, 0, 0);

    const darknessFactor = computeDarknessFactor(img);

    gl.useProgram(program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, imgTexture);
    gl.uniform1i(gl.getUniformLocation(program, "u_image"), 0);
    gl.uniform2f(gl.getUniformLocation(program, "u_resolution"), targetWidth, targetHeight);
    gl.uniform1f(gl.getUniformLocation(program, "u_darknessFactor"), darknessFactor);
    gl.uniform1f(gl.getUniformLocation(program, "u_darkenThreshold"), opts.darkenThreshold ?? 30);
    gl.uniform1f(gl.getUniformLocation(program, "u_darkenContrast"), opts.darkenContrast ?? 2.0);
    gl.uniform1f(gl.getUniformLocation(program, "u_darkenEdgeWidth"), opts.darkenEdgeWidth ?? 0.1);
    gl.uniform1f(gl.getUniformLocation(program, "u_darkenAmount"), opts.darkenAmount ?? 1.0);
    gl.uniform1f(gl.getUniformLocation(program, "u_darkenBrightness"), opts.darkenBrightness ?? -50);
    gl.uniform1i(gl.getUniformLocation(program, "u_darkenMode"), opts.darkenMode ?? 0);
    bindPicture(gl, program, picture);

    gl.drawArrays(gl.TRIANGLES, 0, 6);

    gl.deleteTexture(imgTexture);
    if (picture) gl.deleteTexture(picture);
    gl.deleteBuffer(quadBuffer);
    // Firefox frees deleted resources only at the next flush: without this, a deck can hold many GB
    gl.flush();

    // Copied because the context manager reuses its canvas
    const resultCanvas = new OffscreenCanvas(targetWidth, targetHeight);
    const resultCtx = resultCanvas.getContext('2d');
    if (!resultCtx) throw new Error(`This device cannot hold a ${targetWidth}x${targetHeight} picture`);
    resultCtx.drawImage(canvas, 0, 0);
    return resultCanvas;
}
