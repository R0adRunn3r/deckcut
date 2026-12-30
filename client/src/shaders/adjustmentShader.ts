/** Adjustment shader shared by the PixiJS filter and the export worker. Must stay free of PixiJS imports, for the worker. */
import ADJUSTMENT_FRAGMENT_RAW from './adjustment.frag?raw';
export const ADJUSTMENT_FRAGMENT = ADJUSTMENT_FRAGMENT_RAW;

/** Renames the PixiJS variables and uniforms (uXxxYyy to u_xxxYyy) for plain WebGL2. */
export function getWorkerAdjustmentShader(pixiFragment: string): string {
    let shader = pixiFragment
        .replace(/vTextureCoord/g, 'v_texCoord')
        .replace(/finalColor/g, 'fragColor')
        .replace(/uTexture/g, 'u_baseTexture');

    shader = shader.replace(/\bu([A-Z])([a-zA-Z0-9]*)/g, (_, firstChar, rest) => {
        return `u_${firstChar.toLowerCase()}${rest}`;
    });

    return '#version 300 es\n' + shader;
}
