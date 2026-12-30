import type { Texture, Sprite as PixiSprite } from 'pixi.js';
import type { DarkenFilter } from './filters';
import type { AdjustmentFilter } from './filters';
import type { DarkenMode } from '@/types';

export interface SpriteData {
    sprite: PixiSprite;
    darkenFilter: DarkenFilter;
    adjustFilter: AdjustmentFilter;
    frontTexture: Texture;
    backTexture?: Texture;
    frontBlobSize: number;
    backBlobSize?: number;
    frontImageId?: string;
    backImageId?: string;
    isPlaceholder?: boolean;
    /** The part drawn of a picture prepared for another card geometry: a view of `of`, which owns the pixels. */
    fitted?: { of: Texture; key: string; texture: Texture };
}

export function destroySpriteData(data: SpriteData): void {
    try {
        data.sprite?.destroy();
        // A view: its pixels go with the textures below
        data.fitted?.texture.destroy(false);
        data.frontTexture?.destroy();
        data.backTexture?.destroy();
        data.darkenFilter?.destroy();
        data.adjustFilter?.destroy();
    } catch {
        // Ignore cleanup errors
    }
}

export { hasActiveAdjustments } from '../../helpers/adjustmentUtils';

export interface CardOverrides {
    darkenMode?: DarkenMode;
    darkenThreshold?: number;
    darkenContrast?: number;
    darkenEdgeWidth?: number;
    darkenAmount?: number;
    darkenBrightness?: number;
    darkenAutoDetect?: boolean;
    brightness?: number;
    contrast?: number;
    saturation?: number;
    sharpness?: number;
    pop?: number;
    hueShift?: number;
    sepia?: number;
    tintColor?: string;
    tintAmount?: number;
    redBalance?: number;
    greenBalance?: number;
    blueBalance?: number;
    cyanBalance?: number;
    magentaBalance?: number;
    yellowBalance?: number;
    blackBalance?: number;
    shadowsIntensity?: number;
    midtonesIntensity?: number;
    highlightsIntensity?: number;
    noiseReduction?: number;
    cmykPreview?: boolean;
    holoEffect?: 'none' | 'rainbow' | 'glitter' | 'stars';
    holoAnimation?: 'none' | 'wave' | 'pulse' | 'sweep' | 'twinkle';
    holoSpeed?: number;
    holoStrength?: number;
    holoSweepWidth?: number;
    holoStarSize?: number;
    holoStarVariety?: number;
    holoBlur?: number;
    holoProbability?: number;
    holoAreaMode?: 'full' | 'bright';
    holoAreaThreshold?: number;
    colorReplaceEnabled?: boolean;
    colorReplaceSource?: string;
    colorReplaceTarget?: string;
    colorReplaceThreshold?: number;
    gamma?: number;
    vignetteAmount?: number;
    vignetteSize?: number;
    vignetteFeather?: number;
}

export function applyDarkenFilter(
    filter: DarkenFilter,
    overrides: CardOverrides | undefined,
    globalSettings: {
        darkenMode: DarkenMode;
        darkenContrast: number;
        darkenEdgeWidth: number;
        darkenAmount: number;
        darkenBrightness: number;
        darkenAutoDetect: boolean;
    },
    darknessFactor: number,
    textureSize: [number, number]
): void {
    const effectiveMode = overrides?.darkenMode ?? globalSettings.darkenMode;
    const autoDetect = overrides?.darkenAutoDetect ?? globalSettings.darkenAutoDetect;

    // With auto-detect the contrast modes use fixed values, which the shader scales by darknessFactor
    let effectiveContrast: number;
    let effectiveBrightness: number;

    if (autoDetect && (effectiveMode === 'contrast-edges' || effectiveMode === 'contrast-full')) {
        effectiveContrast = 2.0;
        effectiveBrightness = -50;
    } else {
        effectiveContrast = overrides?.darkenContrast ?? globalSettings.darkenContrast;
        effectiveBrightness = overrides?.darkenBrightness ?? globalSettings.darkenBrightness;
    }

    filter.darkenMode = effectiveMode;
    filter.darknessFactor = darknessFactor;
    filter.darkenThreshold = overrides?.darkenThreshold ?? 30;
    filter.darkenContrast = effectiveContrast;
    filter.darkenEdgeWidth = overrides?.darkenEdgeWidth ?? globalSettings.darkenEdgeWidth;
    filter.darkenAmount = overrides?.darkenAmount ?? globalSettings.darkenAmount;
    filter.darkenBrightness = effectiveBrightness;
    filter.textureResolution = textureSize;
}

