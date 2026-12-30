/** Shared style of the figures: 2 px round strokes, viewBox 240 x 160, the coral accent only for the action shown. */

/** Set on the <svg>: strokes use currentColor */
export const ILL = "text-gray-700 dark:text-gray-300";
export const PAPER = "fill-white dark:fill-gray-600";
export const SOFT = "fill-gray-100 dark:fill-gray-700";
export const BG = "fill-gray-50 dark:fill-gray-800";
export const MID = "stroke-gray-300 dark:stroke-gray-500";
export const MUTE = "stroke-gray-400";
export const ACC = "stroke-brand-500 dark:stroke-brand-400";
export const ACC_FILL = "fill-brand-500 dark:fill-brand-400";
export const ACC_SOFT = "fill-brand-100 dark:fill-brand-400/20";
/** A line showing through from the other side of the sheet */
export const GHOST = "stroke-gray-600/70 dark:stroke-gray-300/50";

/** An open arrow head ending at (x, y), pointing at `angle` degrees (0: right, 90: down). */
export function arrowHead(x: number, y: number, angle: number, size = 7): string {
    const a = (angle * Math.PI) / 180;
    const p1 = [x - size * Math.cos(a - 0.5), y - size * Math.sin(a - 0.5)];
    const p2 = [x - size * Math.cos(a + 0.5), y - size * Math.sin(a + 0.5)];
    return `M${p1[0].toFixed(1)} ${p1[1].toFixed(1)} L${x} ${y} L${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
}

export function cls(...parts: Array<string | undefined | false>): string {
    return parts.filter(Boolean).join(" ");
}
