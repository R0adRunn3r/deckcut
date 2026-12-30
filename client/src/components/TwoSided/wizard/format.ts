/**
 * Numbers and lengths in words for the setup. Inputs are in millimetres; on inch paper the text adds inches in
 * brackets ("1.5 mm right (0.06 in)"). Values are shown without a sign: the side is said in words.
 */
import { RULER_RANGE_MM, type PageSize, type PrinterModel } from "@/helpers/duplex/model";
import { paperInfo } from "@/helpers/duplex/profile";
import type { Correction, PrinterProfile, ProfileDuplex, ReadingAxis } from "@/helpers/duplex/types";
import { S } from "./strings";

const MM_PER_IN = 25.4;

/** The absolute value, without trailing zeros: 1.5, 1.25, 1. */
export function num(v: number, decimals = 2): string {
    const r = Math.round(Math.abs(v) * 10 ** decimals) / 10 ** decimals;
    return String(Number(r.toFixed(decimals)));
}

export function inches(mm: number): string {
    return `${(Math.abs(mm) / MM_PER_IN).toFixed(2)} in`;
}

/** "1.5 mm", or "1.5 mm (0.06 in)" on inch paper. */
export function mm(v: number, inch: boolean, decimals = 2): string {
    return inch ? `${num(v, decimals)} mm (${inches(v)})` : `${num(v, decimals)} mm`;
}

export type Side = "left" | "right" | "up" | "down";

export function sideOf(v: number, axis: ReadingAxis): Side {
    return axis === "across" ? (v > 0 ? "right" : "left") : (v > 0 ? "down" : "up");
}

/** "1.5 mm right", "1 mm up (0.04 in)". */
export function lengthWords(v: number, axis: ReadingAxis, inch: boolean, decimals = 2): string {
    const side = sideOf(v, axis);
    return inch ? `${num(v, decimals)} mm ${side} (${inches(v)})` : `${num(v, decimals)} mm ${side}`;
}

export function isPast(v: number | null): boolean {
    return v !== null && Math.abs(v) > RULER_RANGE_MM;
}

export function readingWords(v: number | null, axis: ReadingAxis, inch: boolean): string {
    if (v === null) return S.valNotSet;
    if (isPast(v)) return S.past[sideOf(v, axis)];
    if (v === 0) return S.valZero;
    return lengthWords(v, axis, inch);
}

/** aria-valuetext of a reading slider: "1.5 millimetres right". */
export function readingAria(v: number | null, axis: ReadingAxis): string {
    if (v === null) return S.valNotSet;
    if (isPast(v)) return S.past[sideOf(v, axis)];
    if (v === 0) return S.valZero;
    return S.ariaValue(num(v), sideOf(v, axis));
}

/** "1.5 left". */
export function readingShort(v: number, axis: ReadingAxis): string {
    return `${num(v)} ${sideOf(v, axis)}`;
}

export function axisName(axis: ReadingAxis): string {
    return axis === "across" ? S.axisAcross : S.axisUpdown;
}

/** The axis name inside a sentence: "On A across", "Check B up-down". */
export function axisWord(axis: ReadingAxis): string {
    return axisName(axis).toLowerCase();
}

/** "A4", "Letter landscape", "200 x 250 mm". */
export function paperName(page: PageSize): string {
    const info = paperInfo(page.widthMm, page.heightMm);
    if (info.name === "Custom") return `${num(page.widthMm, 1)} x ${num(page.heightMm, 1)} mm`;
    return info.landscape ? `${info.name} ${S.w2Landscape}` : info.name;
}

export function isInchPaper(page: PageSize): boolean {
    return paperInfo(page.widthMm, page.heightMm).inch;
}

/** "210 x 297 mm", or "8.5 x 11 in (215.9 x 279.4 mm)" on inch paper. */
export function paperDims(page: PageSize): string {
    const metric = `${num(page.widthMm, 1)} x ${num(page.heightMm, 1)} mm`;
    if (!isInchPaper(page)) return metric;
    const w = num(page.widthMm / MM_PER_IN, 2);
    const h = num(page.heightMm / MM_PER_IN, 2);
    return `${w} x ${h} in (${metric})`;
}

