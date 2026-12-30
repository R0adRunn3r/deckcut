import { RULES, type PageSize, type PrinterModel } from "@/helpers/duplex/model";
import type { DuplexMode } from "@/helpers/duplex/types";
import { ALIGNED_MM, maxGapMm } from "./lens";

export type Verdict = "aligned" | "small" | "usual" | "manual-large";

/** A shift is small when the gap stays below this over the whole card grid. */
export const SMALL_MM = 1;

/** How the shift compares with other printers. Null when a warning or a note of checkReadings is shown instead. */
export function verdictFor(model: PrinterModel | null, page: PageSize, mode: DuplexMode, problem: boolean): Verdict | null {
    if (!model || problem) return null;
    const gap = maxGapMm(model, page);
    if (gap < ALIGNED_MM) return "aligned";
    const shift = Math.hypot(model.tx, model.ty);
    const turn = Math.abs((model.th * 180) / Math.PI);
    if (turn > RULES.largeTurnDeg) return null;
    if (shift > RULES.largeShiftMm) return mode === "manual" ? "manual-large" : null;
    return gap < SMALL_MM ? "small" : "usual";
}
