import { CONSTANTS, IN_TO_PX } from "@/constants/commonConstants";
import { bleedTrimPx, coverRect } from "./cardDimensions";

export const NEAR_BLACK = 16;
export const NEAR_WHITE = 239;
export const ALPHA_EMPTY = 10;

export async function fetchWithRetry(url: string, retries = 3, baseDelay = 1000, init?: RequestInit): Promise<Response> {
    for (let i = 0; i < retries; i++) {
        const last = i === retries - 1;
        let response: Response | undefined;
        try {
            response = await fetch(url, init);
        } catch (error) {
            if (last) throw error;
        }
        if (response?.ok) {
            return response;
        }
        if (response && response.status >= 400 && response.status < 500) {
            // Timeouts and rate limits can pass
            const canPass = response.status === 408 || response.status === 429;
            if (last || !canPass) throw new Error(`Client error: ${response.status} ${response.statusText}`);
        }

        const exponentialDelay = baseDelay * (2 ** i);
        const jitter = Math.random() * (baseDelay / 4);
        const totalDelay = exponentialDelay + jitter;

        await new Promise(res => setTimeout(res, totalDelay));
    }
    throw new Error(`Fetch failed for ${url} after ${retries} attempts.`);
}

export async function loadImage(src: string, init?: RequestInit): Promise<ImageBitmap> {
    const response = await fetchWithRetry(src, 3, 1000, init);
    const blob = await response.blob();
    return await createImageBitmap(blob);
}

export function getBleedInPixels(
    bleedEdgeWidth: number,
    unit: string,
    dpi: number
): number {
    return unit === "mm"
        ? IN_TO_PX(bleedEdgeWidth / 25.4, dpi)
        : IN_TO_PX(bleedEdgeWidth, dpi);
}

export function bucketDpiFromHeight(h: number) {
    if (h >= 4440) return 1200;
    if (h >= 2960) return 800;
    if (h >= 2220) return 600;
    return 300;
}

export function calibratedBleedTrimPxForHeight(h: number) {
    const dpi = bucketDpiFromHeight(h);
    if (dpi === 300) return 72;
    if (dpi === 600) return 78;
    if (dpi === 800) return 104;
    return 156;
}

/**
 * Crops through a canvas. Do not use createImageBitmap with a crop rectangle for anything
 * that reaches WebGL: Firefox ignores the crop and uploads the whole image to the texture.
 */
export async function cropBitmap(source: ImageBitmap | Blob, sx: number, sy: number, sw: number, sh: number): Promise<ImageBitmap> {
    const img = source instanceof Blob ? await createImageBitmap(source) : source;
    try {
        const canvas = new OffscreenCanvas(sw, sh);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Could not create a canvas to crop the image");
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
        return canvas.transferToImageBitmap();
    } finally {
        if (source instanceof Blob) img.close();
    }
}

export async function trimBleedFromBitmap(img: ImageBitmap, bleedTrimPx?: number): Promise<ImageBitmap> {
    const trim = bleedTrimPx ?? calibratedBleedTrimPxForHeight(img.height);
    const w = img.width - trim * 2;
    const h = img.height - trim * 2;
    if (w <= 0 || h <= 0) return img;
    return await cropBitmap(img, trim, trim, w, h);
}

/**
 * Returns the image untrimmed when it is too small to trim.
 * @param trimAmountMm - bleed to remove from each edge
 * @param existingBleedMm - bleed the image has on each edge, which gives its pixels per mm
 * @param cardHeightMm - height of the card without bleed
 */
export async function trimBleedByMm(
    input: ImageBitmap | Blob,
    trimAmountMm: number,
    existingBleedMm: number,
    cardHeightMm: number
): Promise<ImageBitmap> {
    const tempBitmap = input instanceof Blob ? await createImageBitmap(input) : input;

    const trimPx = bleedTrimPx(tempBitmap.height, trimAmountMm, existingBleedMm, cardHeightMm);
    const w = tempBitmap.width - trimPx * 2;
    const h = tempBitmap.height - trimPx * 2;

    if (input instanceof Blob) {
        tempBitmap.close();
    }

    if (w <= 0 || h <= 0) {
        return input instanceof Blob ? await createImageBitmap(input) : input;
    }

    return await cropBitmap(input, trimPx, trimPx, w, h);
}

