/**
 * The two printed calibration sheets as draw lists:
 * - test sheet: 1:1 scales at A, B and C on the front, a line and a pin circle behind each zero on the back;
 * - check sheet: card frames with a cross (front) and a circle (back), and fine comb pairs in A, B and C.
 *
 * Written in FRONT-VIEW millimetres; `Side.pt` maps a mark to its page (mirrored on the back).
 * The correction, or a test sheet's deliberate shift, is the back page's transform.
 */
import type { PathSeg } from "../pdf/pageLayout";
import { compose, mirrorAxisFor, mirrorMap, type Affine, type FlipEdge, type MirrorAxis } from "./geometry";
import {
    BLACK, GREY, LIGHT, sheetPdfBytes, textWidthMm, wrapText,
    type DrawOp, type SheetPage, type Stroke,
} from "./drawList";
import {
    COMB_PAIRS, COMB_PITCH_MM, COMB_STEP_MM, CHECK_CARD_H, CHECK_CARD_W, RULER_RANGE_MM, SHEET_MARGIN_MM,
    checkCombSites, checkSheetGrid, correctionMatrix, isZeroCorrection, sheetsFitPage, testSheetMap, testSheetSites,
    type PageSize,
} from "./model";
import { paperInfo } from "./profile";
import type { Correction } from "./types";

const KAPPA = 0.5523;

type Align = "left" | "center" | "right";

/** One printed side; draws front-view geometry onto its page. */
class Side {
    readonly ops: DrawOp[] = [];
    readonly W: number;
    readonly H: number;
    readonly axis: MirrorAxis | null;
    constructor(W: number, H: number, axis: MirrorAxis | null) {
        this.W = W;
        this.H = H;
        this.axis = axis;
    }

    pt(x: number, y: number): { x: number; y: number } {
        if (this.axis === "x") return { x: this.W - x, y };
        if (this.axis === "y") return { x, y: this.H - y };
        return { x, y };
    }

    private path(segs: PathSeg[], stroke?: Stroke, fill?: number): void {
        this.ops.push({ kind: "path", segs, ...(stroke ? { stroke } : {}), ...(fill !== undefined ? { fill } : {}) });
    }

    line(x1: number, y1: number, x2: number, y2: number, w = 0.15, gray = BLACK): void {
        const a = this.pt(x1, y1);
        const b = this.pt(x2, y2);
        this.path([{ op: "M", x: a.x, y: a.y }, { op: "L", x: b.x, y: b.y }], { gray, widthMm: w, cap: 1 });
    }

    poly(pts: Array<[number, number]>, fill = BLACK): void {
        const segs: PathSeg[] = pts.map(([x, y], i) => {
            const p = this.pt(x, y);
            return i === 0 ? { op: "M" as const, x: p.x, y: p.y } : { op: "L" as const, x: p.x, y: p.y };
        });
        segs.push({ op: "Z" });
        this.path(segs, undefined, fill);
    }

    circle(x: number, y: number, r: number, w = 0.15, gray = BLACK): void {
        const c = this.pt(x, y);
        const k = 0.5522847498 * r;
        this.path([
            { op: "M", x: c.x + r, y: c.y },
            { op: "C", x1: c.x + r, y1: c.y + k, x2: c.x + k, y2: c.y + r, x: c.x, y: c.y + r },
            { op: "C", x1: c.x - k, y1: c.y + r, x2: c.x - r, y2: c.y + k, x: c.x - r, y: c.y },
            { op: "C", x1: c.x - r, y1: c.y - k, x2: c.x - k, y2: c.y - r, x: c.x, y: c.y - r },
            { op: "C", x1: c.x + k, y1: c.y - r, x2: c.x + r, y2: c.y - k, x: c.x + r, y: c.y },
            { op: "Z" },
        ], { gray, widthMm: w });
    }

