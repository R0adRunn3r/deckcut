/**
 * On-screen copy of one printed scale (8 to 0 to 8, ticks every 0.5 mm, numbers every 2 mm), used as a slider:
 * the user puts the marker where the line, or the pin hole, is on the sheet.
 */
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { READING_ENTRY_STEP_MM, RULER_RANGE_MM } from "@/helpers/duplex/model";
import type { ReadingAxis } from "@/helpers/duplex/types";
import { FOCUS, LINE, RING_WARN, SURFACE, T1, T2, cx } from "./classes";
import { axisName, isPast, readingAria, readingWords, type Side } from "./format";
import { clampReading, keyToValue, stepValue, toStep } from "./sliderKeys";
import { S } from "./strings";

const PXMM = 18;
/** Horizontal scale: viewBox 368 x 74, baseline at y 24 */
const H = { pad: 40, w: 16 * PXMM + 80, h: 74, y0: 24 };
/** Vertical scale: viewBox 96 x 340, baseline at x 44 */
const V = { pad: 26, w: 96, h: 16 * PXMM + 52, x0: 44 };

const GHOST_STROKE = "stroke-gray-600/70 dark:stroke-gray-300/50";
const GHOST_FILL = "fill-gray-600/70 dark:fill-gray-300/50";
const WORD_FILL = "fill-gray-500 dark:fill-gray-300";

const clamp = clampReading;

type Reading = number | null;

interface Props {
    axis: ReadingAxis;
    value: number | null;
    /** Keys and buttons pass an updater, so that several key presses in one tick do not start from a stale value */
    onChange: (v: Reading | ((prev: Reading) => Reading)) => void;
    /** Used in the accessible name: "Across, A" */
    site: string;
    /** Pin method: the marker is a dot instead of a line */
    pin?: boolean;
    inch?: boolean;
    /** Marks the reading as suspect */
    warn?: boolean;
    note?: ReactNode;
    /**
     * Offers "the line is past the end of the scale". `sides` may include the other axis: the across scale
     * offers all four ends, so the up-down scale needs no link of its own.
     */
    past?: { sides: readonly Side[]; onPick: (side: Side) => void } | null;
    /** The hint says "Tap" instead of "Click" */
    touch?: boolean;
}