export function applyAdjustmentFilter(
    filter: AdjustmentFilter,
    overrides: CardOverrides | undefined,
    textureSize: [number, number],
    holoAnimation: { angle: number; strength: number }
): void {
    filter.textureResolution = textureSize;

    filter.brightness = overrides?.brightness ?? 0;
    filter.contrast = overrides?.contrast ?? 1;
    filter.saturation = overrides?.saturation ?? 1;
    filter.sharpness = overrides?.sharpness ?? 0;
    filter.pop = overrides?.pop ?? 0;

    filter.hueShift = overrides?.hueShift ?? 0;
    filter.sepia = overrides?.sepia ?? 0;
    filter.tintColor = overrides?.tintColor ?? '#ffffff';
    filter.tintAmount = overrides?.tintAmount ?? 0;
    filter.redBalance = overrides?.redBalance ?? 0;
    filter.greenBalance = overrides?.greenBalance ?? 0;
    filter.blueBalance = overrides?.blueBalance ?? 0;

    filter.cyanBalance = overrides?.cyanBalance ?? 0;
    filter.magentaBalance = overrides?.magentaBalance ?? 0;
    filter.yellowBalance = overrides?.yellowBalance ?? 0;
    filter.blackBalance = overrides?.blackBalance ?? 0;

    filter.shadowsIntensity = overrides?.shadowsIntensity ?? 0;
    filter.midtonesIntensity = overrides?.midtonesIntensity ?? 0;
    filter.highlightsIntensity = overrides?.highlightsIntensity ?? 0;

    filter.noiseReduction = overrides?.noiseReduction ?? 0;

    filter.cmykPreview = overrides?.cmykPreview ?? false;

    filter.holoEffect = overrides?.holoEffect ?? 'none';
    filter.holoAreaMode = overrides?.holoAreaMode ?? 'full';
    filter.holoAngle = holoAnimation.angle;
    filter.holoStrength = holoAnimation.strength;
    filter.holoSweepWidth = overrides?.holoSweepWidth ?? 33;
    filter.holoStarSize = overrides?.holoStarSize ?? 50;
    filter.holoStarVariety = overrides?.holoStarVariety ?? 50;
    filter.holoBlur = overrides?.holoBlur ?? 10;
    filter.holoProbability = overrides?.holoProbability ?? 20;
    filter.holoAreaThreshold = overrides?.holoAreaThreshold ?? 50;

    filter.colorReplaceEnabled = overrides?.colorReplaceEnabled ?? false;
    filter.colorReplaceSource = overrides?.colorReplaceSource ?? '#ff0000';
    filter.colorReplaceTarget = overrides?.colorReplaceTarget ?? '#00ff00';
    filter.colorReplaceThreshold = overrides?.colorReplaceThreshold ?? 30;

    filter.gamma = overrides?.gamma ?? 1.0;

    filter.vignetteAmount = overrides?.vignetteAmount ?? 0;
    filter.vignetteSize = overrides?.vignetteSize ?? 0.8;
    filter.vignetteFeather = overrides?.vignetteFeather ?? 0.5;
}

/** calculateHoloAnimation for one card, from the clock alone: no angle is kept between frames. */
export function calculateCardHoloAnimation(
    overrides: CardOverrides | undefined
): { angle: number; strength: number } {
    const holoEffect = overrides?.holoEffect ?? 'none';
    const holoAnimation = overrides?.holoAnimation ?? 'none';
    const holoSpeed = overrides?.holoSpeed ?? 5;
    const holoStrength = overrides?.holoStrength ?? 50;
    const defaultAngle = 45;

    if (!holoEffect || holoEffect === 'none') {
        return { angle: defaultAngle, strength: holoStrength };
    }

    if (holoAnimation === 'none') {
        return { angle: defaultAngle, strength: holoStrength };
    }

    const now = performance.now();
    const time = now / 1000;
    let animatedAngle = defaultAngle;
    let animatedStrength = holoStrength;

    // Angles from 1000 select the shader's sweep mode, from 2000 its twinkle mode
    switch (holoAnimation) {
        case 'wave':
            animatedAngle = (time * holoSpeed * 30) % 360;
            break;
        case 'pulse': {
            const pulse = (Math.sin(time * holoSpeed * 2) + 1) / 2;
            animatedStrength = holoStrength * (0.2 + pulse * 0.8);
            break;
        }
        case 'sweep': {
            const cycle = Math.sin(time * holoSpeed * 0.5) * 0.5 + 0.5;
            const sweepPos = cycle * 180;
            animatedAngle = 1000 + sweepPos;
            break;
        }
        case 'twinkle':
            // Not wrapped at 360: the shader takes sin(angle * speedVar), which would jump
            animatedAngle = 2000 + (time * holoSpeed * 6);
            break;
        default:
            animatedAngle = (time * holoSpeed * 30) % 360;
    }

    return { angle: animatedAngle, strength: animatedStrength };
}

