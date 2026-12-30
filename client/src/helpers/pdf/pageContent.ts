/**
 * Turns one planned page into PDF content-stream operators. The first matrix maps the layout's
 * millimetres (y down) onto PDF points, so all coordinates here are the layout's own. A back
 * page's correction follows as a second matrix and moves everything on the page.
 */
import { multiply, type GuideMark, type Matrix, type PageLabel, type PathSeg, type PlannedPage, type PlannedSlot, type Rect } from "./pageLayout";
import { cutWhereClear, isClearAt, outsideBoxes, type ClearAreas, type Point } from "../clearAreas";
import { pdfNum, pdfString } from "./pdfWriter";
import { cutAtWord } from "../cutText";

export const PT_PER_MM = 72 / 25.4;

export type SlotPaint =
    /** `clear`: the picture's clear areas, in its own orientation */
    | { kind: "image"; name: string; clear?: ClearAreas }
    /** A card without a picture: its name, and the reason */
    | { kind: "placeholder"; label: string; why: string }
    | { kind: "none" };

export function hexToRgb01(hex: string): [number, number, number] {
    const clean = (hex || "#000000").replace("#", "");
    const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean.padEnd(6, "0");
    const v = (i: number) => {
        const n = parseInt(full.slice(i, i + 2), 16);
        return Number.isFinite(n) ? n / 255 : 0;
    };
    return [v(0), v(2), v(4)];
}

const m6 = (m: Matrix) => m.map((v) => pdfNum(v, 6)).join(" ");

function rects(list: Rect[]): string {
    return list.map((r) => `${pdfNum(r.x)} ${pdfNum(r.y)} ${pdfNum(r.w)} ${pdfNum(r.h)} re`).join("\n");
}

export function pathOps(path: PathSeg[]): string {
    const out: string[] = [];
    for (const s of path) {
        switch (s.op) {
            case "M": out.push(`${pdfNum(s.x)} ${pdfNum(s.y)} m`); break;
            case "L": out.push(`${pdfNum(s.x)} ${pdfNum(s.y)} l`); break;
            case "C": out.push(`${pdfNum(s.x1)} ${pdfNum(s.y1)} ${pdfNum(s.x2)} ${pdfNum(s.y2)} ${pdfNum(s.x)} ${pdfNum(s.y)} c`); break;
            case "Z": out.push("h"); break;
        }
    }
    return out.join("\n");
}

/** Flattens a path to polylines, 16 segments per curve. */
function pathLines(path: PathSeg[]): Point[][] {
    const lines: Point[][] = [];
    let line: Point[] = [];
    for (const s of path) {
        if (s.op === "M") lines.push(line = [[s.x, s.y]]);
        else if (s.op === "L") line.push([s.x, s.y]);
        else if (s.op === "Z") line.push(line[0]);
        else {
            const [x0, y0] = line[line.length - 1];
            for (let i = 1; i <= 16; i++) {
                const t = i / 16, u = 1 - t;
                const along = (a: number, b: number, c: number, d: number) => u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
                line.push([along(x0, s.x1, s.x2, s.x), along(y0, s.y1, s.y2, s.y)]);
            }
        }
    }
    return lines;
}

/** Sampling step along a guide when testing it against clear areas */
const GUIDE_STEP_MM = 0.1;

/** A slot's guide without the parts over clear areas of its picture. */
function guidePath(guide: GuideMark, slot: PlannedSlot, clear: ClearAreas | undefined): PathSeg[] {
    if (!clear) return guide.path;
    const { trim, imageBox } = slot;
    const face = { x: imageBox.x - trim.x, y: imageBox.y - trim.y, w: imageBox.w, h: imageBox.h };
    // The guide does not turn with the picture
    const isClear = (x: number, y: number) => slot.turned ? isClearAt(clear, face, trim.w - x, trim.h - y) : isClearAt(clear, face, x, y);
    const left = cutWhereClear(pathLines(guide.path), isClear, GUIDE_STEP_MM);
    return left ? left.flatMap((line) => line.map(([x, y], i): PathSeg => ({ op: i === 0 ? "M" : "L", x, y }))) : guide.path;
}