/**
 * The centred part of a picture that covers a box of ratio `aspect` (width / height), so that it is
 * trimmed rather than stretched. Returns `img` itself when it already has that shape; when a new
 * bitmap is returned, the caller closes the one passed in.
 */
export async function coverCropBitmap(img: ImageBitmap, aspect: number): Promise<ImageBitmap> {
    const rect = coverRect(img.width, img.height, aspect);
    if (!rect) return img;
    return cropBitmap(img, rect.x, rect.y, rect.width, rect.height);
}

export async function trimExistingBleedIfAny(src: string, bleedTrimPx?: number, init?: RequestInit): Promise<ImageBitmap> {
    const img = await loadImage(src, init);
    const newImg = await trimBleedFromBitmap(img, bleedTrimPx);
    if (newImg !== img) img.close();
    return newImg;
}

export function blackenAllNearBlackPixels(
    imgData: ImageData,
) {
    const d = imgData.data;
    const width = imgData.width;
    const height = imgData.height;

    const dpi = bucketDpiFromHeight(height);
    const dpiScale = dpi / 300;
    const EDGE_PX = Math.round(CONSTANTS.EDGE_ZONE_BASE_PX * dpiScale);

    const darknessFactor = computeDarknessFactorFromPixels(d);

    const MAX_CONTRAST = 1 + 0.22 * darknessFactor;
    const MAX_BRIGHTNESS = -8 * darknessFactor;
    const HIGHLIGHT_SOFT = 230;

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;

            const edgeDist = Math.min(x, y, width - x - 1, height - y - 1);

            if (edgeDist >= EDGE_PX) continue;

            let edgeFactor = 1 - edgeDist / EDGE_PX;
            edgeFactor *= edgeFactor; // smooth falloff

            for (let c = 0; c < 3; c++) {
                const v = d[i + c];

                if (v > 140) continue;

                const toneFactor = Math.min(1, (140 - v) / 110);
                const strength = edgeFactor * toneFactor;

                if (strength <= 0) continue;

                const contrast = 1 + (MAX_CONTRAST - 1) * strength;
                const brightness = MAX_BRIGHTNESS * strength;

                let nv = (v - 128) * contrast + 128 + brightness;

                if (nv > HIGHLIGHT_SOFT) {
                    nv = HIGHLIGHT_SOFT + (nv - HIGHLIGHT_SOFT) * 0.35;
                }

                d[i + c] = nv < 0 ? 0 : nv > 255 ? 255 : nv;
            }
        }
    }
}

export function getPatchNearCorner(
    ctx: OffscreenCanvasRenderingContext2D,
    seedX: number,
    seedY: number,
    patchSize: number
) {
    const sampleSize = patchSize * 2;
    let bestPatch = { x: seedX, y: seedY, score: -1 };

    for (let y = 0; y <= sampleSize - patchSize; y += 4) {
        for (let x = 0; x <= sampleSize - patchSize; x += 4) {
            let score = 0;
            let blackPixels = 0;
            const patch = ctx.getImageData(
                seedX + x,
                seedY + y,
                patchSize,
                patchSize
            ).data;

            for (let i = 0; i < patch.length; i += 4) {
                const r = patch[i];
                const g = patch[i + 1];
                const b = patch[i + 2];
                if (r < NEAR_BLACK && g < NEAR_BLACK && b < NEAR_BLACK) {
                    blackPixels++;
                }
                score += Math.abs(r - g) + Math.abs(g - b) + Math.abs(b - r);
            }

            if (blackPixels / (patchSize * patchSize) < 0.75) {
                if (bestPatch.score === -1 || score < bestPatch.score) {
                    bestPatch = { x: seedX + x, y: seedY + y, score };
                }
            }
        }
    }

    return { sx: bestPatch.x, sy: bestPatch.y };
}

/**
 * How strongly an image is darkened, from the 10th percentile of its luminance (0-255):
 * 0 at 90 or above (light image), 1 at 20 or below (dark image).
 * @param pixelData - RGBA
 * @param sampleStep - bytes between samples (16 = every 4th pixel)
 */
