// Imported by both the main thread and the card canvas worker: keep it free of DOM and PixiJS.

import type { CardOverrides } from '../../../shared/types';

const ADJUSTMENT_DEFAULTS = {
    brightness: 0,
    contrast: 1,
    saturation: 1,
    sharpness: 0,
    pop: 0,
    hueShift: 0,
    sepia: 0,
    tintAmount: 0,
    redBalance: 0,
    greenBalance: 0,
    blueBalance: 0,
    cyanBalance: 0,
    magentaBalance: 0,
    yellowBalance: 0,
    blackBalance: 0,
    shadowsIntensity: 0,
    midtonesIntensity: 0,
    highlightsIntensity: 0,
    noiseReduction: 0,
    gamma: 1.0,
    vignetteAmount: 0,
} as const;

/**
 * True when any adjustment differs from its default.
 * @param includeDarkenSettings also count the card's own darken settings, whatever their value
 */
export function hasActiveAdjustments(
    overrides?: CardOverrides,
    includeDarkenSettings: boolean = false
): boolean {
    if (!overrides) return false;

    for (const [key, defaultVal] of Object.entries(ADJUSTMENT_DEFAULTS)) {
        const val = overrides[key as keyof CardOverrides];
        if (val !== undefined && val !== defaultVal) {
            return true;
        }
    }

    if (overrides.cmykPreview) return true;
    if (overrides.colorReplaceEnabled) return true;
    if (overrides.holoEffect && overrides.holoEffect !== 'none') return true;

    if (includeDarkenSettings) {
        if (overrides.darkenThreshold !== undefined) return true;
        if (overrides.darkenContrast !== undefined) return true;
        if (overrides.darkenEdgeWidth !== undefined) return true;
        if (overrides.darkenAmount !== undefined) return true;
        if (overrides.darkenBrightness !== undefined) return true;
        if (overrides.darkenAutoDetect !== undefined) return true;
    }

    return false;
}
