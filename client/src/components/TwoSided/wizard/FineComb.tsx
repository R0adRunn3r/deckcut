/**
 * On-screen copy of a fine scale of the check sheet: eleven pairs of lines, the front's every 3 mm and the
 * back's every 2.75 mm. The user picks the pair that forms one straight line. Phones also get step buttons,
 * because the pairs are too close together for a thumb.
 */
import { useId, type KeyboardEvent, type PointerEvent } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { COMB_PAIRS } from "@/helpers/duplex/model";
import type { ReadingAxis } from "@/helpers/duplex/types";
import { FOCUS, T1, cx } from "./classes";
import { combWords } from "./format";
import { S } from "./strings";

const PITCH = 18;
const PAD = 36;
const LEN = PITCH * 2 * COMB_PAIRS + PAD * 2;
const TH = 74;
const Z = 40;
const DRIFT = 1.6;

function combKey(axis: ReadingAxis, key: string, k: number | null): number | null {
    const v = k ?? 0;
    const plus = axis === "across" ? ["ArrowRight", "ArrowUp"] : ["ArrowDown", "ArrowRight"];
    const minus = axis === "across" ? ["ArrowLeft", "ArrowDown"] : ["ArrowUp", "ArrowLeft"];
    if (plus.includes(key)) return Math.min(COMB_PAIRS, k === null ? 0 : v + 1);
    if (minus.includes(key)) return Math.max(-COMB_PAIRS, k === null ? 0 : v - 1);
    if (key === "Home") return -COMB_PAIRS;
    if (key === "End") return COMB_PAIRS;
    return null;
}

type Pair = number | null;

/** From "not set", the first step lands on the middle pair. */
const nextPair = (prev: Pair, delta: number): number => (prev === null ? 0 : Math.max(-COMB_PAIRS, Math.min(COMB_PAIRS, prev + delta)));