    rrect(x: number, y: number, w: number, h: number, r: number, lw = 0.2, gray = BLACK): void {
        const k = KAPPA * r;
        const P = (px: number, py: number) => this.pt(px, py);
        const M = (px: number, py: number): PathSeg => ({ op: "M", ...P(px, py) });
        const L = (px: number, py: number): PathSeg => ({ op: "L", ...P(px, py) });
        const C = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): PathSeg => {
            const a = P(x1, y1);
            const b = P(x2, y2);
            const c = P(x3, y3);
            return { op: "C", x1: a.x, y1: a.y, x2: b.x, y2: b.y, x: c.x, y: c.y };
        };
        this.path([
            M(x + r, y),
            L(x + w - r, y),
            C(x + w - r + k, y, x + w, y + r - k, x + w, y + r),
            L(x + w, y + h - r),
            C(x + w, y + h - r + k, x + w - r + k, y + h, x + w - r, y + h),
            L(x + r, y + h),
            C(x + r - k, y + h, x, y + h - r + k, x, y + h - r),
            L(x, y + r),
            C(x, y + r - k, x + r - k, y, x + r, y),
        ], { gray, widthMm: lw });
    }

    curve(p0: [number, number], p1: [number, number], p2: [number, number], p3: [number, number], w: number, gray = BLACK): void {
        const a = this.pt(...p0);
        const b = this.pt(...p1);
        const c = this.pt(...p2);
        const d = this.pt(...p3);
        this.path([{ op: "M", x: a.x, y: a.y }, { op: "C", x1: b.x, y1: b.y, x2: c.x, y2: c.y, x: d.x, y: d.y }], { gray, widthMm: w });
    }

    /** In this page's own coordinates (not mirrored), like the other `…OnPage` methods. */
    outlineOnPage(pts: Array<[number, number]>, w: number, gray = BLACK): void {
        const segs: PathSeg[] = pts.map(([x, y], i) => (i === 0 ? { op: "M" as const, x, y } : { op: "L" as const, x, y }));
        segs.push({ op: "Z" });
        this.path(segs, { gray, widthMm: w, join: 1 });
    }

    fillOnPage(pts: Array<[number, number]>, fill = BLACK): void {
        const segs: PathSeg[] = pts.map(([x, y], i) => (i === 0 ? { op: "M" as const, x, y } : { op: "L" as const, x, y }));
        segs.push({ op: "Z" });
        this.path(segs, undefined, fill);
    }

    /** Baseline at front-view (x, y); on a back page only the anchor is mirrored, never the glyphs. */
    text(x: number, y: number, s: string, size = 8, bold = false, align: Align = "left", gray = BLACK): number {
        const p = this.pt(x, y);
        return this.textOnPage(p.x, p.y, s, size, bold, align, gray);
    }

    textOnPage(x: number, y: number, s: string, size = 8, bold = false, align: Align = "left", gray = BLACK): number {
        const width = textWidthMm(s, size, bold);
        if (!s) return 0;
        const px = align === "center" ? x - width / 2 : align === "right" ? x - width : x;
        this.ops.push({ kind: "text", x: px, y, text: s, sizePt: size, bold, gray });
        return width;
    }
}

/** Wrapped paragraph; returns the y after the last line. */
function para(side: Side, x: number, y: number, text: string, width: number, size = 8, bold = false, gray = BLACK, onPage = false): number {
    const lead = size * 0.47;
    for (const ln of wrapText(text, width, size, bold)) {
        if (onPage) side.textOnPage(x, y, ln, size, bold, "left", gray);
        else side.text(x, y, ln, size, bold, "left", gray);
        y += lead;
    }
    return y;
}

function turnWords(axis: MirrorAxis): string {
    return axis === "x" ? "like a page of a book" : "like a notepad, over the top edge";
}

const fmt = (v: number, d = 2) => Math.abs(v).toFixed(d);

/** For example "backs moved 1.52 mm left and 1.00 mm down, turned 0.15 degrees anticlockwise". */
export function correctionSummary(c: Correction | null | undefined): string {
    if (!c || isZeroCorrection(c)) return "none";
    const parts: string[] = [];
    const x = c.shiftXmm === 0 ? "" : `${fmt(c.shiftXmm)} mm ${c.shiftXmm > 0 ? "right" : "left"}`;
    const y = c.shiftYmm === 0 ? "" : `${fmt(c.shiftYmm)} mm ${c.shiftYmm > 0 ? "down" : "up"}`;
    if (x || y) parts.push(`backs moved ${[x, y].filter(Boolean).join(" and ")}`);
    if (c.turnDeg !== 0) parts.push(`turned ${fmt(c.turnDeg)} degrees ${c.turnDeg > 0 ? "clockwise" : "anticlockwise"}`);
    if (c.sizeXpct !== 0 || c.sizeYpct !== 0) {
        const s = (v: number) => `${v >= 0 ? "+" : "-"}${fmt(v)}%`;
        parts.push(`size ${s(c.sizeXpct)} across and ${s(c.sizeYpct)} down`);
    }
    return parts.join(", ");
}

function rulerAcross(f: Side, x0: number, y0: number, rng = RULER_RANGE_MM): void {
    f.line(x0 - rng, y0, x0 + rng, y0, 0.15);
    const n = rng * 2;
    for (let i = -n; i <= n; i++) {
        const x = x0 + i / 2;
        if (i === 0) f.line(x, y0, x, y0 + 4.4, 0.3);
        else if (i % 4 === 0) f.line(x, y0, x, y0 + 3.4, 0.18);
        else if (i % 2 === 0) f.line(x, y0, x, y0 + 2.5, 0.15);
        else f.line(x, y0, x, y0 + 1.5, 0.12);
    }
    for (let v = -rng; v <= rng; v += 2) f.text(x0 + v, y0 - 1.1, String(Math.abs(v)), 7, v === 0, "center");
    f.text(x0 - rng - 1.5, y0 + 2.6, "left", 6, false, "right", GREY);
    f.text(x0 + rng + 1.5, y0 + 2.6, "right", 6, false, "left", GREY);
}

