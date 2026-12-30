import { useId } from "react";
import type { BleedFill } from "@/helpers/bleedFill";

/*
 * The top edge of a card: the picture below the dashed cut line, the bleed above it, filled as `type` does.
 * It shows printed paper, so the colours are the same in both themes.
 */
const W = 64;
const H = 46;
const CUT = 24;
const TOP = 6;

const SKY = "#a9c4d7";
const SUN = "#f2c14e";
const HILL = "#5d8166";
const PAPER = "#ffffff";
/** For a solid fill whose colour is not known */
const NEUTRAL = "#8c939d";
const HAIRLINE = 0.6;

const SUN_C = { x: 20, y: 27, r: 9 };
const SUN_HALF = Math.sqrt(SUN_C.r ** 2 - (SUN_C.y - CUT) ** 2);
/** The slope meets the cut at x = 46, which the "extend" drawing repeats */
const HILL_PTS = `28,${H} 46,${CUT} ${W},${CUT} ${W},${H}`;

export function FillPicture({ type, solidColor, className = "" }: { type: BleedFill; solidColor?: string | null; className?: string }) {
    const id = useId().replace(/:/g, "");
    const band = { x: 0, y: TOP, w: W, h: CUT - TOP };
    const reflected = (
        <g clipPath={`url(#${id}-band)`}>
            <use href={`#${id}-pic`} transform={`translate(0 ${2 * CUT}) scale(1 -1)`} />
        </g>
    );
    return (
        <svg viewBox={`0 0 ${W} ${H}`} className={className} aria-hidden="true" focusable="false">
            <defs>
                <clipPath id={`${id}-pic-area`}><rect x={0} y={CUT} width={W} height={H - CUT} /></clipPath>
                <clipPath id={`${id}-band`}><rect x={band.x} y={band.y} width={band.w} height={band.h} /></clipPath>
                <filter id={`${id}-blur`} x="-5%" y="-30%" width="110%" height="160%"><feGaussianBlur stdDeviation="1.6" /></filter>
                <g id={`${id}-pic`} clipPath={`url(#${id}-pic-area)`}>
                    <rect x={0} y={CUT} width={W} height={H - CUT} fill={SKY} />
                    <circle cx={SUN_C.x} cy={SUN_C.y} r={SUN_C.r} fill={SUN} />
                    <polygon points={HILL_PTS} fill={HILL} />
                </g>
            </defs>
            <rect width={W} height={H} fill={PAPER} />
            <use href={`#${id}-pic`} />
            {type === "extend" && (
                <g>
                    <rect x={band.x} y={band.y} width={band.w} height={band.h} fill={SKY} />
                    <rect x={SUN_C.x - SUN_HALF} y={band.y} width={2 * SUN_HALF} height={band.h} fill={SUN} />
                    <rect x={46} y={band.y} width={W - 46} height={band.h} fill={HILL} />
                </g>
            )}
            {type === "mirror" && reflected}
            {type === "mirror-soft" && (
                <g clipPath={`url(#${id}-band)`}>
                    <g filter={`url(#${id}-blur)`}>
                        <use href={`#${id}-pic`} transform={`translate(0 ${2 * CUT}) scale(1 -1)`} />
                    </g>
                </g>
            )}
            {type === "solid" && (
                <rect
                    x={band.x + HAIRLINE / 2}
                    y={band.y + HAIRLINE / 2}
                    width={band.w - HAIRLINE}
                    height={band.h - HAIRLINE}
                    fill={solidColor ?? NEUTRAL}
                    stroke="#111827"
                    strokeOpacity={0.4}
                    strokeWidth={HAIRLINE}
                />
            )}
            <line x1={0} y1={CUT} x2={W} y2={CUT} stroke="#111827" strokeOpacity="0.85" strokeWidth="0.9" strokeDasharray="2.2 1.6" />
        </svg>
    );
}
