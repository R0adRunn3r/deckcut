/**
 * Renders one card face for print, in the render worker. Up to PREPARED_EXPORT_MAX_DPI the card
 * renders in one GPU pass; above it, or when it exceeds WHOLE_FACE_MAX_PIXELS, in tiles (tiledFace.ts).
 */
import { DarkenMode } from "../../../../shared/types";
import { CONSTANTS, MM_TO_PX } from "@/constants/commonConstants";
import { coverCropBitmap, trimBleedByMm, getBleedInPixels } from "../imageProcessing";
import { BLANK_FILL, generateBleedCanvasWebGL, renderBleedCanvasDirect, renderFillFor } from "../webglImageProcessing";
import { classifyPicture } from "../cardDimensions";
import { cornerZonePx, expectedRenderKey, preparedRenderKey } from "../bleedFill";
import { darkenModeToInt } from "../../components/CardCanvas/types";
import { overridesToRenderParams, renderCardWithOverridesWorker } from "../cardCanvasWorker";
import { getEffectiveBleedMode, getEffectiveExistingBleedMm, isAutomaticBleed, keepsClearAreas, preparedReadingIsCurrent, shownWhole, withBleedAmountMm } from "../imageSpecs";
import { earlierPreparationStands } from "../earlierPreparation";
import { fetchPicture, loadPicture } from "../loadPicture";
import { hasEarlierEdges, solidCorners, solidEdges } from "../pictureEdges";
import { turnBitmap, turnFor } from "../turnPicture";
import { faceCardSize, faceFill, faceResample, hasFaceAdjustments, resolveFaceDarken, type FaceJob } from "./cardFace";
import { renderFaceTiled } from "./tiledFace";
import { PREPARED_EXPORT_MAX_DPI, projectPreparedDpi, rendersWhole } from "./resolution";

export type RenderStage = "load" | "bleed" | "adjust" | "encode";

/** The image could not be read: no source, or the download failed. */
export class FaceSourceError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "FaceSourceError";
    }
}

type Drawable = OffscreenCanvas | ImageBitmap;

/** Frees the pixels at once instead of waiting for garbage collection. */
export function releaseDrawable(d: Drawable | null | undefined): void {
    if (!d) return;
    if (d instanceof ImageBitmap) d.close();
    else { d.width = 0; d.height = 0; }
}

async function decode(blob: Blob): Promise<ImageBitmap> {
    try {
        return await createImageBitmap(blob);
    } catch {
        throw new FaceSourceError("The image file could not be decoded");
    }
}

/** The card's decoded picture, with its soft edges made solid; a downloaded one is turned to the card's orientation. */
export async function loadSource(job: FaceJob): Promise<ImageBitmap> {
    const { image, card, settings: s } = job;
    if (image?.originalBlob) return solidEdges(await decode(image.originalBlob));
    const address = image?.sourceUrl;
    if (!address) throw new FaceSourceError("No image source");
    let file: Blob;
    try {
        // One try: the export renders a failed face a second time, which downloads again
        file = card.isUserUpload
            ? await fetchPicture(address, { tries: 1 })
            : await loadPicture(address, { apiBase: s.apiBase ?? "", serverAvailable: !!s.serverAvailable, relayUrl: s.relayUrl ?? null }, { tries: 1 });
    } catch (error) {
        throw new FaceSourceError(error instanceof Error ? error.message : String(error));
    }
    const picture = await decode(file);
    return solidEdges(await turnBitmap(picture, turnFor(address, picture, faceCardSize(s))));
}

/**
 * The built-in bleed a source is drawn with, and whether it is shown whole, from its real pixel size.
 * - Automatic bleed: read from the picture against this card size, ignoring any stored reading.
 * - Declared bleed: as declared when the picture has that shape. Declared "with bleed" but shaped
 *   like the card: drawn without built-in bleed.
 * - Neither shape: no built-in bleed, and the project's picture fit applies.
 */