function rulerUpdown(f: Side, x0: number, y0: number, rng = RULER_RANGE_MM): void {
    f.line(x0, y0 - rng, x0, y0 + rng, 0.15);
    const n = rng * 2;
    for (let i = -n; i <= n; i++) {
        const y = y0 + i / 2;
        if (i === 0) f.line(x0, y, x0 + 4.4, y, 0.3);
        else if (i % 4 === 0) f.line(x0, y, x0 + 3.4, y, 0.18);
        else if (i % 2 === 0) f.line(x0, y, x0 + 2.5, y, 0.15);
        else f.line(x0, y, x0 + 1.5, y, 0.12);
    }
    for (let v = -rng; v <= rng; v += 2) f.text(x0 - 1.0, y0 + v + 0.75, String(Math.abs(v)), 6, v === 0, "right");
    f.text(x0 + 1.0, y0 - rng - 1.6, "up", 6, false, "center", GREY);
    f.text(x0 + 1.0, y0 + rng + 3.4, "down", 6, false, "center", GREY);
}

function pointerAcross(b: Side, x0: number, y0: number, letter: string): void {
    b.line(x0, y0 - 9, x0, y0 + 10.6, 0.35);
    b.poly([[x0, y0 + 10.4], [x0 - 1.7, y0 + 14], [x0 + 1.7, y0 + 14]]);
    b.circle(x0, y0 + 1.7, 0.75, 0.15);
    b.text(x0, y0 + 17.6, letter, 7, true, "center");
}

function pointerUpdown(b: Side, x0: number, y0: number, letter: string): void {
    b.line(x0 - 9, y0, x0 + 10.6, y0, 0.35);
    b.poly([[x0 + 10.4, y0], [x0 + 14, y0 - 1.7], [x0 + 14, y0 + 1.7]]);
    b.circle(x0 + 1.7, y0, 0.75, 0.15);
    b.text(x0 + 16.6, y0 + 1.0, letter, 7, true, "center");
}

function siteBadge(f: Side, x: number, y: number, letter: string): void {
    f.circle(x, y, 3.8, 0.3);
    f.text(x, y + 1.45, letter, 11, true, "center");
}

/** Pictogram of the turn: the front, a curved arrow, the back with TOP the right way up. */
function flipIcon(f: Side, x: number, y: number, axis: MirrorAxis): void {
    const sheet = (sx: number, sy: number, label: string, top: boolean) => {
        f.rrect(sx, sy, 8.5, 12, 0.7, 0.25);
        if (top) f.text(sx + 4.25, sy + 3.6, "TOP", 4.6, true, "center");
        else {
            f.line(sx + 2, sy + 3, sx + 6.5, sy + 3, 0.25, GREY);
            f.line(sx + 2, sy + 5, sx + 6.5, sy + 5, 0.25, GREY);
            f.line(sx + 2, sy + 7, sx + 5, sy + 7, 0.25, GREY);
        }
        f.text(sx + 4.25, sy + 15.2, label, 5, false, "center", GREY);
    };
    if (axis === "x") {
        sheet(x, y, "front", false);
        sheet(x + 15.5, y, "back", true);
        f.curve([x + 6.5, y - 0.8], [x + 9.5, y - 4.6], [x + 14.5, y - 4.6], [x + 17.6, y - 1.6], 0.3);
        f.poly([[x + 18.6, y - 0.4], [x + 16.2, y - 1.0], [x + 18.0, y - 2.8]]);
    } else {
        sheet(x, y, "front", false);
        sheet(x + 15.5, y, "back", true);
        const x0 = x + 4.25;
        const x1 = x + 15.5 + 4.25;
        f.curve([x0, y - 0.6], [x0, y - 6.8], [x1, y - 6.8], [x1, y - 2.4], 0.3);
        f.poly([[x1, y - 0.3], [x1 - 1.2, y - 2.7], [x1 + 1.2, y - 2.7]]);
        f.text(x + 12, y + 19.5, "over the top edge", 4.6, false, "center", GREY);
    }
}

/** Bank card outline, ISO/IEC 7810 ID-1: 85.60 x 53.98 mm, corner radius 3.18 mm. */
function id1Box(f: Side, x: number, y: number): void {
    f.rrect(x, y, 85.60, 53.98, 3.18, 0.25);
    f.text(x + 42.8, y + 25.0, "Bank card or ID card", 8, true, "center");
    f.text(x + 42.8, y + 29.5, "should cover this box exactly", 7.5, false, "center");
    f.text(x + 42.8, y + 47.5, "85.6 x 54.0 mm", 6.5, false, "center", GREY);
}