export function ReadingSlider({ axis, value, onChange, site, pin = false, inch = false, warn = false, note, past: pastOffer = null, touch = false }: Props) {
    const across = axis === "across";
    const svgRef = useRef<SVGSVGElement>(null);
    const sliderRef = useRef<HTMLDivElement>(null);
    const [asking, setAsking] = useState(false);
    const nameId = useId();
    const past = isPast(value);
    const shown = value === null ? null : past ? null : value;

    const set = (v: number | null) => {
        if (v !== value) onChange(v);
    };

    const fromPointer = (e: PointerEvent<SVGSVGElement>): number => {
        const r = e.currentTarget.getBoundingClientRect();
        const raw = across
            ? ((e.clientX - r.left) * (H.w / r.width) - H.pad) / PXMM - RULER_RANGE_MM
            : ((e.clientY - r.top) * (V.h / r.height) - V.pad) / PXMM - RULER_RANGE_MM;
        return clamp(toStep(raw));
    };

    const onPointerDown = (e: PointerEvent<SVGSVGElement>) => {
        if (e.button !== 0) return;
        e.preventDefault();
        sliderRef.current?.focus({ preventScroll: true });
        e.currentTarget.setPointerCapture?.(e.pointerId);
        setAsking(false);
        set(fromPointer(e));
    };
    const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
        if (!e.currentTarget.hasPointerCapture?.(e.pointerId)) return;
        set(fromPointer(e));
    };
    const onPointerUp = (e: PointerEvent<SVGSVGElement>) => {
        e.currentTarget.releasePointerCapture?.(e.pointerId);
    };

    const onKeyDown = (e: KeyboardEvent) => {
        const key = e.key;
        if (keyToValue(axis, key, value) === null) return;
        e.preventDefault();
        setAsking(false);
        onChange((prev) => keyToValue(axis, key, prev) ?? prev);
    };

    const nudge = (delta: number) => {
        setAsking(false);
        onChange((prev) => stepValue(prev, delta));
    };

    const name = axisName(axis);
    const words = readingWords(value, axis, inch);
    const minus = across ? S.ariaMove.left : S.ariaMove.up;
    const plusL = across ? S.ariaMove.right : S.ariaMove.down;
    const stepBtn = "flex size-9 shrink-0 items-center justify-center rounded-lg bg-gray-300 text-gray-900 hover:bg-gray-400 dark:bg-gray-600 dark:text-white dark:hover:bg-gray-500 max-[640px]:h-11 max-[640px]:w-16";
    const btnMinus = (
        <button type="button" tabIndex={-1} aria-label={minus} title={minus} className={stepBtn} onClick={() => nudge(-READING_ENTRY_STEP_MM)}>
            {across ? <ChevronLeft className="size-4" aria-hidden="true" /> : <ChevronUp className="size-4" aria-hidden="true" />}
        </button>
    );
    const btnPlus = (
        <button type="button" tabIndex={-1} aria-label={plusL} title={plusL} className={stepBtn} onClick={() => nudge(READING_ENTRY_STEP_MM)}>
            {across ? <ChevronRight className="size-4" aria-hidden="true" /> : <ChevronDown className="size-4" aria-hidden="true" />}
        </button>
    );

    const slider = (
        <div
            ref={sliderRef}
            role="slider"
            tabIndex={0}
            aria-label={S.ariaSlider(name, site)}
            aria-valuemin={-RULER_RANGE_MM}
            aria-valuemax={RULER_RANGE_MM}
            aria-valuenow={value === null ? undefined : clamp(value)}
            aria-valuetext={readingAria(value, axis)}
            aria-orientation={across ? "horizontal" : "vertical"}
            aria-describedby={nameId}
            onKeyDown={onKeyDown}
            className={cx("rounded-md", FOCUS, across ? "w-full" : "")}
        >
            <svg
                ref={svgRef}
                viewBox={across ? `0 0 ${H.w} ${H.h}` : `0 0 ${V.w} ${V.h}`}
                aria-hidden="true"
                focusable="false"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                style={{ touchAction: across ? "pan-y" : "pan-x" }}
                className={cx(
                    "block cursor-crosshair select-none",
                    T1,
                    across
                        ? "mx-auto h-auto w-full max-w-[478px]"
                        : "h-[340px] w-auto [@media(max-height:820px)_and_(min-width:641px)]:h-[262px]",
                )}
            >
                <rect x={0} y={0} width={across ? H.w : V.w} height={across ? H.h : V.h} fill="transparent" />
                {across ? <AcrossMarks /> : <UpdownMarks />}
                {across
                    ? <AcrossMarker value={shown} past={past ? Math.sign(value!) : 0} pin={pin} hint={value === null ? (pin ? (touch ? S.rulerTapPin : S.rulerClickPin) : touch ? S.rulerTap : S.rulerClick) : null} />
                    : <UpdownMarker value={shown} past={past ? Math.sign(value!) : 0} pin={pin} />}
            </svg>
        </div>
    );

    const pastButtons = pastOffer && (
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
            <span className={cx("font-medium", T1)}>{S.pastWhich}</span>
            {pastOffer.sides.map((side) => (
                <button
                    key={side}
                    type="button"
                    className="rounded-md bg-gray-300 px-2.5 py-1 text-xs font-medium text-gray-900 hover:bg-gray-400 dark:bg-gray-600 dark:text-white dark:hover:bg-gray-500 max-[640px]:py-2"
                    onClick={() => {
                        setAsking(false);
                        pastOffer.onPick(side);
                        sliderRef.current?.focus();
                    }}
                >
                    {S.past[side]}
                </button>
            ))}
            <button type="button" className={cx("px-1 py-1 text-xs underline underline-offset-2", T2)} onClick={() => setAsking(false)}>{S.pastCancel}</button>
        </div>
    );

    const pastLink = pastOffer && (asking ? pastButtons : (
        <button
            type="button"
            className={cx("mt-1.5 text-left text-xs underline decoration-gray-400 underline-offset-2 hover:decoration-current", T1)}
            onClick={() => setAsking(true)}
        >
            {pin ? S.pastLinkPin : S.pastLink}
        </button>
    ));

    const valueText = (
        <span
            aria-hidden="true"
            className={cx("tabular-nums", value === null ? "text-[13px] font-medium text-gray-500 dark:text-gray-300" : cx("text-[15px] font-semibold", T1))}
        >
            {words}
        </span>
    );

    return (
        <div
            className={cx("rounded-xl border px-3 pt-2.5 pb-3", SURFACE, warn ? RING_WARN : LINE, !across && "flex flex-col items-center")}
            data-axis={axis}
        >
            {across ? (
                <div className="flex items-baseline justify-between gap-2">
                    <span id={nameId} className={cx("text-[13px] font-semibold", T1)}>{name}</span>
                    {valueText}
                </div>
            ) : (
                <div className="flex flex-col items-start">
                    <span id={nameId} className={cx("text-[13px] font-semibold", T1)}>{name}</span>
                    {valueText}
                </div>
            )}
            {across ? (
                <div className="mt-1.5 flex items-center gap-2 max-[640px]:flex-wrap max-[640px]:justify-center">
                    {btnMinus}
                    <div className="flex min-w-0 flex-1 justify-center max-[640px]:order-first max-[640px]:basis-full">{slider}</div>
                    {btnPlus}
                </div>
            ) : (
                <div className="mt-1.5 flex flex-row items-center gap-2.5">
                    {slider}
                    <div className="flex flex-col gap-2">{btnMinus}{btnPlus}</div>
                </div>
            )}
            {pastLink}
            {note && <div className="mt-1.5 text-xs font-medium text-[#8e4b10] dark:text-[#fde68a]">{note}</div>}
        </div>
    );
}

