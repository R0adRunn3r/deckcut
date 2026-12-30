export type HoloAnimationStyle = 'none' | 'wave' | 'pulse' | 'sweep' | 'twinkle';

export interface HoloAnimationResult {
    angle: number;
    strength: number;
}

/**
 * The angle and strength of the next frame. Angles from 1000 select the shader's sweep mode, from 2000 its twinkle mode.
 * @param time milliseconds
 * @param speed 1-10
 * @param baseStrength 0-100
 * @param delta seconds since the last frame
 */
export function calculateHoloAnimation(
    style: HoloAnimationStyle,
    time: number,
    speed: number,
    baseStrength: number,
    currentAngle: number,
    delta: number
): HoloAnimationResult {
    const timeSeconds = time / 1000;
    const speedMultiplier = speed * 12; // degrees per second

    switch (style) {
        case 'wave':
            return {
                angle: (currentAngle + delta * speedMultiplier) % 360,
                strength: baseStrength,
            };

        case 'pulse': {
            const pulse = (Math.sin(timeSeconds * speed * 2) + 1) / 2;
            return {
                angle: 45,
                strength: baseStrength * (0.2 + pulse * 0.8),
            };
        }

        case 'sweep': {
            const cycle = Math.sin(timeSeconds * speed * 0.5) * 0.5 + 0.5;
            const sweepPos = cycle * 180;
            return {
                angle: 1000 + sweepPos,
                strength: baseStrength,
            };
        }
        case 'twinkle':
            return {
                angle: 2000 + (timeSeconds * speed * 6),
                strength: baseStrength,
            };

        default:
            return {
                angle: currentAngle,
                strength: baseStrength,
            };
    }
}
