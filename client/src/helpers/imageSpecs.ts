import type { CardOption } from "../../../shared/types";
import { classifyPicture, type PictureRecord, type PictureShapeResult } from "./cardDimensions";
import { BUILT_IN_BLEED_MM, cardGeometryKey, type PictureFit } from "./cardSize";
import { declaredTurn } from "./turnPicture";
import { ownerOfPicture } from "@/games/descriptions";

export interface GlobalSettings {
    bleedEdgeWidth: number;
    bleedEdgeUnit: 'mm' | 'in';
    // Bleed amounts are in mm; "with" and "no" are pictures with and without built-in bleed
    withBleedSourceAmount: number;
    withBleedTargetMode: 'global' | 'manual' | 'none';
    withBleedTargetAmount: number;
    noBleedTargetMode: 'global' | 'manual' | 'none';
    noBleedTargetAmount: number;
}

/** The card's flag (`hasBakedBleed` is its legacy name), else the reading stored with the prepared image. */
export function getHasBuiltInBleed(card: CardOption, image?: { generatedHasBuiltInBleed?: boolean }): boolean | undefined {
    return card.hasBuiltInBleed ?? (card as { hasBakedBleed?: boolean }).hasBakedBleed ?? image?.generatedHasBuiltInBleed;
}

/**
 * - 'generate': trims or extends the picture's bleed to the target amount
 * - 'none': no bleed in the output
 * - 'existing': legacy per-card override that keeps the picture's own bleed
 */
export function getEffectiveBleedMode(
    card: CardOption,
    settings: Pick<GlobalSettings, 'withBleedTargetMode' | 'noBleedTargetMode'>
): 'generate' | 'none' | 'existing' {
    if (card.bleedMode) {
        return card.bleedMode;
    }

    let targetMode: 'global' | 'manual' | 'none' = 'global';

    if (getHasBuiltInBleed(card)) {
        targetMode = settings.withBleedTargetMode;
    } else if (card.isUserUpload) {
        targetMode = settings.noBleedTargetMode;
    } else {
        targetMode = settings.noBleedTargetMode;
    }

    if (targetMode === 'none') {
        return 'none';
    }

    return 'generate';
}

/** The bleed the card's picture already has, in mm. */
export function getEffectiveExistingBleedMm(
    card: CardOption,
    settings: Pick<GlobalSettings, 'withBleedSourceAmount'>,
    image?: { generatedHasBuiltInBleed?: boolean }
): number | undefined {
    if (card.existingBleedMm !== undefined) {
        return card.existingBleedMm;
    }

    if (getHasBuiltInBleed(card, image)) {
        // A setting of 0 falls back to 1/8 inch: with 0 the workers would generate a whole new bleed
        return settings.withBleedSourceAmount || 3.175;
    }

    return 0;
}

/** Whether it is one of the card backs shipped with the app. */
export function isBuiltInBackId(imageId: string | undefined): boolean {
    return !!imageId && imageId.startsWith("cardback_builtin_");
}

/** Id prefix of card backs from the community picture source */
const SHARED_BACK_PREFIX = "cardback_mpc_";

/** Whether the card's picture was uploaded by the user, as a front or a back: its transparency may be intended. */
export function isPersonsPicture(card: Pick<CardOption, "imageId" | "isUserUpload">): boolean {
    const { imageId } = card;
    if (!imageId) return false;
    if (imageId.startsWith("cardback_")) return !isBuiltInBackId(imageId) && !imageId.startsWith(SHARED_BACK_PREFIX);
    return !!card.isUserUpload && !ownerOfPicture(imageId);
}

/**
 * Whether transparent areas stay clear on the print. Only for the user's own pictures;
 * otherwise the corners and the bleed are filled. `keepTransparency` defaults to true.
 */
export function keepsClearAreas(card: Pick<CardOption, "imageId" | "isUserUpload">, settings: { keepTransparency?: boolean }): boolean {
    return settings.keepTransparency !== false && isPersonsPicture(card);
}

