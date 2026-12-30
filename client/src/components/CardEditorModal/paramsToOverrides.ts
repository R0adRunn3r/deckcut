import { DEFAULT_RENDER_PARAMS, type RenderParams } from '../CardCanvas';
import type { CardOverrides } from '../../../../shared/types';

/** Keeps only the values that differ from the defaults; holoAngle is never saved, as the animation drives it. */
export function paramsToOverrides(params: RenderParams): CardOverrides {
    const overrides: CardOverrides = {};
    if (params.brightness !== DEFAULT_RENDER_PARAMS.brightness) overrides.brightness = params.brightness;
    if (params.contrast !== DEFAULT_RENDER_PARAMS.contrast) overrides.contrast = params.contrast;
    if (params.saturation !== DEFAULT_RENDER_PARAMS.saturation) overrides.saturation = params.saturation;

    // Per-card darkening is saved in full, defaults included: a missing value would follow the project's settings
    if (!params.darkenUseGlobalSettings) {
        overrides.darkenUseGlobalSettings = false;
        overrides.darkenMode = params.darkenMode;
        overrides.darkenThreshold = params.darkenThreshold;
        overrides.darkenContrast = params.darkenContrast;
        overrides.darkenEdgeWidth = params.darkenEdgeWidth;
        overrides.darkenAmount = params.darkenAmount;
        overrides.darkenBrightness = params.darkenBrightness;
        overrides.darkenAutoDetect = params.darkenAutoDetect;
    }

    if (params.sharpness !== DEFAULT_RENDER_PARAMS.sharpness) overrides.sharpness = params.sharpness;
    if (params.pop !== DEFAULT_RENDER_PARAMS.pop) overrides.pop = params.pop;
    if (params.hueShift !== DEFAULT_RENDER_PARAMS.hueShift) overrides.hueShift = params.hueShift;
    if (params.sepia !== DEFAULT_RENDER_PARAMS.sepia) overrides.sepia = params.sepia;
    if (params.tintColor !== DEFAULT_RENDER_PARAMS.tintColor) overrides.tintColor = params.tintColor;
    if (params.tintAmount !== DEFAULT_RENDER_PARAMS.tintAmount) overrides.tintAmount = params.tintAmount;
    if (params.redBalance !== DEFAULT_RENDER_PARAMS.redBalance) overrides.redBalance = params.redBalance;
    if (params.greenBalance !== DEFAULT_RENDER_PARAMS.greenBalance) overrides.greenBalance = params.greenBalance;
    if (params.blueBalance !== DEFAULT_RENDER_PARAMS.blueBalance) overrides.blueBalance = params.blueBalance;
    if (params.cyanBalance !== DEFAULT_RENDER_PARAMS.cyanBalance) overrides.cyanBalance = params.cyanBalance;
    if (params.magentaBalance !== DEFAULT_RENDER_PARAMS.magentaBalance) overrides.magentaBalance = params.magentaBalance;
    if (params.yellowBalance !== DEFAULT_RENDER_PARAMS.yellowBalance) overrides.yellowBalance = params.yellowBalance;
    if (params.blackBalance !== DEFAULT_RENDER_PARAMS.blackBalance) overrides.blackBalance = params.blackBalance;
    if (params.shadowsIntensity !== DEFAULT_RENDER_PARAMS.shadowsIntensity) overrides.shadowsIntensity = params.shadowsIntensity;
    if (params.midtonesIntensity !== DEFAULT_RENDER_PARAMS.midtonesIntensity) overrides.midtonesIntensity = params.midtonesIntensity;
    if (params.highlightsIntensity !== DEFAULT_RENDER_PARAMS.highlightsIntensity) overrides.highlightsIntensity = params.highlightsIntensity;
    if (params.noiseReduction !== DEFAULT_RENDER_PARAMS.noiseReduction) overrides.noiseReduction = params.noiseReduction;
    if (params.cmykPreview !== DEFAULT_RENDER_PARAMS.cmykPreview) overrides.cmykPreview = params.cmykPreview;
    if (params.holoEffect !== DEFAULT_RENDER_PARAMS.holoEffect) overrides.holoEffect = params.holoEffect;
    if (params.holoStrength !== DEFAULT_RENDER_PARAMS.holoStrength) overrides.holoStrength = params.holoStrength;
    if (params.holoAreaMode !== DEFAULT_RENDER_PARAMS.holoAreaMode) overrides.holoAreaMode = params.holoAreaMode;
    if (params.holoAreaThreshold !== DEFAULT_RENDER_PARAMS.holoAreaThreshold) overrides.holoAreaThreshold = params.holoAreaThreshold;
    if (params.holoAnimation !== DEFAULT_RENDER_PARAMS.holoAnimation) overrides.holoAnimation = params.holoAnimation;
    if (params.holoSpeed !== DEFAULT_RENDER_PARAMS.holoSpeed) overrides.holoSpeed = params.holoSpeed;
    if (params.holoExportMode !== DEFAULT_RENDER_PARAMS.holoExportMode) overrides.holoExportMode = params.holoExportMode;
    if (params.holoSweepWidth !== DEFAULT_RENDER_PARAMS.holoSweepWidth) overrides.holoSweepWidth = params.holoSweepWidth;
    if (params.holoStarSize !== DEFAULT_RENDER_PARAMS.holoStarSize) overrides.holoStarSize = params.holoStarSize;
    if (params.holoStarVariety !== DEFAULT_RENDER_PARAMS.holoStarVariety) overrides.holoStarVariety = params.holoStarVariety;
    if (params.holoProbability !== DEFAULT_RENDER_PARAMS.holoProbability) overrides.holoProbability = params.holoProbability;
    if (params.holoBlur !== DEFAULT_RENDER_PARAMS.holoBlur) overrides.holoBlur = params.holoBlur;
    if (params.colorReplaceEnabled !== DEFAULT_RENDER_PARAMS.colorReplaceEnabled) overrides.colorReplaceEnabled = params.colorReplaceEnabled;
    if (params.colorReplaceSource !== DEFAULT_RENDER_PARAMS.colorReplaceSource) overrides.colorReplaceSource = params.colorReplaceSource;
    if (params.colorReplaceTarget !== DEFAULT_RENDER_PARAMS.colorReplaceTarget) overrides.colorReplaceTarget = params.colorReplaceTarget;
    if (params.colorReplaceThreshold !== DEFAULT_RENDER_PARAMS.colorReplaceThreshold) overrides.colorReplaceThreshold = params.colorReplaceThreshold;
    if (params.gamma !== DEFAULT_RENDER_PARAMS.gamma) overrides.gamma = params.gamma;
    if (params.vignetteAmount !== DEFAULT_RENDER_PARAMS.vignetteAmount) overrides.vignetteAmount = params.vignetteAmount;
    if (params.vignetteSize !== DEFAULT_RENDER_PARAMS.vignetteSize) overrides.vignetteSize = params.vignetteSize;
    if (params.vignetteFeather !== DEFAULT_RENDER_PARAMS.vignetteFeather) overrides.vignetteFeather = params.vignetteFeather;
    return overrides;
}