export function faceSource(job: Pick<FaceJob, "card" | "settings">, img: { width: number; height: number }): { hasBuiltInBleed: boolean; existingBleedMm: number; whole: boolean } {
    const { card, settings: s } = job;
    const automatic = isAutomaticBleed(card);
    const declaredBleedMm = getEffectiveExistingBleedMm(card, { withBleedSourceAmount: s.withBleedSourceAmount }) ?? 0;
    const withBleedMm = withBleedAmountMm(card, s);
    const shape = automatic
        ? classifyPicture(img.width, img.height, faceCardSize(s), undefined, withBleedMm)
        : classifyPicture(img.width, img.height, faceCardSize(s), !!card.hasBuiltInBleed, declaredBleedMm > 0 ? declaredBleedMm : 0);
    if (shape.shape === "other") return { hasBuiltInBleed: false, existingBleedMm: 0, whole: shownWhole(card, shape.shape, s.pictureFit) };
    if (!automatic && shape.hasBuiltInBleed === !!card.hasBuiltInBleed) return { hasBuiltInBleed: !!card.hasBuiltInBleed, existingBleedMm: declaredBleedMm, whole: false };
    return { hasBuiltInBleed: shape.hasBuiltInBleed, existingBleedMm: shape.hasBuiltInBleed ? withBleedMm : 0, whole: false };
}

/**
 * Whether a card's prepared picture can be used instead of its source: made at this resolution,
 * under the current render key and, which the key does not cover, with the current bleed reading
 * and placement (earlierPreparation.ts).
 * A card back's record stores its file's own resolution, not the prepared one, so backs are
 * compared with the resolution the page prepares at.
 */
export function preparedFaceStands(job: Pick<FaceJob, "card" | "image" | "settings">): boolean {
    const { card, image, settings: s } = job;
    const isCardback = card.imageId?.startsWith("cardback_") ?? false;
    const preparedAtDpi = isCardback ? projectPreparedDpi(s) === s.dpi : image?.exportDpi === s.dpi;
    return preparedAtDpi && preparedRenderKey(image) === expectedRenderKey(card, s, image) &&
        preparedReadingIsCurrent(card, s, image) && earlierPreparationStands(card, s, image);
}

/** Width / height of the card with `bleedMm` around it. */
function faceAspect(job: Pick<FaceJob, "settings">, bleedMm: number): number {
    return (job.settings.cardWidthMm + 2 * bleedMm) / (job.settings.cardHeightMm + 2 * bleedMm);
}

/** Fills the transparent corners of a picture laid edge to edge: no bleed is generated that would cover them. */
function withSolidCorners(img: ImageBitmap, job: FaceJob): ImageBitmap {
    const card = faceCardSize(job.settings);
    const dpi = img.width / ((card.widthMm + 2 * job.targetBleedMm) / CONSTANTS.MM_PER_IN);
    return solidCorners(img, keepsClearAreas(job.card, job.settings), cornerZonePx(card.cornerRadiusMm, img.width, img.height, dpi));
}