function AcrossMarks() {
    const { pad, w, y0 } = H;
    const ticks = [];
    for (let i = -16; i <= 16; i++) {
        const x = pad + (i / 2 + 8) * PXMM;
        const L = i === 0 ? 20 : i % 4 === 0 ? 15 : i % 2 === 0 ? 11 : 7;
        ticks.push(<path key={i} d={`M${x} ${y0}v${L}`} stroke="currentColor" strokeWidth={i === 0 ? 2 : 1} />);
    }
    const nums = [];
    for (let v = -8; v <= 8; v += 2) {
        nums.push(<text key={v} x={pad + (v + 8) * PXMM} y={y0 - 6} textAnchor="middle" fontSize={11} fontWeight={v === 0 ? 700 : 400} fill="currentColor">{Math.abs(v)}</text>);
    }
    return (
        <g>
            <path d={`M${pad} ${y0}h${16 * PXMM}`} stroke="currentColor" strokeWidth={1} />
            {ticks}
            {nums}
            <text x={pad - 8} y={y0 + 12} textAnchor="end" fontSize={10} className={WORD_FILL}>{S.rulerWords.left}</text>
            <text x={w - pad + 8} y={y0 + 12} fontSize={10} className={WORD_FILL}>{S.rulerWords.right}</text>
        </g>
    );
}