/** Id suffix of pictures uploaded in "Auto": the upload mode is part of the id. */
export const AUTO_UPLOAD_SUFFIX = "-auto";

export function isAutoUploadId(imageId: string | undefined): boolean {
    return !!imageId && imageId.endsWith(AUTO_UPLOAD_SUFFIX);
}

/**
 * Whether the built-in bleed is read from the picture's shape, again at every change of card size.
 * Otherwise it is declared: the card's flag is final.
 */
export function isAutomaticBleed(card: Pick<CardOption, "autoBleed">): boolean {
    return card.autoBleed === true;
}

/**
 * The bleed fields of a new card for a picture.
 * @param flag - final for a declared card; for an automatic one it only holds until the picture is
 *   read against this project's card size
 * @param mark - `autoBleed` of the card being copied, which wins over the picture's id
 */
export function bleedFieldsFor(
    imageId: string | undefined,
    flag: boolean | undefined,
    mark?: boolean,
): Pick<CardOption, "hasBuiltInBleed" | "autoBleed"> {
    const automatic = mark ?? isAutoUploadId(imageId);
    return { hasBuiltInBleed: flag, autoBleed: automatic ? true : mark };
}

/**
 * The bleed of the card's picture if it has any: the card's amount, else the project's, else 1/8 inch.
 * Ignores the card's flag, so that an automatic reading does not depend on the previous one.
 */
export function withBleedAmountMm(card: CardOption, settings: Pick<GlobalSettings, 'withBleedSourceAmount'>): number {
    if (card.existingBleedMm !== undefined && card.existingBleedMm > 0) return card.existingBleedMm;
    return settings.withBleedSourceAmount > 0 ? settings.withBleedSourceAmount : BUILT_IN_BLEED_MM;
}

/** The project settings a picture's shape and fit depend on. */
export interface PictureGeometrySettings {
    withBleedSourceAmount: number;
    cardWidthMm: number;
    cardHeightMm: number;
    cardCornerRadiusMm: number;
    pictureFit?: PictureFit;
    /** Whether transparent areas of the user's own pictures stay clear; default: true */
    keepTransparency?: boolean;
}

/** `generatedHasBuiltInBleed`: whether the picture was read as having bleed when it was prepared. */
export type PreparedPictureRecord = PictureRecord & { generatedHasBuiltInBleed?: boolean };

/**
 * The bleed input shared by classifyPicture and the import worker, so that both read a picture the same way.
 * - `declared`: undefined when the bleed is automatic
 * - `existingBleedMm`: the built-in bleed the worker trims by
 * - `bleedMm`: the bleed a picture has if it has any
 */
export function declaredPictureBleed(
    card: CardOption,
    settings: Pick<GlobalSettings, 'withBleedSourceAmount'>,
    image?: { generatedHasBuiltInBleed?: boolean },
): { automatic: boolean; declared: boolean | undefined; existingBleedMm: number | undefined; bleedMm: number } {
    if (isAutomaticBleed(card)) {
        const bleedMm = withBleedAmountMm(card, settings);
        return { automatic: true, declared: undefined, existingBleedMm: bleedMm, bleedMm };
    }
    const existingBleedMm = getEffectiveExistingBleedMm(card, settings, image);
    return {
        automatic: false,
        declared: getHasBuiltInBleed(card, image),
        existingBleedMm,
        bleedMm: existingBleedMm && existingBleedMm > 0 ? existingBleedMm : BUILT_IN_BLEED_MM,
    };
}

/** A picture whose pixel size is not known yet has the shape its card's flag says, never "other". */
export function cardPictureShape(card: CardOption, settings: PictureGeometrySettings, image?: PreparedPictureRecord): PictureShapeResult {
    const { automatic, declared, bleedMm } = declaredPictureBleed(card, settings, image);
    const known = !!image?.sourceWidth && !!image.sourceHeight;
    return classifyPicture(image?.sourceWidth, image?.sourceHeight, { widthMm: settings.cardWidthMm, heightMm: settings.cardHeightMm },
        automatic && !known ? getHasBuiltInBleed(card, image) : declared, bleedMm);
}