/** Graduated bar of 100 mm, or 4 in on inch paper; returns its length in mm. */
function lengthBar(f: Side, x: number, y: number, inch: boolean): number {
    const [L, label, step, n] = inch ? [101.6, "4 in (101.6 mm)", 25.4 / 4, 16] : [100.0, "100 mm (3.94 in)", 5.0, 20];
    f.line(x, y, x + L, y, 0.25);
    for (let i = 0; i <= n; i++) {
        const h = i % (inch ? 4 : 2) === 0 ? 3.0 : 1.6;
        f.line(x + i * step, y - h, x + i * step, y, i > 0 && i < n ? 0.15 : 0.3);
    }
    f.line(x, y - 4.5, x, y + 1.5, 0.3);
    f.line(x + L, y - 4.5, x + L, y + 1.5, 0.3);
    f.text(x + L / 2, y + 4.6, label, 7.5, true, "center");
    return L;
}

/** Space to write the readings, printer, paper and date; 67 mm wide, 45 mm when `narrow`. */
function writeInTable(f: Side, x: number, y: number, narrow = false): number {
    const label = narrow ? 7 : 9;
    const box = narrow ? 18 : 27;
    const step = box + 2;
    const end = narrow ? 45 : 67;
    f.text(x, y, "Your readings", 8, true);
    y += 3.0;
    let cx = x;
    for (const [name, w] of [["", label], ["across", step], ["up-down", step]] as const) {
        if (name) f.text(cx + 1.0, y + 3.4, name, 6.5, false, "left", GREY);
        cx += w;
    }
    y += 5.0;
    for (const letter of ["A", "B", "C"]) {
        f.text(x + 2.0, y + 5.0, letter, 8, true);
        cx = x + label;
        for (let i = 0; i < 2; i++) {
            f.rrect(cx, y, box, 7, 1.0, 0.15, GREY);
            cx += step;
        }
        y += 9;
    }
    f.text(x + label, y + 1.8, "For example: 2.5 left, 1 up, 0", 6, false, "left", GREY);
    y += 7.0;
    for (const lab of ["Printer", "Paper", "Date"]) {
        f.text(x, y, lab, 7, false, "left", GREY);
        f.line(x + 13, y + 0.6, x + end, y + 0.6, 0.12, LIGHT);
        y += 6.0;
    }
    return y;
}

/**
 * The scale drawn four times larger, with a grey band standing for the line that shows through
 * from the back. `wrapMm` wraps the caption.
 */
function readExample(f: Side, x0: number, y0: number, wrapMm?: number): number {
    const s = 4.0;
    f.text(x0, y0 - 10.5, "How to read a scale", 8.5, true, "center");
    f.line(x0 - 4 * s, y0, x0 + 4 * s, y0, 0.2);
    for (let i = -8; i <= 8; i++) {
        const x = x0 + (i / 2) * s;
        const h = i === 0 ? 4.4 : i % 4 === 0 ? 3.4 : i % 2 === 0 ? 2.5 : 1.5;
        f.line(x, y0, x, y0 + h * s * 0.55, i === 0 ? 0.3 : 0.2);
    }
    for (const v of [-4, -2, 0, 2, 4]) f.text(x0 + v * s, y0 - 1.6, String(Math.abs(v)), 9, v === 0, "center");
    const gx = x0 + 2.5 * s;
    f.line(gx, y0 - 0.2, gx, y0 + 11.0, 1.3, 0.6);
    f.poly([[gx, y0 + 10.2], [gx - 2.2, y0 + 14.4], [gx + 2.2, y0 + 14.4]], 0.6);
    f.text(x0 - 4 * s - 1.5, y0 + 3.4, "left", 6.5, false, "right", GREY);
    f.text(x0 + 4 * s + 1.5, y0 + 3.4, "right", 6.5, false, "left", GREY);
    const first = "The grey line from the back sits on the short mark after 2:";
    const second = "this scale reads 2.5 right.";
    let y = y0 + 19.5;
    const lines = wrapMm ? wrapText(first, wrapMm, 7.5) : [first];
    for (const ln of lines) {
        f.text(x0, y, ln, 7.5, false, "center");
        y += 3.8;
    }
    f.text(x0, y, second, 7.5, true, "center");
    return y;
}

export interface TestSheetOptions {
    widthMm: number;
    heightMm: number;
    flip: FlipEdge;
    /** Deliberate front-view shift of the whole back (see preShiftFor) */
    preShift?: { xMm: number; yMm: number } | null;
    /** Set when the sheet is printed again as the thick-card check */
    correction?: Correction | null;
}

export interface BuiltSheet {
    /** [front, back] */
    pages: [SheetPage, SheetPage];
    fileName: string;
    title: string;
    mirror: MirrorAxis;
}

export class SheetSizeError extends Error {
    readonly page: PageSize;
    constructor(page: PageSize) {
        super(`The calibration sheets need at least 201 x 279 mm (portrait) or 279 x 188 mm (landscape); this page is ${page.widthMm.toFixed(1)} x ${page.heightMm.toFixed(1)} mm.`);
        this.name = "SheetSizeError";
        this.page = page;
    }
}