function AcrossMarker({ value, past, pin, hint }: { value: number | null; past: number; pin: boolean; hint: string | null }) {
    const { pad, w, h, y0 } = H;
    if (value !== null) {
        const x = pad + (value + 8) * PXMM;
        if (pin) return <circle cx={x} cy={y0 + 8} r={4.5} fill="currentColor" className="stroke-white dark:stroke-gray-700" strokeWidth={1.5} />;
        return (
            <g>
                <path d={`M${x} ${y0 - 2}v${h - y0 - 12}`} className={GHOST_STROKE} strokeWidth={5} strokeLinecap="round" fill="none" />
                <path d={`M${x} ${h - 14}l-6 10h12z`} className={GHOST_FILL} />
            </g>
        );
    }
    if (past > 0) {
        return (
            <g>
                <path d={`M${w - pad + 2} ${y0 + 30}h26`} className={GHOST_STROKE} strokeWidth={4} strokeLinecap="round" fill="none" />
                <path d={`M${w - 6} ${y0 + 30}l-8 -6v12z`} className={GHOST_FILL} />
            </g>
        );
    }
    if (past < 0) {
        return (
            <g>
                <path d={`M${pad - 2} ${y0 + 30}h-26`} className={GHOST_STROKE} strokeWidth={4} strokeLinecap="round" fill="none" />
                <path d={`M6 ${y0 + 30}l8 -6v12z`} className={GHOST_FILL} />
            </g>
        );
    }
    return hint ? <text x={w / 2} y={h - 4} textAnchor="middle" fontSize={10} fontStyle="italic" className={WORD_FILL}>{hint}</text> : null;
}

function UpdownMarks() {
    const { pad, h, x0 } = V;
    const ticks = [];
    for (let i = -16; i <= 16; i++) {
        const y = pad + (i / 2 + 8) * PXMM;
        const L = i === 0 ? 20 : i % 4 === 0 ? 15 : i % 2 === 0 ? 11 : 7;
        ticks.push(<path key={i} d={`M${x0} ${y}h${L}`} stroke="currentColor" strokeWidth={i === 0 ? 2 : 1} />);
    }
    const nums = [];
    for (let v = -8; v <= 8; v += 2) {
        nums.push(<text key={v} x={x0 - 7} y={pad + (v + 8) * PXMM + 4} textAnchor="end" fontSize={11} fontWeight={v === 0 ? 700 : 400} fill="currentColor">{Math.abs(v)}</text>);
    }
    return (
        <g>
            <path d={`M${x0} ${pad}v${16 * PXMM}`} stroke="currentColor" strokeWidth={1} />
            {ticks}
            {nums}
            <text x={x0 + 4} y={pad - 10} textAnchor="middle" fontSize={10} className={WORD_FILL}>{S.rulerWords.up}</text>
            <text x={x0 + 4} y={h - pad + 18} textAnchor="middle" fontSize={10} className={WORD_FILL}>{S.rulerWords.down}</text>
        </g>
    );
}

function UpdownMarker({ value, past, pin }: { value: number | null; past: number; pin: boolean }) {
    const { pad, w, h, x0 } = V;
    if (value !== null) {
        const y = pad + (value + 8) * PXMM;
        if (pin) return <circle cx={x0 + 8} cy={y} r={4.5} fill="currentColor" className="stroke-white dark:stroke-gray-700" strokeWidth={1.5} />;
        return (
            <g>
                <path d={`M${x0 - 2} ${y}h${w - x0 - 12}`} className={GHOST_STROKE} strokeWidth={5} strokeLinecap="round" fill="none" />
                <path d={`M${w - 14} ${y}l10 -6v12z`} className={GHOST_FILL} />
            </g>
        );
    }
    if (past < 0) {
        const x = x0 + 32;
        return (
            <g>
                <path d={`M${x} ${pad + 22}V${pad - 4}`} className={GHOST_STROKE} strokeWidth={4} strokeLinecap="round" fill="none" />
                <path d={`M${x} ${pad - 18}l-6 8h12z`} className={GHOST_FILL} />
            </g>
        );
    }
    if (past > 0) {
        const x = x0 + 32;
        return (
            <g>
                <path d={`M${x} ${h - pad - 22}V${h - pad + 4}`} className={GHOST_STROKE} strokeWidth={4} strokeLinecap="round" fill="none" />
                <path d={`M${x} ${h - pad + 18}l-6 -8h12z`} className={GHOST_FILL} />
            </g>
        );
    }
    return null;
}
