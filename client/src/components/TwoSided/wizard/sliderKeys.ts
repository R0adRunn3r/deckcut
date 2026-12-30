/** Values of the reading sliders, in mm: steps of 0.25 within -8..8; "past the end" is stored as ±8.5. */
import { READING_ENTRY_STEP_MM, RULER_RANGE_MM } from "@/helpers/duplex/model";
import type { ReadingAxis } from "@/helpers/duplex/types";

export const clampReading = (v: number) => Math.max(-RULER_RANGE_MM, Math.min(RULER_RANGE_MM, v));

export const toStep = (v: number) => {
    const r = Math.round(v / READING_ENTRY_STEP_MM) * READING_ENTRY_STEP_MM;
    return Object.is(r, -0) ? 0 : r;
};

/** From "not set", the first step lands on 0; from past the end, a step inwards lands on that end of the scale. */
export function stepValue(value: number | null, delta: number): number {
    if (value === null) return 0;
    const v = value;
    if (Math.abs(v) > RULER_RANGE_MM) {
        if (Math.sign(delta) === Math.sign(v)) return v;
        return Math.sign(v) * RULER_RANGE_MM;
    }
    return clampReading(toStep(v + delta));
}

/**
 * Null when the key is not one of the slider's. On the up-down scale the value grows downwards, so ArrowDown
 * and PageDown increase it.
 */
export function keyToValue(axis: ReadingAxis, key: string, value: number | null): number | null {
    const plus = axis === "across" ? ["ArrowRight", "ArrowUp"] : ["ArrowDown", "ArrowRight"];
    const minus = axis === "across" ? ["ArrowLeft", "ArrowDown"] : ["ArrowUp", "ArrowLeft"];
    if (plus.includes(key)) return stepValue(value, READING_ENTRY_STEP_MM);
    if (minus.includes(key)) return stepValue(value, -READING_ENTRY_STEP_MM);
    const pagePlus = axis === "across" ? "PageUp" : "PageDown";
    const pageMinus = axis === "across" ? "PageDown" : "PageUp";
    if (key === pagePlus) return stepValue(value, 8 * READING_ENTRY_STEP_MM);
    if (key === pageMinus) return stepValue(value, -8 * READING_ENTRY_STEP_MM);
    if (key === "Home") return -RULER_RANGE_MM;
    if (key === "End") return RULER_RANGE_MM;
    return null;
}