export function computeDarknessFactorFromPixels(
    pixelData: Uint8ClampedArray,
    sampleStep: number = 16
): number {
    const hist = new Uint32Array(256);

    for (let i = 0; i < pixelData.length; i += sampleStep) {
        const l = 0.2126 * pixelData[i] + 0.7152 * pixelData[i + 1] + 0.0722 * pixelData[i + 2];
        hist[Math.max(0, Math.min(255, l | 0))]++;
    }

    const total = hist.reduce((a, b) => a + b, 0);
    let acc = 0;
    let p10 = 0;

    for (let i = 0; i < 256; i++) {
        acc += hist[i];
        if (acc >= total * 0.1) {
            p10 = i;
            break;
        }
    }

    return Math.min(1, Math.max(0, (90 - p10) / 70));
}

export function computeDarknessFactorFromImageData(imageData: ImageData): number {
    return computeDarknessFactorFromPixels(imageData.data);
}

/** Modifies `imageData` in place: contrast on channels up to 140 near the edge. Must match the GLSL version. */
export function applyEdgeContrastCPU(imageData: ImageData, darknessFactor: number): void {
    const d = imageData.data;
    const width = imageData.width;
    const height = imageData.height;

    // 88 mm at 300 dpi
    const STANDARD_CARD_HEIGHT_300DPI = 1039;
    const dpiScale = height / STANDARD_CARD_HEIGHT_300DPI;
    const EDGE_PX = Math.round(CONSTANTS.EDGE_ZONE_BASE_PX * dpiScale);

    const MAX_CONTRAST = 1 + 0.22 * darknessFactor;
    const MAX_BRIGHTNESS = -8 * darknessFactor;
    const HIGHLIGHT_SOFT = 230;

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;

            const edgeDist = Math.min(x, y, width - x - 1, height - y - 1);
            if (edgeDist >= EDGE_PX) continue;

            let edgeFactor = 1 - edgeDist / EDGE_PX;
            edgeFactor *= edgeFactor; // smooth falloff

            for (let c = 0; c < 3; c++) {
                const v = d[i + c];

                if (v > 140) continue;

                const toneFactor = Math.min(1, (140 - v) / 110);
                const strength = edgeFactor * toneFactor;
                if (strength <= 0) continue;

                const contrast = 1 + (MAX_CONTRAST - 1) * strength;
                const brightness = MAX_BRIGHTNESS * strength;

                let nv = (v - 128) * contrast + 128 + brightness;

                if (nv > HIGHLIGHT_SOFT) {
                    nv = HIGHLIGHT_SOFT + (nv - HIGHLIGHT_SOFT) * 0.35;
                }

                d[i + c] = nv < 0 ? 0 : nv > 255 ? 255 : nv;
            }
        }
    }
}

/** applyEdgeContrastCPU over the whole card, whatever the distance from the edge. */
export function applyContrastFullCPU(imageData: ImageData, darknessFactor: number): void {
    const d = imageData.data;

    const MAX_CONTRAST = 1 + 0.22 * darknessFactor;
    const MAX_BRIGHTNESS = -8 * darknessFactor;
    const HIGHLIGHT_SOFT = 230;

    for (let i = 0; i < d.length; i += 4) {
        for (let c = 0; c < 3; c++) {
            const v = d[i + c];

            if (v > 140) continue;

            const toneFactor = Math.min(1, (140 - v) / 110);
            if (toneFactor <= 0) continue;

            const contrast = 1 + (MAX_CONTRAST - 1) * toneFactor;
            const brightness = MAX_BRIGHTNESS * toneFactor;

            let nv = (v - 128) * contrast + 128 + brightness;

            if (nv > HIGHLIGHT_SOFT) {
                nv = HIGHLIGHT_SOFT + (nv - HIGHLIGHT_SOFT) * 0.35;
            }

            d[i + c] = nv < 0 ? 0 : nv > 255 ? 255 : nv;
        }
    }
}

/** Modifies `imageData` in place: pixels with R, G and B all below 30 become black. */
export function applyDarkenAllCPU(imageData: ImageData): void {
    const d = imageData.data;
    const threshold = 30;

    for (let i = 0; i < d.length; i += 4) {
        if (d[i] < threshold && d[i + 1] < threshold && d[i + 2] < threshold) {
            d[i] = 0;
            d[i + 1] = 0;
            d[i + 2] = 0;
        }
    }
}

/** True when the picture's own bleed is enough and is trimmed, instead of generating bleed. */
export function shouldTrimBleed(targetBleedMm: number, existingBleedMm: number = CONSTANTS.DEFAULT_MPC_BLEED_MM): boolean {
    return targetBleedMm <= existingBleedMm;
}
