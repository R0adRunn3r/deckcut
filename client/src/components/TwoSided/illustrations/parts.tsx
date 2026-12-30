import type { ReactNode } from "react";
import { ACC, ACC_FILL, ILL, MID, MUTE, PAPER, arrowHead, cls } from "./art";

export function Figure({ children, className, viewBox = "0 0 240 160" }: { children: ReactNode; className?: string; viewBox?: string }) {
    return (
        <svg viewBox={viewBox} className={cls(ILL, className)} aria-hidden="true" focusable="false">
            {children}
        </svg>
    );
}

export function Paper({ x, y, w, h, className }: { x: number; y: number; w: number; h: number; className?: string }) {
    return <rect x={x} y={y} width={w} height={h} rx={3} className={cls(PAPER, className)} stroke="currentColor" strokeWidth={2} />;
}

export function Lines({ x, y, w, n, gap = 7, tone = "mid" }: { x: number; y: number; w: number; n: number; gap?: number; tone?: "mid" | "mute" }) {
    return (
        <>
            {Array.from({ length: n }, (_, i) => (
                <path key={i} d={`M${x} ${y + i * gap}h${i === n - 1 ? w * 0.6 : w}`} className={tone === "mid" ? MID : MUTE} strokeWidth={2} strokeLinecap="round" fill="none" />
            ))}
        </>
    );
}

/** A 3 x 3 grid of card outlines. */
export function Grid3({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
    const cw = (w - 8) / 3;
    const ch = (h - 8) / 3;
    const cells: ReactNode[] = [];
    for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
            cells.push(<rect key={`${r}-${c}`} x={x + 4 + c * cw + 1} y={y + 4 + r * ch + 1} width={cw - 2} height={ch - 2} rx={1.5} fill="none" className={MID} strokeWidth={1.5} />);
        }
    }
    return <>{cells}</>;
}

export function Head({ x, y, angle, size = 7, tone = "acc" }: { x: number; y: number; angle: number; size?: number; tone?: "acc" | "mute" | "line" }) {
    return (
        <path
            d={arrowHead(x, y, angle, size)}
            fill="none"
            className={tone === "acc" ? ACC : tone === "mute" ? MUTE : undefined}
            stroke={tone === "line" ? "currentColor" : undefined}
            strokeWidth={2.25}
            strokeLinecap="round"
            strokeLinejoin="round"
        />
    );
}

/** The TOP arrow printed on the back of the test sheet. */
export function TopMark({ cx, y }: { cx: number; y: number }) {
    return <path d={`M${cx} ${y}l-6 7h3.5v6h5v-6H${cx + 6}z`} className={ACC_FILL} />;
}

export function Badge({ cx, cy, r = 11, kind = "check" }: { cx: number; cy: number; r?: number; kind?: "check" | "cross" }) {
    const k = r / 11;
    return (
        <>
            <circle cx={cx} cy={cy} r={r} className={ACC_FILL} />
            {kind === "check"
                ? <path d={`M${cx - 5.5 * k} ${cy}l${3.8 * k} ${3.8 * k} ${7 * k} ${-7.5 * k}`} fill="none" stroke="#fff" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" />
                : <path d={`M${cx - 4.5 * k} ${cy - 4.5 * k}l${9 * k} ${9 * k}M${cx + 4.5 * k} ${cy - 4.5 * k}l${-9 * k} ${9 * k}`} stroke="#fff" strokeWidth={2.25} strokeLinecap="round" />}
        </>
    );
}

/** A path stroked in the accent colour. */
export function Acc({ d, width = 2.25, dash, opacity }: { d: string; width?: number; dash?: string; opacity?: number }) {
    return <path d={d} fill="none" className={ACC} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={dash} opacity={opacity} />;
}