/** The face at its target bleed, before normaliseFace. The caller must release the result. */
async function renderFaceUnsized(job: FaceJob, onStage: (s: RenderStage) => void): Promise<Drawable> {
    const { card, image, settings: s } = job;
    const dpi = s.dpi;
    const darken = resolveFaceDarken(card, image?.source, s);
    const mode = darken.mode;
    const darkenOpts = darken.opts;

    let cached: Blob | undefined;
    if (darken.custom) cached = image?.exportBlob;
    else if (mode === DarkenMode.DarkenAll) cached = image?.exportBlobDarkenAll;
    else if (mode === DarkenMode.ContrastEdges) cached = image?.exportBlobContrastEdges;
    else if (mode === DarkenMode.ContrastFull) cached = image?.exportBlobContrastFull;
    else cached = image?.exportBlob;
    const fill = faceFill(card, s);
    const method = faceResample(s);
    // Custom darkening covers the whole prepared image, solid bleed colour included:
    // a fill that must stay undarkened is rendered from its source
    const cacheValid = !!cached && preparedFaceStands(job) && !(darken.custom && !fill.darkenBleed);

    let face: Drawable;
    let bitmap = cacheValid && cached ? await createImageBitmap(cached) : null;
    // An image made with a print-resolution filter is never scaled again
    if (bitmap && method !== "bilinear" && (bitmap.width !== job.width || bitmap.height !== job.height)) {
        bitmap.close();
        bitmap = null;
    }
    // A stored image may predate the edge clean-up: prefer the source, and fall back to the
    // prepared image when the source cannot be loaded
    let loaded: ImageBitmap | null = null;
    if (bitmap && image && await hasEarlierEdges(image)) {
        loaded = await loadSource(job).catch(() => null);
        if (loaded) {
            bitmap.close();
            bitmap = null;
        }
    }
    if (bitmap) {
        onStage("load");
        if (darken.custom) {
            onStage("bleed");
            const canvas = await renderBleedCanvasDirect(bitmap, bitmap.width, bitmap.height, {
                darkenMode: darkenModeToInt(mode), ...darkenOpts, mimeType: "image/png",
            });
            bitmap.close();
            bitmap = await createImageBitmap(canvas);
            releaseDrawable(canvas);
        }
        if (hasFaceAdjustments(card.overrides)) {
            onStage("adjust");
            // Effects are rendered ahead from the picture without darkening
            const ahead = job.effectBlob && mode === DarkenMode.None ? await createImageBitmap(job.effectBlob) : null;
            if (ahead && ahead.width === bitmap.width && ahead.height === bitmap.height) {
                bitmap.close();
                bitmap = ahead;
            } else {
                ahead?.close();
                const params = overridesToRenderParams(card.overrides!, mode);
                params.dpi = dpi;
                const rendered = await renderCardWithOverridesWorker(bitmap, params);
                bitmap.close();
                bitmap = await createImageBitmap(rendered);
            }
        }
        return bitmap;
    }

    onStage("load");
    let img = loaded ?? await loadSource(job);
    onStage("bleed");
    const bleedMode = getEffectiveBleedMode(card, s.sourceSettings);
    const cardSize = faceCardSize(s);
    const source = faceSource(job, img);
    const existingBleedMm = source.existingBleedMm;
    const targetBleedMm = job.targetBleedMm;
    const needsBleedChange = Math.abs(existingBleedMm - targetBleedMm) > 0.01;
    const isPersons = keepsClearAreas(card, s);
    try {
        if (source.whole) {
            // The gap around the picture is filled together with the bleed; without bleed it stays blank
            const bleedMm = bleedMode === "none" ? 0 : targetBleedMm;
            face = await generateBleedCanvasWebGL(img, bleedMm, {
                card: cardSize, fit: "contain", isPersons, unit: "mm", dpi, darkenMode: mode, ...darkenOpts,
                fill: bleedMm > 0 ? renderFillFor(fill, img, 0, cardSize, true) : BLANK_FILL,
                resample: method,
            });
        } else if (bleedMode === "none") {
            if (source.hasBuiltInBleed && existingBleedMm > 0) {
                const trimmed = await trimBleedByMm(img, existingBleedMm, existingBleedMm, cardSize.heightMm);
                if (trimmed !== img) { img.close(); img = trimmed; }
            }
            face = await generateBleedCanvasWebGL(img, 0, { card: cardSize, isPersons, unit: "mm", dpi, darkenMode: mode, ...darkenOpts, resample: method });
        } else if (bleedMode === "existing" || !needsBleedChange || (source.hasBuiltInBleed && existingBleedMm >= targetBleedMm)) {
            const trimAmount = existingBleedMm - targetBleedMm;
            if (trimAmount > 0.001) {
                const trimmed = await trimBleedByMm(img, trimAmount, existingBleedMm, cardSize.heightMm);
                if (trimmed !== img) { img.close(); img = trimmed; }
            }
            const covering = await coverCropBitmap(img, faceAspect(job, targetBleedMm));
            if (covering !== img) { img.close(); img = covering; }
            img = withSolidCorners(img, job);
            // A print-resolution filter renders straight at the final size
            const bleedPx = Math.round(getBleedInPixels(targetBleedMm, "mm", dpi));
            const w = method !== "bilinear" ? job.width : Math.ceil(MM_TO_PX(cardSize.widthMm, dpi) + bleedPx * 2);
            const h = method !== "bilinear" ? job.height : Math.ceil(MM_TO_PX(cardSize.heightMm, dpi) + bleedPx * 2);
            face = await renderBleedCanvasDirect(img, w, h, { darkenMode: darkenModeToInt(mode), ...darkenOpts, mimeType: "image/png", resample: method });
        } else {
            const inputBleed = source.hasBuiltInBleed && existingBleedMm > 0 ? existingBleedMm : 0;
            face = await generateBleedCanvasWebGL(img, targetBleedMm, {
                card: cardSize,
                isPersons,
                unit: "mm",
                dpi,
                inputBleed,
                darkenMode: mode,
                ...darkenOpts,
                fill: renderFillFor(fill, img, inputBleed, cardSize),
                resample: method,
            });
        }
    } finally {
        img.close();
    }

    if (hasFaceAdjustments(card.overrides)) {
        onStage("adjust");
        let working: ImageBitmap;
        if (face instanceof OffscreenCanvas) {
            working = await createImageBitmap(face);
            releaseDrawable(face);
        } else {
            working = face;
        }
        const params = overridesToRenderParams(card.overrides!, mode);
        params.dpi = dpi;
        const rendered = await renderCardWithOverridesWorker(working, params);
        working.close();
        face = await createImageBitmap(rendered);
    }
    return face;
}