function paperLabel(page: PageSize): { name: string; file: string; inch: boolean } {
    const info = paperInfo(page.widthMm, page.heightMm);
    if (info.name === "Custom") {
        const dims = `${Math.round(page.widthMm * 10) / 10}x${Math.round(page.heightMm * 10) / 10}mm`;
        return { name: `${dims.replace("x", " x ").replace("mm", " mm")}`, file: dims, inch: false };
    }
    return { name: info.landscape ? `${info.name} landscape` : info.name, file: info.landscape ? `${info.name}-landscape` : info.name, inch: info.inch };
}

/** The back page's transform: the front-view map conjugated by the flip's mirror. */
function backTransform(page: PageSize, axis: MirrorAxis, frontViewMap: Affine): Affine | null {
    const id = frontViewMap.every((v, i) => v === [1, 0, 0, 1, 0, 0][i]);
    if (id) return null;
    const s = mirrorMap(axis, page.widthMm, page.heightMm);
    return compose(s, compose(frontViewMap, s));
}

export function testSheetPages(opts: TestSheetOptions): BuiltSheet {
    const page = { widthMm: opts.widthMm, heightMm: opts.heightMm };
    if (!sheetsFitPage(page)) throw new SheetSizeError(page);
    const W = page.widthMm;
    const H = page.heightMm;
    const axis = mirrorAxisFor(opts.flip, W, H);
    const m = SHEET_MARGIN_MM;
    const paper = paperLabel(page);
    const landscape = W > H;
    const compact = H < 290;
    const flipName = opts.flip === "long" ? "long edge" : "short edge";
    const words = turnWords(axis);
    const sites = testSheetSites(page);
    const correction = opts.correction && !isZeroCorrection(opts.correction) ? opts.correction : null;
    const ps = opts.preShift && (opts.preShift.xMm || opts.preShift.yMm) ? opts.preShift : null;

    const f = new Side(W, H, null);
    f.text(m + 8, 19, "Two-sided test sheet", 15, true);
    f.text(m + 8, 25, `Deckcut  |  ${paper.name}  |  flip on the ${flipName}`, 8, false, "left", GREY);
    f.text(m + 8, 30, "Print it on both sides, at Actual size (100%), on your card paper.", 8);
    if (correction || ps) {
        const parts: string[] = [];
        if (correction) parts.push(correctionSummary(correction));
        if (ps) {
            const x = ps.xMm ? `${fmt(ps.xMm)} mm ${ps.xMm > 0 ? "right" : "left"}` : "";
            const y = ps.yMm ? `${fmt(ps.yMm)} mm ${ps.yMm > 0 ? "down" : "up"}` : "";
            parts.push(`back shifted ${[x, y].filter(Boolean).join(" and ")} on purpose`);
        }
        f.text(m + 8, 34.6, `Corrections in this sheet: ${parts.join("; ")}.`, 6.5, false, "left", GREY);
    }
    const tagW = 17;
    f.rrect(W - m - tagW, 13.2, tagW, 7.2, 1.2, 0.3);
    f.text(W - m - tagW / 2, 18.4, "FRONT", 9, true, "center");
    const ax = W - m - tagW / 2;
    f.poly([[ax, 22.6], [ax - 1.6, 25.4], [ax + 1.6, 25.4]]);
    f.line(ax, 25.2, ax, 28.0, 0.35);
    f.text(W - m, 31.6, "Manual two-sided: this edge goes in first", 5.8, false, "right", GREY);

    for (const s of sites) {
        siteBadge(f, s.badge.x, s.badge.y, s.site);
        rulerAcross(f, s.across.x, s.across.y);
        rulerUpdown(f, s.updown.x, s.updown.y);
    }

    const sizeText = "Lay a bank card or ID card on the box: it should cover it exactly. If the box is smaller or bigger, the print was scaled. Print again at Actual size (100%), not Fit to page.";
    const read1 = "Hold the sheet against a lamp or a window, this side facing you. On each scale in A, B and C a dark line from the back shows through.";
    const read2 = "Write down the number it sits on and its side: left, right, up or down.";
    const read3 = "Thick card? Push a pin through the small circles on the back, then read where each hole is.";
    const read4 = "Enter the six readings in Deckcut.";
    const backText = `Turn the sheet over ${words}. TOP should be at the top, the right way up. If it is upside down, tell Deckcut.`;

    const steps23 = (colX: number, colW: number, y2: number, iconBeside: boolean) => {
        f.text(colX, y2, "2   Read the scales", 9.5, true);
        let yy = para(f, colX + 6.5, y2 + 5.2, read1, colW - 6.5);
        yy = para(f, colX + 6.5, yy + 1.4, read2, colW - 6.5);
        yy = para(f, colX + 6.5, yy + 1.4, read3, colW - 6.5);
        yy = para(f, colX + 6.5, yy + 1.4, read4, colW - 6.5, 8, true);
        const y3 = yy + 6;
        f.text(colX, y3, "3   Check the back", 9.5, true);
        const yb = para(f, colX + 6.5, y3 + 5.2, backText, colW - 6.5);
        if (iconBeside) flipIcon(f, colX + colW + 4, y3 - 1.0, axis);
        else flipIcon(f, colX + 6.5, yb + 4.0, axis);
        return yb;
    };

    if (!landscape) {
        readExample(f, W / 2, compact ? 71.0 : 74.0);
        const colX = m + 8;
        const colW = 72;
        const rightX = W - m - 85.6 - 4;
        const y = compact ? 106.0 : 113.0;
        f.text(colX, y, "1   Check the size", 9.5, true);
        para(f, colX + 6.5, y + 5.2, sizeText, colW - 6.5);
        id1Box(f, rightX, y - 4.0);
        const L = paper.inch ? 101.6 : 100.0;
        const barX = rightX + 85.6 - L;
        const barY = y + 63.5;
        lengthBar(f, barX, barY, paper.inch);
        f.text(barX + L, barY + 9.6, "No card at hand? Check this bar with a ruler.", 6.5, false, "right", GREY);
        steps23(colX, colW, y + 25, compact);
        writeInTable(f, W - m - 4 - 67, H - m - 70);
    } else {
        // A and C take the left edge and B the right one, so the content runs in columns between them
        const colX = m + 50;
        const colW = 66;
        const boxX = colX + colW + 4;
        readExample(f, boxX + 42.8, 52, 72);
        const y = 40;
        f.text(colX, y, "1   Check the size", 9.5, true);
        para(f, colX + 6.5, y + 5.2, sizeText, colW - 6.5);
        const boxY = 88;
        id1Box(f, boxX, boxY);
        const barY = boxY + 67.5;
        lengthBar(f, boxX, barY, paper.inch);
        f.text(boxX, barY + 9.6, "No card at hand? Check this bar with a ruler.", 6.5, false, "left", GREY);
        steps23(colX, colW, y + 25, false);
        writeInTable(f, W - m - 45, boxY, true);
    }

    f.text(W / 2, H - 6.5, "deckcut  |  test sheet  |  front", 6, false, "center", LIGHT);

    const b = new Side(W, H, axis);
    for (const s of sites) {
        pointerAcross(b, s.across.x, s.across.y, s.site);
        pointerUpdown(b, s.updown.x, s.updown.y, s.site);
    }
    const cxb = W / 2;
    // Outlined, not filled, to save ink
    b.outlineOnPage([[cxb, 13.5], [cxb - 6, 21.5], [cxb - 2.2, 21.5], [cxb - 2.2, 29], [cxb + 2.2, 29], [cxb + 2.2, 21.5], [cxb + 6, 21.5]], 0.6);
    b.textOnPage(cxb, 39.5, "TOP", 22, true, "center");
    let yy = 44.5;
    for (const ln of wrapText(`This side should be the right way up when you turn the sheet over ${words}.`, 74, 7.5)) {
        b.textOnPage(cxb, yy, ln, 7.5, false, "center");
        yy += 3.6;
    }
    // The pin instructions sit behind an empty part of the front, clear of the back's TOP
    const fx = landscape ? m + 50 + 33 : 90.0;
    const fy = landscape ? H - 30 : H - 70.0;
    const anchor = b.pt(fx, fy);
    const pinLines = wrapText("Push a pin straight through each small circle on this side. Then turn the sheet over and read where each hole is on the scales.", 58, 7.5);
    yy = anchor.y - (pinLines.length * 3.6 + 4.8) / 2 + 2;
    b.textOnPage(anchor.x, yy, "Thick card: pin method", 8.5, true, "center");
    yy += 4.8;
    for (const ln of pinLines) {
        b.textOnPage(anchor.x, yy, ln, 7.5, false, "center");
        yy += 3.6;
    }
    b.textOnPage(W / 2, H - 6.5, "deckcut  |  test sheet  |  back", 6, false, "center", LIGHT);

    const map = testSheetMap(page, { correction, preShift: ps });
    const suffix = ps ? "-shifted" : correction ? "-corrected" : "";
    return {
        pages: [
            { widthMm: W, heightMm: H, side: "front", transform: null, ops: f.ops },
            { widthMm: W, heightMm: H, side: "back", transform: backTransform(page, axis, map), ops: b.ops },
        ],
        fileName: `deckcut-test-sheet-${paper.file}-${opts.flip}-edge${suffix}.pdf`,
        title: `Deckcut two-sided test sheet, ${paper.name}, ${flipName}`,
        mirror: axis,
    };
}

