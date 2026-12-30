/**
 * What a rendered card face depends on, shared by the export (to recognise repeated faces) and the
 * render worker (to draw them).
 */
import { DarkenMode, type CardOption, type CardOverrides } from "../../../../shared/types";
import type { Image } from "@/db";
import type { SourceTypeSettings } from "../layout";
import { getEffectiveGlobalDarkenMode } from "../imageSourceUtils";
import { getEffectiveBleedMode, getEffectiveExistingBleedMm } from "../imageSpecs";
import { hasActiveAdjustments } from "../adjustmentUtils";
import { resolveBleedFill, type BleedSolidMode, type ResolvedBleedFill } from "../bleedFill";
import type { ResampleMethod } from "../resample/kernel";
import { cardGeometryKey, type CardSize, type PictureFit } from "../cardSize";

/** Must stay serialisable: it is posted to a worker. */
export interface FaceRenderSettings {
    dpi: number;
    bleedEdge: boolean;
    bleedEdgeWidthMm: number;
    sourceSettings: SourceTypeSettings;
    withBleedSourceAmount: number;
    darkenMode: DarkenMode;
    darkenThreshold: number;
    darkenContrast: number;
    darkenEdgeWidth: number;
    darkenAmount: number;
    darkenBrightness: number;
    darkenAutoDetect: boolean;
    darkenApplyToScryfall: boolean;
    darkenApplyToMpc: boolean;
    darkenApplyToUploads: boolean;
    darkenApplyToCardbacks: boolean;
    apiBase: string;
    serverAvailable: boolean;
    /** Relay address for the sources that need one (see imageUrl.ts) */
    relayUrl?: string | null;
    /** Default: extend */
    bleedFill?: CardOption["bleedFill"];
    bleedSolidMode?: BleedSolidMode;
    bleedSolidColor?: string;
    /** Whether transparent areas of the user's own pictures stay clear. Default: true */
    keepTransparency?: boolean;
    /** Default: bilinear */
    resampleFilter?: ResampleMethod;
    /** Card size without bleed */
    cardWidthMm: number;
    cardHeightMm: number;
    cardCornerRadiusMm: number;
    /** For a picture whose shape is not the card's. Default: fill */
    pictureFit?: PictureFit;
}

export function faceCardSize(s: Pick<FaceRenderSettings, "cardWidthMm" | "cardHeightMm" | "cardCornerRadiusMm">): CardSize {
    return { widthMm: s.cardWidthMm, heightMm: s.cardHeightMm, cornerRadiusMm: s.cardCornerRadiusMm };
}

/** Card size and picture fit as part of a face's key; empty for the standard size with "fill". */
export function faceGeometryKey(s: Pick<FaceRenderSettings, "cardWidthMm" | "cardHeightMm" | "cardCornerRadiusMm" | "pictureFit">): string {
    return cardGeometryKey(faceCardSize(s), s.pictureFit);
}

export type FaceImage = Pick<Image,
    "exportBlob" | "exportBlobDarkenAll" | "exportBlobContrastEdges" | "exportBlobContrastFull" |
    "exportDpi" | "exportBleedWidth" | "originalBlob" | "sourceUrl" | "source" | "generatedBleedFill" | "generatedResample" | "generatedCardKey" |
    "generatedEdges" | "displayBlob" | "generatedHasBuiltInBleed" | "generatedBleedMode" | "sourceWidth" | "sourceHeight">;

export function pickFaceImage(img: Partial<Image> | undefined): FaceImage | undefined {
    if (!img) return undefined;
    return {
        exportBlob: img.exportBlob,
        exportBlobDarkenAll: img.exportBlobDarkenAll,
        exportBlobContrastEdges: img.exportBlobContrastEdges,
        exportBlobContrastFull: img.exportBlobContrastFull,
        exportDpi: img.exportDpi,
        exportBleedWidth: img.exportBleedWidth,
        originalBlob: img.originalBlob,
        sourceUrl: img.sourceUrl,
        source: img.source,
        generatedBleedFill: img.generatedBleedFill,
        generatedResample: img.generatedResample,
        generatedCardKey: img.generatedCardKey,
        generatedEdges: img.generatedEdges,
        // Read by hasEarlierEdges (pictureEdges.ts)
        displayBlob: img.displayBlob,
        generatedHasBuiltInBleed: img.generatedHasBuiltInBleed,
        generatedBleedMode: img.generatedBleedMode,
        sourceWidth: img.sourceWidth,
        sourceHeight: img.sourceHeight,
    };
}

export function faceResample(s: Pick<FaceRenderSettings, "resampleFilter">): ResampleMethod {
    return s.resampleFilter ?? "bilinear";
}