/**
 * Draws a face into a CPU-readable canvas of exactly width x height. A rounding difference of up
 * to 2 px is scaled away; a larger one, or any with `scale` false, is centred and cropped or padded.
 */
export function normaliseFace(face: Drawable, width: number, height: number, scale = true): OffscreenCanvas {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error(`Could not create a ${width}x${height} canvas`);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    const fw = face.width;
    const fh = face.height;
    if (fw === width && fh === height) {
        ctx.drawImage(face, 0, 0);
    } else if (scale && Math.abs(fw - width) <= 2 && Math.abs(fh - height) <= 2) {
        ctx.drawImage(face, 0, 0, width, height);
    } else {
        const ox = Math.round((fw - width) / 2);
        const oy = Math.round((fh - height) / 2);
        ctx.drawImage(face, -ox, -oy);
    }
    return canvas;
}

/** The bleed decisions of renderFaceUnsized, rendered in tiles. Keep the two in step. */
async function renderFaceHigh(job: FaceJob, onStage: (s: RenderStage) => void, onFraction: (f: number) => void): Promise<OffscreenCanvas> {
    const { card, image, settings: s } = job;
    const darken = resolveFaceDarken(card, image?.source, s);
    onStage("load");
    let img = await loadSource(job);
    try {
        const bleedMode = getEffectiveBleedMode(card, s.sourceSettings);
        const cardSize = faceCardSize(s);
        const source = faceSource(job, img);
        const existingBleedMm = source.existingBleedMm;
        const targetBleedMm = job.targetBleedMm;
        const needsBleedChange = Math.abs(existingBleedMm - targetBleedMm) > 0.01;
        let mode: "fill" | "direct" = "fill";
        let bleedMm = targetBleedMm;
        let inputBleedMm = 0;
        const fill = faceFill(card, s);
        if (source.whole) {
            if (bleedMode === "none") bleedMm = 0;
        } else if (bleedMode === "none") {
            if (source.hasBuiltInBleed && existingBleedMm > 0) {
                const trimmed = await trimBleedByMm(img, existingBleedMm, existingBleedMm, cardSize.heightMm);
                if (trimmed !== img) { img.close(); img = trimmed; }
            }
            bleedMm = 0;
        } else if (bleedMode === "existing" || !needsBleedChange || (source.hasBuiltInBleed && existingBleedMm >= targetBleedMm)) {
            const trimAmount = existingBleedMm - targetBleedMm;
            if (trimAmount > 0.001) {
                const trimmed = await trimBleedByMm(img, trimAmount, existingBleedMm, cardSize.heightMm);
                if (trimmed !== img) { img.close(); img = trimmed; }
            }
            const covering = await coverCropBitmap(img, faceAspect(job, targetBleedMm));
            if (covering !== img) { img.close(); img = covering; }
            img = withSolidCorners(img, job);
            mode = "direct";
        } else {
            inputBleedMm = source.hasBuiltInBleed && existingBleedMm > 0 ? existingBleedMm : 0;
        }
        onStage("bleed");
        const blank = source.whole && !(bleedMm > 0);
        return await renderFaceTiled({
            img,
            card: cardSize,
            fit: source.whole ? "contain" : "cover",
            isPersons: keepsClearAreas(card, s),
            mode,
            bleedMm,
            inputBleedMm,
            fill: mode === "fill" ? (blank ? BLANK_FILL : renderFillFor(fill, img, inputBleedMm, cardSize, source.whole)) : undefined,
            dpi: s.dpi,
            width: job.width,
            height: job.height,
            darkenMode: darken.mode,
            darken: darken.opts,
            overrides: hasFaceAdjustments(card.overrides) ? card.overrides : undefined,
            resample: faceResample(s),
            onProgress: onFraction,
        });
    } finally {
        img.close();
    }
}

/** Renders a face at its exact output size. Throws when the device cannot; the caller retries at a lower resolution. */
export async function renderCardFace(
    job: FaceJob,
    onStage: (s: RenderStage) => void = () => { /* no-op */ },
    onFraction: (f: number) => void = () => { /* no-op */ },
): Promise<OffscreenCanvas> {
    if (job.settings.dpi > PREPARED_EXPORT_MAX_DPI || !rendersWhole(job.width, job.height)) return renderFaceHigh(job, onStage, onFraction);
    const face = await renderFaceUnsized(job, onStage);
    try {
        return normaliseFace(face, job.width, job.height, faceResample(job.settings) === "bilinear");
    } finally {
        releaseDrawable(face);
        onFraction(1);
    }
}