function combAcross(f: Side, b: Side, x0: number, y0: number): void {
    for (let k = -COMB_PAIRS; k <= COMB_PAIRS; k++) {
        const fx = x0 + COMB_PITCH_MM * k;
        const bx = x0 + (COMB_PITCH_MM - COMB_STEP_MM) * k;
        const hf = k === 0 ? 5.2 : 3.6;
        f.line(fx, y0 - hf, fx, y0 - 0.15, k === 0 ? 0.3 : 0.2);
        b.line(bx, y0 + 0.15, bx, y0 + hf, k === 0 ? 0.4 : 0.3);
        f.text(fx, y0 - hf - 1.2, String(Math.abs(k)), 6.5, k === 0, "center");
    }
    const span = COMB_PITCH_MM * COMB_PAIRS;
    f.text(x0 - span - 2.0, y0 - 1.0, "left", 6, false, "right", GREY);
    f.text(x0 + span + 2.0, y0 - 1.0, "right", 6, false, "left", GREY);
}

function combUpdown(f: Side, b: Side, x0: number, y0: number): void {
    for (let k = -COMB_PAIRS; k <= COMB_PAIRS; k++) {
        const fy = y0 + COMB_PITCH_MM * k;
        const by = y0 + (COMB_PITCH_MM - COMB_STEP_MM) * k;
        const hf = k === 0 ? 5.2 : 3.6;
        f.line(x0 - hf, fy, x0 - 0.15, fy, k === 0 ? 0.3 : 0.2);
        b.line(x0 + 0.15, by, x0 + hf, by, k === 0 ? 0.4 : 0.3);
        f.text(x0 - hf - 1.0, fy + 0.8, String(Math.abs(k)), 6.5, k === 0, "right");
    }
    const span = COMB_PITCH_MM * COMB_PAIRS;
    f.text(x0 - 2.0, y0 - span - 2.0, "up", 6, false, "center", GREY);
    f.text(x0 - 2.0, y0 + span + 4.0, "down", 6, false, "center", GREY);
}