export function faceFill(card: CardOption, s: Pick<FaceRenderSettings, "bleedFill" | "bleedSolidMode" | "bleedSolidColor">): ResolvedBleedFill {
    return resolveBleedFill(card, {
        bleedFill: s.bleedFill ?? "extend",
        bleedSolidMode: s.bleedSolidMode ?? "border",
        bleedSolidColor: s.bleedSolidColor ?? "#000000",
    });
}

export type ImageEncoding = { kind: "jpeg"; quality: number } | { kind: "lossless" };

export interface FaceJob {
    card: CardOption;
    image?: FaceImage;
    /** The adjusted card at this resolution, rendered ahead without darkening */
    effectBlob?: Blob;
    /** Bleed the rendered image carries */
    targetBleedMm: number;
    /** Exact output size in pixels */
    width: number;
    height: number;
    settings: FaceRenderSettings;
    encoding: ImageEncoding;
}

export interface DarkenOptions {
    darkenThreshold: number;
    darkenContrast: number;
    darkenEdgeWidth: number;
    darkenAmount: number;
    darkenBrightness: number;
    darkenAutoDetect: boolean;
}

export interface FaceDarken {
    mode: DarkenMode;
    opts: DarkenOptions;
    /** Differs from the defaults the cached darkened images were made with */
    custom: boolean;
}

/** The card's own darkening, or the global one by image source. */
export function resolveFaceDarken(card: CardOption, imageSource: Image["source"] | undefined, s: FaceRenderSettings): FaceDarken {
    const useGlobal = card.overrides?.darkenUseGlobalSettings ?? true;
    const globalMode = getEffectiveGlobalDarkenMode(
        s.darkenMode ?? DarkenMode.None,
        imageSource ?? null,
        s.darkenApplyToScryfall ?? true,
        s.darkenApplyToMpc ?? false,
        s.darkenApplyToUploads ?? false,
        s.darkenApplyToCardbacks ?? false,
    );
    const mode = (useGlobal ? globalMode : card.overrides?.darkenMode) ?? globalMode;
    const own = card.overrides && !useGlobal;
    const pick = (cardVal: number | undefined, globalVal: number) => (own ? (cardVal ?? globalVal) : globalVal);
    const autoDetect = own ? (card.overrides?.darkenAutoDetect ?? s.darkenAutoDetect ?? true) : (s.darkenAutoDetect ?? true);
    const autoContrast = autoDetect && (mode === DarkenMode.ContrastEdges || mode === DarkenMode.ContrastFull);
    const opts: DarkenOptions = {
        darkenThreshold: pick(card.overrides?.darkenThreshold, s.darkenThreshold ?? 30),
        darkenContrast: autoContrast ? 2.0 : pick(card.overrides?.darkenContrast, s.darkenContrast ?? 2.0),
        darkenEdgeWidth: pick(card.overrides?.darkenEdgeWidth, s.darkenEdgeWidth ?? 0.1),
        darkenAmount: pick(card.overrides?.darkenAmount, s.darkenAmount ?? 1.0),
        darkenBrightness: autoContrast ? -50 : pick(card.overrides?.darkenBrightness, s.darkenBrightness ?? -50),
        darkenAutoDetect: autoDetect,
    };
    const custom = mode !== DarkenMode.None && (
        opts.darkenThreshold !== 30 || opts.darkenContrast !== 2.0 || opts.darkenEdgeWidth !== 0.1 ||
        opts.darkenAmount !== 1.0 || opts.darkenBrightness !== -50
    );
    return { mode, opts, custom };
}

/** Whether the card has adjustments that need a WebGL pass. */
export function hasFaceAdjustments(overrides?: CardOverrides): boolean {
    return hasActiveAdjustments(overrides, false);
}

function stableJson(value: object | undefined): string {
    if (!value) return "";
    const entries = Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return JSON.stringify(entries);
}

/** Slots with the same key get the same pixels, so the PDF embeds their image once. */
export function faceKey(job: Omit<FaceJob, "settings"> & { settings: FaceRenderSettings }): string {
    const { card, image, settings: s } = job;
    const darken = resolveFaceDarken(card, image?.source, s);
    const parts = [
        card.imageId ?? "",
        card.isUserUpload ? "u" : "",
        card.hasBuiltInBleed ? "b" : "",
        getEffectiveBleedMode(card, s.sourceSettings),
        String(getEffectiveExistingBleedMm(card, { withBleedSourceAmount: s.withBleedSourceAmount }) ?? 0),
        job.targetBleedMm.toFixed(4),
        `${job.width}x${job.height}`,
        darken.mode,
        darken.custom ? stableJson(darken.opts) : "",
        hasFaceAdjustments(card.overrides) ? stableJson(card.overrides) : "",
        job.effectBlob ? "fx" : "",
        job.encoding.kind === "jpeg" ? `j${job.encoding.quality}` : "l",
        faceFill(card, s).key,
        faceResample(s),
    ];
    const geometry = faceGeometryKey(s);
    if (geometry) parts.push(geometry);
    return parts.join("|");
}
