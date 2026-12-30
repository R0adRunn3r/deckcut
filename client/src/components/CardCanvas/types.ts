import { DarkenMode } from '../../../../shared/types';

/** Visual adjustments, passed to the shaders as uniforms. */
export interface RenderParams {
    darkenMode: DarkenMode;
    /** 0-255; darken-all darkens the pixels below it. */
    darkenThreshold: number;
    /** 0.5-2 */
    darkenContrast: number;
    /** 0-1, share of the image dimension (contrast-edges). */
    darkenEdgeWidth: number;
    /** 0-1 */
    darkenAmount: number;
    /** -50 to 50 */
    darkenBrightness: number;
    /** true: the project's darken settings; false: the card's own. */
    darkenUseGlobalSettings: boolean;
    /** true: strength from the image's histogram; false: manual contrast and brightness. */
    darkenAutoDetect: boolean;

    /** -100 to 100 */
    brightness: number;
    /** 0.5-2, 1 = unchanged */
    contrast: number;
    /** 0-2, 0 = grayscale, 1 = unchanged */
    saturation: number;
    /** 0-1 */
    sharpness: number;
    /** Contrast boost in the midtones, 0-100. */
    pop: number;

    /** Degrees, -180 to 180 */
    hueShift: number;
    /** 0-1 */
    sepia: number;
    /** '#rrggbb' */
    tintColor: string;
    /** 0-1 */
    tintAmount: number;
    // Channel balances: -100 to 100
    redBalance: number;
    greenBalance: number;
    blueBalance: number;
    cyanBalance: number;
    magentaBalance: number;
    yellowBalance: number;
    blackBalance: number;

    // Tonal ranges: -100 to 100
    shadowsIntensity: number;
    midtonesIntensity: number;
    highlightsIntensity: number;

    /** Blur amount, 0-100. */
    noiseReduction: number;

    /** Simulates print by clipping out-of-gamut colours. */
    cmykPreview: boolean;

    holoEffect: 'none' | 'rainbow' | 'glitter' | 'stars';
    /** 0-100 */
    holoStrength: number;
    /** 'bright': only the bright or metallic areas. */
    holoAreaMode: 'full' | 'bright';
    /** 0-100, for the 'bright' area mode; higher = only very bright areas. */
    holoAreaThreshold: number;
    /** 'wave': rotating angle; 'pulse': changing strength; 'sweep': a moving band; 'twinkle': random. */
    holoAnimation: 'none' | 'wave' | 'pulse' | 'sweep' | 'twinkle';
    /** 1-10 */
    holoSpeed: number;
    /** Band width, 10-100 % of the card's width. */
    holoSweepWidth: number;
    /** 10-100, 'stars' only. */
    holoStarSize: number;
    /** Randomness, 0-100, 'stars' only. */
    holoStarVariety: number;
    /** Density, 0-100. */
    holoProbability: number;
    /** 'static': exported at a fixed angle; 'none': left out of the export. */
    holoExportMode: 'static' | 'none';
    /** Degrees, 0-360. Driven by the animation, not persisted. */
    holoAngle: number;
    holoBlur: number;

    colorReplaceEnabled: boolean;
    /** '#rrggbb' */
    colorReplaceSource: string;
    /** '#rrggbb' */
    colorReplaceTarget: string;
    /** 0-100, higher = more tolerance */
    colorReplaceThreshold: number;

    /** 0.1-3, 1 = unchanged */
    gamma: number;

    /** 0-1 */
    vignetteAmount: number;
    /** Radius of the clear centre, 0-1. */
    vignetteSize: number;
    /** 0-1, higher = softer */
    vignetteFeather: number;

    /** Scales the resolution-dependent effects. */
    dpi?: number;
}

export const DEFAULT_RENDER_PARAMS: RenderParams = {
    darkenMode: 'none',
    darkenThreshold: 30,
    darkenContrast: 2.0,
    darkenEdgeWidth: 0.1,
    darkenAmount: 1.0,
    darkenBrightness: -50,
    darkenUseGlobalSettings: true,
    darkenAutoDetect: true,
    brightness: 0,
    contrast: 1.0,
    saturation: 1.0,
    sharpness: 0,
    pop: 0,
    hueShift: 0,
    sepia: 0,
    tintColor: '#ffffff',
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
    cmykPreview: false,
    holoEffect: 'none',
    holoStrength: 50,
    holoAreaMode: 'full',
    holoAreaThreshold: 50,
    holoAnimation: 'none',
    holoSpeed: 5,
    holoSweepWidth: 33,
    holoStarSize: 50,
    holoStarVariety: 50,
    holoProbability: 20,
    holoExportMode: 'static',
    holoAngle: 45,
    holoBlur: 10,
    colorReplaceEnabled: false,
    colorReplaceSource: '#ff0000',
    colorReplaceTarget: '#00ff00',
    colorReplaceThreshold: 30,
    gamma: 1.0,
    vignetteAmount: 0,
    vignetteSize: 0.8,
    vignetteFeather: 0.5,
    dpi: undefined,
};

export interface CardCanvasProps {
    /** The prepared image with its bleed, without effects. */
    baseTexture: Blob;
    /** Edge distance texture from the jump flood, for the edge modes. */
    distanceField?: Blob;
    /** From the histogram, 0-1. */
    darknessFactor: number;
    /** Pixels */
    width: number;
    /** Pixels */
    height: number;
    params: RenderParams;
    /** Called after each render. */
    onRender?: () => void;
    /** Called when the textures are loaded and the first render is complete. */
    onReady?: () => void;
    className?: string;
    style?: React.CSSProperties;
}

/** The value of the shaders' u_darkenMode uniform. */
export function darkenModeToInt(mode: DarkenMode): number {
    switch (mode) {
        case DarkenMode.None: return 0;
        case DarkenMode.DarkenAll: return 1;
        case DarkenMode.ContrastEdges: return 2;
        case DarkenMode.ContrastFull: return 3;
        default: return 0;
    }
}