export function FineComb({ axis, value, onChange, label, labelledBy }: {
    axis: ReadingAxis;
    value: Pair;
    /** Keys and buttons pass an updater, so that fast repeats do not start from a stale value */
    onChange: (k: number | ((prev: Pair) => number)) => void;
    label: string;
    labelledBy?: string;
}) {
    const horiz = axis === "across";
    const W = horiz ? LEN : TH;
    const H = horiz ? TH : LEN;
    const P = (a: number, b: number): [number, number] => (horiz ? [a, b] : [b, a]);
    const descId = useId();

    const pick = (e: PointerEvent<SVGSVGElement>) => {
        const r = e.currentTarget.getBoundingClientRect();
        const pos = horiz ? (e.clientX - r.left) * (W / r.width) : (e.clientY - r.top) * (H / r.height);
        const k = Math.max(-COMB_PAIRS, Math.min(COMB_PAIRS, Math.round((pos - PAD) / PITCH - COMB_PAIRS)));
        if (k !== value) onChange(k);
    };
    const onKey = (e: KeyboardEvent) => {
        const key = e.key;
        if (combKey(axis, key, value) === null) return;
        e.preventDefault();
        onChange((prev) => combKey(axis, key, prev) ?? (prev ?? 0));
    };
    const stepBtn = "flex h-11 w-16 shrink-0 items-center justify-center rounded-lg bg-gray-300 text-gray-900 hover:bg-gray-400 dark:bg-gray-600 dark:text-white dark:hover:bg-gray-500";
    const minus = horiz ? S.ariaMove.left : S.ariaMove.up;
    const plus = horiz ? S.ariaMove.right : S.ariaMove.down;
    const buttons = (
        <>
            <button type="button" tabIndex={-1} aria-label={`${minus}, ${label}`} title={minus} className={stepBtn} onClick={() => onChange((prev) => nextPair(prev, -1))}>
                {horiz ? <ChevronLeft className="size-5" aria-hidden="true" /> : <ChevronUp className="size-5" aria-hidden="true" />}
            </button>
            <button type="button" tabIndex={-1} aria-label={`${plus}, ${label}`} title={plus} className={stepBtn} onClick={() => onChange((prev) => nextPair(prev, 1))}>
                {horiz ? <ChevronRight className="size-5" aria-hidden="true" /> : <ChevronDown className="size-5" aria-hidden="true" />}
            </button>
        </>
    );

    const parts = [];
    for (let k = -COMB_PAIRS; k <= COMB_PAIRS; k++) {
        const f = PAD + (k + COMB_PAIRS) * PITCH;
        const b = f - k * DRIFT + (value ?? 0) * DRIFT;
        const L = k === 0 ? 15 : 11;
        if (value === k) {
            const [x, y] = P(f - 8, 6);
            parts.push(<rect key={`s${k}`} x={x} y={y} width={horiz ? 16 : TH - 12} height={horiz ? TH - 12 : 16} rx={6} className="fill-brand-100 stroke-brand-500 dark:fill-brand-400/20 dark:stroke-brand-400" strokeWidth={2} />);
        }
        const [x1, y1] = P(f, Z - L);
        const [x2, y2] = P(f, Z - 1);
        parts.push(<path key={`f${k}`} d={`M${x1} ${y1}L${x2} ${y2}`} stroke="currentColor" strokeWidth={k === 0 ? 2 : 1.5} />);
        const [bx1, by1] = P(b, Z + 1);
        const [bx2, by2] = P(b, Z + L);
        parts.push(<path key={`b${k}`} d={`M${bx1} ${by1}L${bx2} ${by2}`} className="stroke-gray-600/70 dark:stroke-gray-300/50" strokeWidth={3.5} strokeLinecap="round" />);
        const [tx, ty] = horiz ? [f, Z - L - 5] : [Z - L - 6, f + 4];
        parts.push(<text key={`t${k}`} x={tx} y={ty} textAnchor={horiz ? "middle" : "end"} fontSize={11} fontWeight={k === 0 ? 700 : 400} fill="currentColor">{Math.abs(k)}</text>);
    }
    const words = horiz
        ? [
            <text key="l" x={PAD - 12} y={Z + 4} textAnchor="end" fontSize={10} className="fill-gray-500 dark:fill-gray-300">{S.rulerWords.left}</text>,
            <text key="r" x={LEN - PAD + 12} y={Z + 4} fontSize={10} className="fill-gray-500 dark:fill-gray-300">{S.rulerWords.right}</text>,
        ]
        : [
            <text key="u" x={Z} y={PAD - 14} textAnchor="middle" fontSize={10} className="fill-gray-500 dark:fill-gray-300">{S.rulerWords.up}</text>,
            <text key="d" x={Z} y={LEN - PAD + 22} textAnchor="middle" fontSize={10} className="fill-gray-500 dark:fill-gray-300">{S.rulerWords.down}</text>,
        ];

    const slider = (
        <div
            role="slider"
            tabIndex={0}
            aria-label={label}
            aria-labelledby={labelledBy}
            aria-describedby={descId}
            aria-valuemin={-COMB_PAIRS}
            aria-valuemax={COMB_PAIRS}
            aria-valuenow={value ?? undefined}
            aria-valuetext={value === null ? S.valNotSet : S.pairLabel(value === 0 ? "0" : combWords(value, axis))}
            aria-orientation={horiz ? "horizontal" : "vertical"}
            onKeyDown={onKey}
            className={cx("rounded-md", FOCUS, horiz ? "w-full" : "")}
        >
            <span id={descId} className="sr-only">{S.fineNote}</span>
            <svg
                viewBox={`0 0 ${W} ${H}`}
                aria-hidden="true"
                focusable="false"
                onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    e.preventDefault();
                    (e.currentTarget.parentElement as HTMLElement | null)?.focus({ preventScroll: true });
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                    pick(e);
                }}
                onPointerMove={(e) => {
                    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) pick(e);
                }}
                onPointerUp={(e) => e.currentTarget.releasePointerCapture?.(e.pointerId)}
                style={{ touchAction: horiz ? "pan-y" : "pan-x" }}
                className={cx("block cursor-pointer select-none", T1, horiz ? "mx-auto h-auto w-full max-w-[315px] max-[640px]:max-w-none" : "h-[252px] w-[74px]")}
            >
                <rect x={0} y={0} width={W} height={H} fill="transparent" />
                {parts}
                {words}
            </svg>
        </div>
    );

    return horiz ? (
        <div className="w-full">
            {slider}
            <div className="mt-2 hidden justify-center gap-3 max-[640px]:flex">{buttons}</div>
        </div>
    ) : (
        <div className="flex items-center gap-4">
            {slider}
            <div className="hidden flex-col gap-2 max-[640px]:flex">{buttons}</div>
        </div>
    );
}
