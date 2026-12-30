import type { SourceTypeSettings } from './layout';
import { useSettingsStore } from '../store/settings';
import { CONSTANTS } from '@/constants/commonConstants';
import type { BleedFill, DarkenMode } from '@/types';
import type { BleedSolidMode } from './bleedFill';
import type { ResampleMethod } from './resample/kernel';
import type { PictureFit } from './cardSize';

interface WorkerBleedSettings {
    bleedEdge: boolean;
    bleedEdgeWidthMm: number;

    sourceSettings: SourceTypeSettings;

    // Built-in bleed of the pictures that have one, in mm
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
    dpi: number;

    // Default: extend
    bleedFill?: BleedFill;
    bleedSolidMode?: BleedSolidMode;
    bleedSolidColor?: string;
    // Whether transparent areas of the user's own pictures stay clear; default: true
    keepTransparency?: boolean;

    // Default: bilinear
    resampleFilter?: ResampleMethod;

    cardWidthMm: number;
    cardHeightMm: number;
    cardCornerRadiusMm: number;
    // For pictures whose shape is not the card's; default: fill
    pictureFit?: PictureFit;
}

export interface WorkerPdfSettings extends WorkerBleedSettings {
    pageWidth: number;
    pageHeight: number;
    pageSizeUnit: 'mm' | 'in';
    columns: number;
    rows: number;

    cardSpacingMm: number;
    cardPositionX: number;
    cardPositionY: number;

    useCustomBackOffset: boolean;
    cardBackPositionX: number;
    cardBackPositionY: number;
    perCardBackOffsets: Record<number, { x: number; y: number; rotation: number }>;

    guideColor: string;
    guideWidthCssPx: number;
    cutLineStyle: 'none' | 'edges' | 'full';
    perCardGuideStyle: 'corners' | 'rounded-corners' | 'dashed-corners' | 'dashed-rounded-corners' | 'solid-rounded-rect' | 'dashed-rounded-rect' | 'solid-squared-rect' | 'dashed-squared-rect' | 'none';
    guidePlacement: 'inside' | 'outside' | 'center';
    cutGuideLengthMm: number;

    // Silhouette registration marks
    registrationMarks: 'none' | '3' | '4';
    registrationMarksPortrait: boolean;

    // Right-aligns incomplete rows, for the export of backs
    rightAlignRows?: boolean;

    // The printer profile and its correction are resolved by the export runner
    twoSidedPrinting?: boolean;
    twoSidedBacks?: 'own' | 'same' | 'blank';
    twoSidedBackGuides?: 'hide' | 'show' | 'only';
}

function serializeBleedSettingsForWorker(): WorkerBleedSettings {
    const state = useSettingsStore.getState();

    const bleedEdgeWidthMm = state.bleedEdgeUnit === 'in'
        ? state.bleedEdgeWidth * CONSTANTS.MM_PER_IN
        : state.bleedEdgeWidth;

    const sourceSettings: SourceTypeSettings = {
        withBleedTargetMode: state.withBleedTargetMode,
        withBleedTargetAmount: state.withBleedTargetAmount,
        noBleedTargetMode: state.noBleedTargetMode,
        noBleedTargetAmount: state.noBleedTargetAmount,
    };

    return {
        bleedEdge: state.bleedEdge,
        bleedEdgeWidthMm,
        sourceSettings,
        withBleedSourceAmount: state.withBleedSourceAmount,
        darkenMode: state.darkenMode,
        darkenThreshold: 30,
        darkenContrast: state.darkenContrast,
        darkenEdgeWidth: state.darkenEdgeWidth,
        darkenAmount: state.darkenAmount,
        darkenBrightness: state.darkenBrightness,
        darkenAutoDetect: state.darkenAutoDetect,
        darkenApplyToScryfall: state.darkenApplyToScryfall,
        darkenApplyToMpc: state.darkenApplyToMpc,
        darkenApplyToUploads: state.darkenApplyToUploads,
        darkenApplyToCardbacks: state.darkenApplyToCardbacks,
        dpi: state.dpi,
        bleedFill: state.bleedFill,
        bleedSolidMode: state.bleedSolidMode,
        bleedSolidColor: state.bleedSolidColor,
        keepTransparency: state.keepTransparency,
        resampleFilter: state.resampleFilter,
        cardWidthMm: state.cardWidthMm,
        cardHeightMm: state.cardHeightMm,
        cardCornerRadiusMm: state.cardCornerRadiusMm,
        pictureFit: state.pictureFit,
    };
}

export function serializePdfSettingsForWorker(): WorkerPdfSettings {
    const state = useSettingsStore.getState();
    const bleedSettings = serializeBleedSettingsForWorker();

    return {
        ...bleedSettings,
        pageWidth: state.pageWidth,
        pageHeight: state.pageHeight,
        pageSizeUnit: state.pageSizeUnit,
        columns: state.columns,
        rows: state.rows,
        cardSpacingMm: state.cardSpacingMm,
        cardPositionX: state.cardPositionX,
        cardPositionY: state.cardPositionY,
        useCustomBackOffset: state.useCustomBackOffset,
        cardBackPositionX: state.cardBackPositionX,
        cardBackPositionY: state.cardBackPositionY,
        perCardBackOffsets: state.perCardBackOffsets,
        guideColor: state.guideColor,
        guideWidthCssPx: state.guideWidth,
        cutLineStyle: state.cutLineStyle,
        perCardGuideStyle: state.perCardGuideStyle,
        guidePlacement: state.guidePlacement,
        cutGuideLengthMm: state.cutGuideLengthMm,
        registrationMarks: state.registrationMarks,
        registrationMarksPortrait: state.registrationMarksPortrait,
        twoSidedPrinting: state.twoSidedPrinting,
        twoSidedBacks: state.twoSidedBacks,
        twoSidedBackGuides: state.twoSidedBackGuides,
    };
}
