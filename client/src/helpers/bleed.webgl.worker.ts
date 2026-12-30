import {
    coverCropBitmap,
    shouldTrimBleed,
    trimBleedByMm,
} from "./imageProcessing";
import { classifyPicture } from "./cardDimensions";
import { cornerZonePx } from "./bleedFill";
import type { CardSize } from "./cardSize";
import { displayDpiFor } from "./pdf/resolution";
import { keptBleedMm } from "./imageSpecs";
import { CONSTANTS } from "../constants/commonConstants";
import { BLANK_FILL, processCardImageWebGL, processExistingBleedWebGL, renderFillFor } from "./webglImageProcessing";
import { db } from "../db";
import { debugLog } from "./debug";
import { resolveImageUrl, imageIdentity } from "./imageUrl";
import { loadPicture } from "./loadPicture";
import { solidCorners, solidEdges } from "./pictureEdges";
import { turnBitmap, turnFor } from "./turnPicture";

export { };
declare const self: DedicatedWorkerGlobalScope;

const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const inflightRequests = new Map<string, { promise: Promise<Blob>; waiters: number }>();

/** Cache key that does not depend on the host, port or proxy wrapper of the URL. */
function getCacheKey(url: string, dpi: number, bleedMm: number): string {
    const identity = imageIdentity(url);
    // The trailing spaces are part of the stored keys: removing them would miss every existing entry
    const base = identity.startsWith("scry:") || identity.startsWith("mpc:") ? `${identity} ` : identity;
    return `${base}:${dpi}:${bleedMm.toFixed(2)} `;
}