export interface CheckSheetOptions {
    widthMm: number;
    heightMm: number;
    flip: FlipEdge;
    correction: Correction;
    /** Which check sheet this is, from 1 (printed as "Try n of 3") */
    attempt?: number;
}

/** Index of the frame that holds each text. */
export interface CheckSheetRoles {
    frontTag: number;
    /** Instructions; its cross sits 22 mm lower */
    text: number;
    /** The correction note */
    note: number;
    /** Frame holding the back's TOP marker, seen from the front */
    backTop: number;
    /** Column of the TOP marker in the back's own coordinates */
    backTopCol: number;
}

export function checkSheetRoles(cols: number, rows: number, axis: MirrorAxis): CheckSheetRoles {
    const at = (r: number, c: number) => r * cols + c;
    const midC = Math.floor((cols - 1) / 2);
    const A = 0;
    const B = cols - 1;
    const C = (rows - 1) * cols;
    const frontTag = at(0, midC);
    const backTop = axis === "x" ? at(0, cols - 1 - midC) : at(rows - 1, midC);
    const centre = { r: rows / 2, c: cols / 2 };
    const dist = (i: number) => {
        const r = Math.floor(i / cols) + 0.5;
        const c = (i % cols) + 0.5;
        return (r - centre.r) ** 2 + (c - centre.c) ** 2;
    };
    const all = Array.from({ length: cols * rows }, (_, i) => i);
    const byDistance = (from: (i: number) => number) => (x: number, y: number) => from(x) - from(y) || x - y;
    const text = all.filter((i) => ![A, B, C, frontTag, backTop].includes(i)).sort(byDistance(dist))[0];
    const tr = Math.floor(text / cols);
    const tc = text % cols;
    const below = tr + 1 < rows ? at(tr + 1, tc) : -1;
    let note = below;
    if (note < 0 || [A, B, C].includes(note)) {
        const d = (i: number) => (Math.floor(i / cols) - tr) ** 2 + ((i % cols) - tc) ** 2;
        note = all.filter((i) => ![A, B, C, frontTag, text].includes(i)).sort(byDistance(d))[0];
    }
    return { frontTag, text, note, backTop, backTopCol: midC };
}