/** Cut lines run under the cards, so they are cut out where a picture with clear areas would show them. */
function visibleCutLines(page: PlannedPage, paints: Map<PlannedSlot, SlotPaint>): Rect[] {
    const boxes: Rect[] = [];
    for (const [slot, paint] of paints) {
        if (paint.kind !== "image" || !paint.clear) continue;
        const box = slot.imageClip ?? slot.imageBox;
        boxes.push({ ...box, x: box.x + slot.offset.x, y: box.y + slot.offset.y });
    }
    return outsideBoxes(page.cutLines, boxes);
}

function isIdentity(m: Matrix): boolean {
    return m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0;
}

/** Approximate Helvetica advance widths (per em) for centring short labels. */
function textWidthEm(text: string): number {
    let w = 0;
    for (const ch of text) {
        if (ch === " ") w += 0.278;
        else if (/[il.,:;'|!]/.test(ch)) w += 0.25;
        else if (ch === "…") w += 1;
        else if (/[A-Z0-9]/.test(ch)) w += /[MW]/.test(ch) ? 0.85 : 0.68;
        else if (/[mw]/.test(ch)) w += 0.8;
        else w += 0.53;
    }
    return w;
}

function wrapped(text: string, widthEm: number): string[] {
    const lines: string[] = [];
    for (const word of text.split(/\s+/).filter(Boolean)) {
        const longer = lines.length > 0 ? `${lines[lines.length - 1]} ${word}` : word;
        if (lines.length > 0 && textWidthEm(longer) <= widthEm) lines[lines.length - 1] = longer;
        else lines.push(word);
    }
    return lines;
}

function onOneLine(name: string, widthEm: number): string {
    let shown = name;
    for (let most = name.length; most > 1 && textWidthEm(shown) > widthEm; most--) shown = cutAtWord(name, most);
    return shown;
}

function placeholderOps(slot: PlannedSlot, label: string, why: string, font: string): string {
    const t = slot.trim;
    const box = slot.imageBox;
    const ops: string[] = [];
    ops.push("1 1 1 rg", rects([box]), "f");
    ops.push("0.86 0.15 0.15 RG 0.5 w 0 j", rects([{ x: t.x + 1.5, y: t.y + 1.5, w: t.w - 3, h: t.h - 3 }]), "S");
    // Text sizes are for a 63 mm card and shrink on a narrower one
    const scale = Math.min(1, t.w / 63), room = t.w - 6 * scale;
    const whySize = 3.6 * scale, nameSize = 2.8 * scale;
    const lines = wrapped(why, room / whySize).map((text) => ({ text, size: whySize }));
    let y = t.y + t.h / 2 - scale - (lines.length - 1) * whySize * 0.75;
    if (label) lines.push({ text: onOneLine(label, room / nameSize), size: nameSize });
    ops.push("0.86 0.15 0.15 rg");
    for (const line of lines) {
        const x = t.x + (t.w - textWidthEm(line.text) * line.size) / 2;
        // Page space is y down, so the text matrix flips the glyphs back
        ops.push(`BT /${font} ${pdfNum(line.size)} Tf 1 0 0 -1 ${pdfNum(x)} ${pdfNum(y)} Tm ${pdfString(line.text)} Tj ET`);
        y += line.size * 1.5;
    }
    return ops.join("\n");
}

function labelMatrix(l: PageLabel): string {
    const x = pdfNum(l.x);
    const y = pdfNum(l.y);
    if (l.rotateDeg === -90) return `0 -1 -1 0 ${x} ${y}`;
    if (l.rotateDeg === 90) return `0 1 1 0 ${x} ${y}`;
    return `1 0 0 -1 ${x} ${y}`;
}

/** 180-degree turn about the slot's trim centre. */
export function turnAboutTrim(slot: Pick<PlannedSlot, "trim">): Matrix {
    const cx = slot.trim.x + slot.trim.w / 2;
    const cy = slot.trim.y + slot.trim.h / 2;
    return [-1, 0, 0, -1, 2 * cx, 2 * cy];
}

/** Maps the image's unit square (PDF image space, top row at v = 1) to its box, before the hand offsets. */
function facePlacement(slot: Pick<PlannedSlot, "imageBox" | "trim" | "turned">): Matrix {
    const b = slot.imageBox;
    const place: Matrix = [b.w, 0, 0, -b.h, b.x, b.y + b.h];
    return slot.turned ? multiply(turnAboutTrim(slot), place) : place;
}

/** The image's unit square to page millimetres, hand offsets included; the page transform is applied separately. */
export function slotFaceMatrix(slot: Pick<PlannedSlot, "imageBox" | "trim" | "turned" | "transform">): Matrix {
    const place = facePlacement(slot);
    return isIdentity(slot.transform) ? place : multiply(slot.transform, place);
}

export function pageNeedsFont(page: PlannedPage, hasPlaceholder: boolean): boolean {
    return hasPlaceholder || (page.labels?.length ?? 0) > 0;
}

/** `fontName` is the resource name of Helvetica, needed when pageNeedsFont. */
export function buildPageContent(page: PlannedPage, paintFor: (slot: PlannedSlot) => SlotPaint, fontName = "F1"): string {
    const ops: string[] = [];
    const k = PT_PER_MM;
    ops.push("q", `${pdfNum(k, 8)} 0 0 ${pdfNum(-k, 8)} 0 ${pdfNum(page.heightMm * k, 6)} cm`);
    if (page.transform && !isIdentity(page.transform)) ops.push(`${m6(page.transform)} cm`);

    const paints = new Map(page.slots.filter((slot) => !slot.blank).map((slot) => [slot, paintFor(slot)]));
    const cutLines = visibleCutLines(page, paints);
    if (cutLines.length > 0) {
        const [r, g, b] = hexToRgb01(page.cutLineColor);
        ops.push(`${pdfNum(r)} ${pdfNum(g)} ${pdfNum(b)} rg`, rects(cutLines), "f");
    }

    for (const [slot, paint] of paints) {
        const transformed = !isIdentity(slot.transform);
        if (paint.kind === "image") {
            if (slot.imageClip) {
                // The clip moves with the hand offsets but does not turn with the face
                ops.push("q");
                if (transformed) ops.push(`${m6(slot.transform)} cm`);
                ops.push(`${rects([slot.imageClip])} W n`, `${m6(facePlacement(slot))} cm`, `/${paint.name} Do`, "Q");
            } else {
                ops.push("q", `${m6(slotFaceMatrix(slot))} cm`, `/${paint.name} Do`, "Q");
            }
        } else if (paint.kind === "placeholder") {
            ops.push("q");
            if (transformed) ops.push(`${m6(slot.transform)} cm`);
            if (slot.turned) ops.push(`${m6(turnAboutTrim(slot))} cm`);
            ops.push(placeholderOps(slot, paint.label, paint.why, fontName), "Q");
        }
        const guide = slot.guide;
        const path = guide ? guidePath(guide, slot, paint.kind === "image" ? paint.clear : undefined) : [];
        if (guide && path.length > 0) {
            const [r, g, b] = hexToRgb01(guide.color);
            const local: Matrix = [1, 0, 0, 1, slot.trim.x, slot.trim.y];
            const m = transformed ? multiply(slot.transform, local) : local;
            ops.push(
                "q",
                `${m6(m)} cm`,
                `${rects([guide.clip])} W n`,
                `${pdfNum(r)} ${pdfNum(g)} ${pdfNum(b)} RG ${pdfNum(guide.widthMm, 5)} w 1 J 0 j 10 M`,
                pathOps(path),
                "S",
                "Q",
            );
        }
    }

    if (page.registrationMarks.length > 0) {
        ops.push("0 0 0 rg", rects(page.registrationMarks), "f");
    }

    for (const l of page.labels ?? []) {
        const size = l.sizePt * (25.4 / 72);
        ops.push(`BT /${fontName} ${pdfNum(size, 5)} Tf ${pdfNum(l.gray)} g ${labelMatrix(l)} Tm ${pdfString(l.text)} Tj ET`);
    }
    ops.push("Q");
    return ops.join("\n") + "\n";
}