self.onmessage = async (e: MessageEvent) => {
    const {
        uuid,
        url,
        bleedEdgeWidth,
        unit,
        apiBase,
        serverAvailable,
        relayUrl,
        hasBuiltInBleed,
        bleedMode,
        existingBleedMm,
        dpi,
        displayDpi: msgDisplayDpi,
        darkenMode, // 0=none, 1=darken-all, 2=contrast-edges, 3=contrast-full
        fill, // default: extend
        resample, // default: bilinear
        cardWidthMm,
        cardHeightMm,
        cardCornerRadiusMm,
        pictureFit, // for a picture of another shape; default: fill
        isPersons, // the user's own picture: its clear areas are kept
        askAgain, // the user retries a picture that failed to load
    } = e.data;
    const card: CardSize = { widthMm: cardWidthMm, heightMm: cardHeightMm, cornerRadiusMm: cardCornerRadiusMm };

    const effectiveDisplayDpi = displayDpiFor(dpi, msgDisplayDpi ?? 300);

    if (typeof OffscreenCanvas === "undefined") {
        self.postMessage({ uuid, error: "OffscreenCanvas is not supported in this environment." });
        return;
    }

    try {
        const context = { apiBase: apiBase ?? "", serverAvailable: !!serverAvailable, relayUrl: relayUrl ?? null };
        const proxiedUrl = resolveImageUrl(url, context);
        if (!proxiedUrl) {
            self.postMessage({ uuid, error: "This image needs the Deckcut server." });
            return;
        }
        const cacheKey = getCacheKey(url, dpi, bleedEdgeWidth);

        let blob: Blob | undefined;
        let cacheHit = false;

        // A retry skips the cache: the stored file may be the broken one
        if (!askAgain && (url.startsWith("http") || url.includes("/api/cards/images/"))) {
            try {
                const cached = await db.imageCache.get(cacheKey);
                if (cached && (Date.now() - cached.cachedAt) < CACHE_TTL_MS) {
                    blob = cached.blob;
                    cacheHit = true;
                    // Eviction is least recently used, by this timestamp
                    db.imageCache.update(cacheKey, { cachedAt: Date.now() }).catch(() => { });
                }
            } catch {
                // IndexedDB error - proceed without cache
            }
        }

        if (!cacheHit) {
            const existingRequest = inflightRequests.get(proxiedUrl);
            if (existingRequest) {
                existingRequest.waiters++;
                try {
                    blob = await existingRequest.promise;
                } finally {
                    existingRequest.waiters--;
                    if (existingRequest.waiters === 0) {
                        inflightRequests.delete(proxiedUrl);
                    }
                }
            } else {
                const loadPromise = loadPicture(url, context, { askAgain });
                const entry = { promise: loadPromise, waiters: 1 };
                inflightRequests.set(proxiedUrl, entry);
                try {
                    blob = await loadPromise;

                    if (url.startsWith("http") || url.includes("/api/cards/images/")) {
                        try {
                            await db.imageCache.put({
                                url: cacheKey,
                                blob,
                                cachedAt: Date.now(),
                                size: blob.size,
                            });
                        } catch {
                            // IndexedDB error - proceed without caching
                        }
                    }
                } catch (fetchError) {
                    inflightRequests.delete(proxiedUrl);
                    throw fetchError;
                } finally {
                    entry.waiters--;
                    if (entry.waiters === 0) {
                        inflightRequests.delete(proxiedUrl);
                    }
                }
            }
        }

        const decoded = await createImageBitmap(blob!);
        const turn = turnFor(url, decoded, card);
        let imageBitmap = solidEdges(await turnBitmap(decoded, turn));
        // Trims from the file when possible; a turned or edge-corrected bitmap exists only in memory
        const asInFile = imageBitmap === decoded;
        const trimPicture = async (trimMm: number, ownBleedMm: number) => {
            const whole = imageBitmap;
            if (asInFile) whole.close();
            imageBitmap = await trimBleedByMm(asInFile ? blob! : whole, trimMm, ownBleedMm, card.heightMm);
            if (!asInFile && imageBitmap !== whole) whole.close();
        };
        const sourceWidth = imageBitmap.width;
        const sourceHeight = imageBitmap.height;

        // A picture of another shape has no built-in bleed, whatever the card declares
        const declaredBleedMm = (existingBleedMm && existingBleedMm > 0) ? existingBleedMm : CONSTANTS.DEFAULT_MPC_BLEED_MM;
        const shape = classifyPicture(sourceWidth, sourceHeight, card, hasBuiltInBleed, declaredBleedMm);
        const effectiveHasBleed = shape.hasBuiltInBleed;
        const whole = shape.shape === "other" && pictureFit === "whole";
        debugLog(`[Worker] Shape: ${sourceWidth}x${sourceHeight} declared=${hasBuiltInBleed} -> ${shape.shape} (off by ${(shape.deviation * 100).toFixed(2)}%) hasBleed=${effectiveHasBleed}`);
        let result;

        // Lays the image edge to edge on the card plus `bleedMm`: cropped to that shape, never stretched.
        // Transparent corners are filled here because no generated bleed covers them.
        const direct = async (bleedMm: number) => {
            const covering = await coverCropBitmap(imageBitmap, (card.widthMm + 2 * bleedMm) / (card.heightMm + 2 * bleedMm));
            if (covering !== imageBitmap) {
                imageBitmap.close();
                imageBitmap = covering;
            }
            const faceDpi = imageBitmap.width / ((card.widthMm + 2 * bleedMm) / CONSTANTS.MM_PER_IN);
            imageBitmap = solidCorners(imageBitmap, !!isPersons, cornerZonePx(card.cornerRadiusMm, imageBitmap.width, imageBitmap.height, faceDpi));
            return processExistingBleedWebGL(imageBitmap, bleedMm, {
                card,
                unit: 'mm',
                exportDpi: dpi,
                displayDpi: effectiveDisplayDpi,
                darkenMode,
                resample,
            });
        };

        console.log(`[Worker] Processing Image - url: ${url}, bleedMode: ${bleedMode}, effectiveHasBleed: ${effectiveHasBleed}, targetBleedEdgeWidth: ${bleedEdgeWidth}`);

        if (whole) {
            // The gap around the picture is filled together with the bleed; without bleed it stays blank
            const targetBleedMm = bleedMode === 'none' ? 0 : (unit === 'in' ? bleedEdgeWidth * CONSTANTS.MM_PER_IN : bleedEdgeWidth);
            result = await processCardImageWebGL(imageBitmap, targetBleedMm, {
                card,
                isPersons,
                fit: 'contain',
                unit: 'mm',
                exportDpi: dpi,
                displayDpi: effectiveDisplayDpi,
                darkenMode,
                fill: targetBleedMm > 0 ? renderFillFor(fill, imageBitmap, 0, card, true) : BLANK_FILL,
                resample,
            });
            if (hasBuiltInBleed === undefined) {
                result.detectedHasBuiltInBleed = false;
            }

        } else if (bleedMode === 'existing') {
            // The image keeps its own bleed, trimmed when the card is laid out with less (same as the export)
            const existingBleed = keptBleedMm(hasBuiltInBleed, shape, existingBleedMm);
            const targetBleedMm = unit === 'in' ? bleedEdgeWidth * CONSTANTS.MM_PER_IN : bleedEdgeWidth;
            console.log(`[Worker] Route: 'existing', existingBleed: ${existingBleed}, target: ${targetBleedMm}`);
            const trimAmount = existingBleed - targetBleedMm;
            if (trimAmount > CONSTANTS.BLEED_TRIM_EPSILON_MM) {
                await trimPicture(trimAmount, existingBleed);
            }
            result = await direct(targetBleedMm);

        } else if (bleedMode === 'none') {
            const ownBleed = effectiveHasBleed && existingBleedMm && existingBleedMm > 0 ? existingBleedMm : 0;
            console.log(`[Worker] Route: 'none', cutting away ${ownBleed}mm of own bleed`);
            if (ownBleed > 0) {
                await trimPicture(ownBleed, ownBleed);
            }
            result = await direct(0);

        } else {
            // 'generate': built-in bleed is used when it is wide enough, extended when it is not
            if (effectiveHasBleed) {
                const assumedExistingBleedMm = declaredBleedMm;

                const targetBleedMm = unit === 'in' ? bleedEdgeWidth * CONSTANTS.MM_PER_IN : bleedEdgeWidth;
                console.log(`[Worker] Route: 'generate' with existing bleed. Target=${targetBleedMm.toFixed(3)}mm Existing=${assumedExistingBleedMm.toFixed(3)}mm ShouldTrim=${shouldTrimBleed(targetBleedMm, assumedExistingBleedMm)}`);
                debugLog(`[Worker] Routing: Target=${targetBleedMm.toFixed(3)}mm Existing=${assumedExistingBleedMm.toFixed(3)}mm ShouldTrim=${shouldTrimBleed(targetBleedMm, assumedExistingBleedMm)}`);

                if (shouldTrimBleed(targetBleedMm, assumedExistingBleedMm)) {
                    const trimAmount = assumedExistingBleedMm - targetBleedMm;

                    if (trimAmount > CONSTANTS.BLEED_TRIM_EPSILON_MM) {
                        await trimPicture(trimAmount, assumedExistingBleedMm);
                    }

                    result = await direct(targetBleedMm);

                    if (hasBuiltInBleed === undefined) {
                        result.detectedHasBuiltInBleed = true;
                    }

                } else {
                    result = await processCardImageWebGL(imageBitmap, bleedEdgeWidth, {
                        card,
                        isPersons,
                        unit,
                        exportDpi: dpi,
                        displayDpi: effectiveDisplayDpi,
                        inputHasBleedMm: assumedExistingBleedMm,
                        darkenMode,
                        fill: renderFillFor(fill, imageBitmap, assumedExistingBleedMm, card),
                        resample,
                    });

                    if (hasBuiltInBleed === undefined) {
                        result.detectedHasBuiltInBleed = true;
                    }
                }
            } else {
                result = await processCardImageWebGL(imageBitmap, bleedEdgeWidth, {
                    card,
                    isPersons,
                    unit,
                    exportDpi: dpi,
                    displayDpi: effectiveDisplayDpi,
                    inputHasBleedMm: undefined,
                    darkenMode,
                    fill: renderFillFor(fill, imageBitmap, 0, card),
                    resample,
                });

                if (hasBuiltInBleed === undefined) {
                    result.detectedHasBuiltInBleed = false;
                }
            }
        }

        imageBitmap.close();
        self.postMessage({ uuid, imageCacheHit: cacheHit, sourceWidth, sourceHeight, ...result });
    } catch (error: unknown) {
        if (error instanceof Error) {
            self.postMessage({ uuid, error: error.message });
        } else {
            self.postMessage({
                uuid,
                error: "An unknown error occurred in the bleed worker.",
            });
        }
    }
};