export function checkSheetPages(opts: CheckSheetOptions): BuiltSheet {
    const page = { widthMm: opts.widthMm, heightMm: opts.heightMm };
    if (!sheetsFitPage(page)) throw new SheetSizeError(page);
    const grid = checkSheetGrid(page)!;
    const W = page.widthMm;
    const H = page.heightMm;
    const axis = mirrorAxisFor(opts.flip, W, H);
    const cw = CHECK_CARD_W;
    const ch = CHECK_CARD_H;
    const paper = paperLabel(page);
    const words = turnWords(axis);
    const roles = checkSheetRoles(grid.cols, grid.rows, axis);
    const f = new Side(W, H, null);
    const b = new Side(W, H, axis);

    grid.cards.forEach((card, i) => {
        const { x, y } = card;
        f.rrect(x, y, cw, ch, 3.0, 0.15);
        b.rrect(x + 2.0, y + 2.0, cw - 4, ch - 4, 1.6, 0.3);
        const cx = x + cw / 2;
        const cy = y + ch / 2 + (i === roles.text ? 22 : 0);
        f.line(cx - 4, cy, cx + 4, cy, 0.15);
        f.line(cx, cy - 4, cx, cy + 4, 0.15);
        b.circle(cx, cy, 2.0, 0.3);
    });

    const combs = checkCombSites(page);
    for (const s of combs) {
        if (s.axis === "across") combAcross(f, b, s.x, s.y);
        else combUpdown(f, b, s.x, s.y);
    }
    const badge = (i: number, letter: string, pos: "tl" | "tr" | "bl") => {
        const { x, y } = grid.cards[i];
        const lx = pos !== "tr" ? x + 6.5 : x + cw - 6.5;
        const ly = pos !== "bl" ? y + 7.0 : y + ch - 7.5;
        siteBadge(f, lx, ly, letter);
    };
    badge(grid.A, "A", "tl");
    badge(grid.B, "B", "tr");
    badge(grid.C, "C", "bl");

    const t = grid.cards[roles.text];
    const tx = t.x + cw / 2;
    f.text(tx, t.y + 11, "Check sheet", 12, true, "center");
    f.text(tx, t.y + 15.5, `${paper.name}  |  flip on the ${opts.flip} edge`, 7, false, "center", GREY);
    let yy = t.y + 22;
    const block = (text: string) => {
        for (const ln of wrapText(text, 52, 7.5)) {
            f.text(tx, yy, ln, 7.5, false, "center");
            yy += 3.6;
        }
    };
    block("Hold it against a lamp, this side facing you.");
    yy += 1.2;
    block("In every card the cross should sit in the middle of the circle, and the inner frame evenly inside the outer one.");
    yy += 1.2;
    block("In A, B and C find the pair of lines that meet in one straight line. If it is 0 everywhere, you are done.");

    const n = grid.cards[roles.note];
    yy = n.y + 12;
    for (const ln of wrapText(`Corrections in this sheet: ${correctionSummary(opts.correction)}.`, 50, 6.5)) {
        f.text(n.x + cw / 2, yy, ln, 6.5, false, "center", GREY);
        yy += 3.2;
    }
    if (opts.attempt && opts.attempt > 0) f.text(n.x + cw / 2, yy + 1.0, `Try ${opts.attempt} of 3`, 6.5, false, "center", GREY);

    const tag = grid.cards[roles.frontTag];
    f.text(tag.x + cw / 2, tag.y + 12, "FRONT", 9, true, "center");

    const cxb = grid.gx + (roles.backTopCol + 0.5) * cw;
    const topY = grid.gy + 10;
    b.fillOnPage([[cxb, topY], [cxb - 4.5, topY + 6], [cxb - 1.6, topY + 6], [cxb - 1.6, topY + 11], [cxb + 1.6, topY + 11], [cxb + 1.6, topY + 6], [cxb + 4.5, topY + 6]]);
    b.textOnPage(cxb, topY + 18, "TOP", 14, true, "center");
    wrapText(`Back of the check sheet. Right way up when turned ${words}.`, 50, 6.5).forEach((ln, i) => {
        b.textOnPage(cxb, topY + 23 + i * 3.2, ln, 6.5, false, "center", GREY);
    });
    f.text(W / 2, H - 3.2, "deckcut  |  check sheet  |  front", 5.5, false, "center", LIGHT);
    b.textOnPage(W / 2, H - 3.2, "deckcut  |  check sheet  |  back", 5.5, false, "center", LIGHT);

    const tries = opts.attempt && opts.attempt > 1 ? `-try${opts.attempt}` : "";
    return {
        pages: [
            { widthMm: W, heightMm: H, side: "front", transform: null, ops: f.ops },
            { widthMm: W, heightMm: H, side: "back", transform: backTransform(page, axis, correctionMatrix(opts.correction, page)), ops: b.ops },
        ],
        fileName: `deckcut-check-sheet-${paper.file}-${opts.flip}-edge${tries}.pdf`,
        title: `Deckcut two-sided check sheet, ${paper.name}, ${opts.flip} edge`,
        mirror: axis,
    };
}

export interface SheetFile extends BuiltSheet {
    bytes: Uint8Array;
    blob: Blob;
}

async function finish(built: BuiltSheet): Promise<SheetFile> {
    const bytes = await sheetPdfBytes(built.pages, built.title);
    return { ...built, bytes, blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" }) };
}

export async function buildTestSheet(opts: TestSheetOptions): Promise<SheetFile> {
    return finish(testSheetPages(opts));
}

export async function buildCheckSheet(opts: CheckSheetOptions): Promise<SheetFile> {
    return finish(checkSheetPages(opts));
}