export function orientationWord(page: PageSize): string {
    return page.widthMm > page.heightMm ? S.w2Landscape : S.w2Portrait;
}

/** "Automatic, long edge", "Manual, front tray"; "Manual" while the tray is not known yet. */
export function modeLabel(duplex: ProfileDuplex, feedKnown = true): string {
    if (duplex.mode === "manual") {
        if (!feedKnown) return S.w1ManualT;
        return duplex.manual?.feed === "rear" ? S.modeManualRear : S.modeManualFront;
    }
    return duplex.flip === "short" ? S.modeAutoShort : S.modeAutoLong;
}

export function shortDate(iso: string | null | undefined): string {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** "Checked 3 Dec 2026", "Measured, not checked", ... */
export function statusWords(p: PrinterProfile): string {
    if (p.status === "incomplete") return S.statusIncomplete(p.setup?.step ?? 1);
    if (p.editedByHand) return S.statusEdited;
    if (p.status === "measured") return S.statusMeasured;
    return S.statusChecked(shortDate(p.checkedAt));
}

const DEG = 180 / Math.PI;
/** Shifts are shown to the quarter millimetre; below half of that, "no shift". */
const QUARTER = 0.25;
const roundQuarter = (v: number) => Math.round(v / QUARTER) * QUARTER;

/** ["1.25 mm right", "0.75 mm up"]; an axis without shift is left out. */
export function shiftParts(m: Pick<PrinterModel, "tx" | "ty">, inch: boolean): string[] {
    const parts: string[] = [];
    const x = roundQuarter(m.tx);
    const y = roundQuarter(m.ty);
    if (x !== 0) parts.push(lengthWords(x, "across", inch));
    if (y !== 0) parts.push(lengthWords(y, "updown", inch));
    return parts;
}

export function shiftWords(m: PrinterModel, inch: boolean): string {
    const parts = shiftParts(m, inch);
    return parts.length ? parts.join(", ") : S.resShiftNone;
}

export function turnDegrees(m: Pick<PrinterModel, "th">): number {
    return m.th * DEG;
}

/** "0.15 degrees clockwise". */
export function turnWords(m: PrinterModel): string {
    const d = turnDegrees(m);
    if (Math.abs(d) < 0.005) return S.resTurnNone;
    const v = Math.abs(d).toFixed(2);
    return d > 0 ? S.resTurnCw(v) : S.resTurnCcw(v);
}

/** "The same size", or "0.3% larger across, the same down". */
export function sizeWords(m: PrinterModel): string {
    const px = m.ex * 100;
    const py = m.ey * 100;
    if (Math.abs(px) < 0.1 && Math.abs(py) < 0.1) return S.resSizeSame;
    const axis = (p: number) => (Math.abs(p) < 0.1 ? S.resSizeAxis.same : p > 0 ? S.resSizeAxis.larger(Math.abs(p).toFixed(1)) : S.resSizeAxis.smaller(Math.abs(p).toFixed(1)));
    const text = `${axis(px)} across, ${axis(py)} down`;
    return text.charAt(0).toUpperCase() + text.slice(1);
}

export interface Segment { text: string; bold?: boolean }

const TOKEN_A = "{{a}}";
const TOKEN_B = "{{b}}";

/** Live summary under the scales, in segments so that the values can be bold. */
export function landingSummarySegments(m: PrinterModel | null, complete: boolean, inch: boolean): Segment[] {
    if (!m) return [{ text: S.mapNone }];
    const parts = shiftParts(m, inch);
    const what = parts.length ? parts.join(` ${S.and} `) : S.mapCentred;
    let turn: string | null = null;
    let tpl: string;
    if (complete) {
        const d = turnDegrees(m);
        turn = Math.abs(d) < 0.005 ? null : (d > 0 ? S.resTurnCw : S.resTurnCcw)(Math.abs(d).toFixed(2));
        tpl = S.mapAll(TOKEN_A, turn ? TOKEN_B : null);
    } else {
        tpl = S.mapSoFar(TOKEN_A);
    }
    const out: Segment[] = [];
    for (const piece of tpl.split(/(\{\{a\}\}|\{\{b\}\})/)) {
        if (piece === TOKEN_A) out.push({ text: what, bold: true });
        else if (piece === TOKEN_B) out.push({ text: turn ?? "", bold: true });
        else if (piece) out.push({ text: piece });
    }
    return out;
}

export function landingSummary(m: PrinterModel | null, complete: boolean, inch: boolean): string {
    return landingSummarySegments(m, complete, inch).map((s) => s.text).join("");
}

/** "Backs moved 1.25 mm left and 0.75 mm down, turned 0.15° anticlockwise". */
export function correctionWords(c: Correction, inch: boolean): string {
    const parts = shiftParts({ tx: c.shiftXmm, ty: c.shiftYmm }, inch);
    const d = c.turnDeg;
    const turned = Math.abs(d) >= 0.005;
    const sense = d > 0 ? "clockwise" : "anticlockwise";
    let text: string;
    if (parts.length === 2 && turned) text = S.w7SumCorrV(parts[0], parts[1], Math.abs(d).toFixed(2), sense);
    else {
        const bits: string[] = [];
        if (parts.length) bits.push(`Backs moved ${parts.join(` ${S.and} `)}`);
        if (turned) bits.push(`${bits.length ? "turned" : "Backs turned"} ${Math.abs(d).toFixed(2)}° ${sense}`);
        text = bits.length ? bits.join(", ") : S.resShiftNone;
    }
    const sx = c.sizeXpct;
    const sy = c.sizeYpct;
    if (Math.abs(sx) >= 0.1 || Math.abs(sy) >= 0.1) {
        const axis = (p: number) => (Math.abs(p) < 0.1 ? S.resSizeAxis.same : p > 0 ? S.resSizeAxis.larger(Math.abs(p).toFixed(1)) : S.resSizeAxis.smaller(Math.abs(p).toFixed(1)));
        text += `, ${axis(sx)} across, ${axis(sy)} down`;
    }
    return text;
}

/** Where a shifted test sheet's back is moved: "8 mm to the left and 8 mm higher". */
export function preShiftWords(ps: { xMm: number; yMm: number }, inch: boolean): string {
    const parts: string[] = [];
    if (ps.xMm) parts.push(`${mm(ps.xMm, inch, 1)} ${ps.xMm > 0 ? "to the right" : "to the left"}`);
    if (ps.yMm) parts.push(`${mm(ps.yMm, inch, 1)} ${ps.yMm > 0 ? "lower" : "higher"}`);
    return parts.join(` ${S.and} `);
}

/** A pair of the fine scale, as numbered on the check sheet: "2 right", "1 up". */
export function combWords(k: number | null, axis: ReadingAxis): string {
    if (k === null) return S.valNotSet;
    if (k === 0) return S.valZero;
    return `${Math.abs(k)} ${axis === "across" ? (k > 0 ? "right" : "left") : (k > 0 ? "down" : "up")}`;
}

/**
 * How many times larger the small LandingMap figures draw the shift, so that a reading entered on the wrong
 * side is visible: `max`, or the largest whole factor that keeps the shift within 9% of the page's short side.
 */
export function exaggerationFor(models: Array<PrinterModel | null>, page: PageSize, max = 4): number {
    const room = 0.09 * Math.min(page.widthMm, page.heightMm);
    let worst = 0;
    for (const m of models) {
        if (!m) continue;
        for (const [x, y] of [[0, 0], [page.widthMm, 0], [0, page.heightMm], [page.widthMm, page.heightMm]]) {
            const u = x - page.widthMm / 2;
            const v = y - page.heightMm / 2;
            worst = Math.max(worst, Math.abs(m.tx + m.ex * u - m.th * v), Math.abs(m.ty + m.th * u + m.ey * v));
        }
    }
    if (worst * max <= room) return max;
    return Math.max(1, Math.min(max, Math.floor(room / worst)));
}