/** Whether the picture has built-in bleed at the project's card size; undefined when not read yet. */
export function currentBleedReading(card: CardOption, settings: PictureGeometrySettings, image?: PreparedPictureRecord): boolean | undefined {
    if (isAutomaticBleed(card) && image?.sourceWidth && image.sourceHeight) return cardPictureShape(card, settings, image).hasBuiltInBleed;
    return getHasBuiltInBleed(card);
}

/**
 * Whether a prepared picture was made with its automatic card's current reading. The geometry key
 * does not cover this: the reading also depends on the `withBleedSourceAmount` setting.
 * True for declared cards and when there is nothing to compare yet.
 */
export function preparedReadingIsCurrent(card: CardOption, settings: PictureGeometrySettings, image?: PreparedPictureRecord): boolean {
    if (!isAutomaticBleed(card) || !image?.sourceWidth || !image.sourceHeight || image.generatedHasBuiltInBleed === undefined) return true;
    return cardPictureShape(card, settings, image).hasBuiltInBleed === image.generatedHasBuiltInBleed;
}

/**
 * The bleed kept in the per-card bleed mode "existing". 0 for a picture of another shape, and for
 * one declared with bleed, or automatic, whose shape shows that it has none.
 */
export function keptBleedMm(declared: boolean | undefined, reading: PictureShapeResult, existingBleedMm: number | undefined): number {
    if (reading.shape === "other") return 0;
    if (declared !== false && !reading.hasBuiltInBleed) return 0;
    return existingBleedMm ?? BUILT_IN_BLEED_MM;
}

/**
 * Whether a picture of another shape is shown whole inside the card. Built-in backs always
 * fill the card, because the interface has no control to change their fit.
 */
export function shownWhole(card: Pick<CardOption, "imageId">, shape: PictureShapeResult["shape"], pictureFit: PictureFit | undefined): boolean {
    return shape === "other" && pictureFit === "whole" && !isBuiltInBackId(card.imageId);
}

/**
 * Key of everything a prepared picture depends on; a change of key prepares it again.
 * The fit, the source's turn and filled transparency are in it only for the pictures they affect,
 * so that changing them leaves the others alone.
 */
export function preparedGeometryKey(card: CardOption, settings: PictureGeometrySettings, image?: PreparedPictureRecord): string {
    const size = { widthMm: settings.cardWidthMm, heightMm: settings.cardHeightMm, cornerRadiusMm: settings.cardCornerRadiusMm };
    const whole = shownWhole(card, cardPictureShape(card, settings, image).shape, settings.pictureFit);
    const turn = declaredTurn(card.imageId);
    return [cardGeometryKey(size, whole ? "whole" : "fill"), ...(turn ? [`turn${turn}`] : []), ...(isPersonsPicture(card) && !keepsClearAreas(card, settings) ? ["filled"] : [])].filter(Boolean).join("|");
}

/** The bleed the card gets in the export, in mm. */
export function getExpectedBleedWidth(
    card: CardOption,
    globalBleedWidthMm: number,
    settings: GlobalSettings
): number {
    const effectiveMode = getEffectiveBleedMode(card, settings);

    if (effectiveMode === 'none') {
        return 0;
    }

    // Must match getCardTargetBleed (layout.ts), which the page view and the export use
    if (effectiveMode === 'existing' && card.existingBleedMm !== undefined) {
        return card.existingBleedMm;
    }

    if (card.generateBleedMm !== undefined) {
        return card.generateBleedMm;
    }

    let targetMode: 'global' | 'manual' | 'none' = 'global';
    let manualAmount = 0;

    if (getHasBuiltInBleed(card)) {
        targetMode = settings.withBleedTargetMode;
        manualAmount = settings.withBleedTargetAmount;
    } else {
        targetMode = settings.noBleedTargetMode;
        manualAmount = settings.noBleedTargetAmount;
    }

    if (targetMode === 'manual') {
        return manualAmount;
    }

    return globalBleedWidthMm;
}
