/**
 * Draw list of the printed calibration sheets, rendered both to PDF and to SVG so screen and paper match.
 * Page millimetres, origin top-left, y down. Colours are grey levels (0 black, 1 white).
 * Text is anchored at the left end of its baseline.
 */
import type { PathSeg } from "../pdf/pageLayout";
import { PdfWriter, deflate, pdfNum, pdfString } from "../pdf/pdfWriter";
import type { Affine } from "./geometry";

export const PT_TO_MM = 25.4 / 72;
export const MM_TO_PT = 72 / 25.4;

export const BLACK = 0;
export const GREY = 0.42;
export const LIGHT = 0.62;

export interface Stroke {
    gray: number;
    widthMm: number;
    /** 0 butt, 1 round, 2 square */
    cap?: 0 | 1 | 2;
    /** 0 miter, 1 round, 2 bevel */
    join?: 0 | 1 | 2;
}

export type DrawOp =
    | { kind: "path"; segs: PathSeg[]; stroke?: Stroke; fill?: number }
    | { kind: "text"; x: number; y: number; text: string; sizePt: number; bold: boolean; gray: number };

/** One printed side. `transform` applies to every op (a back page's correction). */
export interface SheetPage {
    widthMm: number;
    heightMm: number;
    side: "front" | "back";
    transform: Affine | null;
    ops: DrawOp[];
}

// Helvetica and Helvetica-Bold widths from the standard AFM files: 1/1000 em, characters 32..126
const HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const HEBO = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];

export function textWidthMm(text: string, sizePt: number, bold = false): number {
    const table = bold ? HEBO : HELV;
    let w = 0;
    for (const ch of text) {
        const c = ch.codePointAt(0) ?? 63;
        w += c >= 32 && c <= 126 ? table[c - 32] : table[63 - 32];
    }
    return (w / 1000) * sizePt * PT_TO_MM;
}

export function wrapText(text: string, widthMm: number, sizePt: number, bold = false): string[] {
    const lines: string[] = [];
    let cur = "";
    for (const word of text.split(/\s+/).filter(Boolean)) {
        const trial = cur ? `${cur} ${word}` : word;
        if (textWidthMm(trial, sizePt, bold) <= widthMm) cur = trial;
        else {
            lines.push(cur);
            cur = word;
        }
    }
    if (cur) lines.push(cur);
    return lines;
}

const m6 = (m: Affine) => m.map((v) => pdfNum(v, 6)).join(" ");

function segOps(segs: PathSeg[]): string {
    const out: string[] = [];
    for (const s of segs) {
        if (s.op === "M") out.push(`${pdfNum(s.x)} ${pdfNum(s.y)} m`);
        else if (s.op === "L") out.push(`${pdfNum(s.x)} ${pdfNum(s.y)} l`);
        else if (s.op === "C") out.push(`${pdfNum(s.x1)} ${pdfNum(s.y1)} ${pdfNum(s.x2)} ${pdfNum(s.y2)} ${pdfNum(s.x)} ${pdfNum(s.y)} c`);
        else out.push("h");
    }
    return out.join(" ");
}

/** Content stream of a sheet page; expects fonts /F1 (Helvetica) and /F2 (Helvetica-Bold). */
export function sheetPageContent(page: SheetPage): string {
    const k = MM_TO_PT;
    const ops: string[] = ["q", `${pdfNum(k, 8)} 0 0 ${pdfNum(-k, 8)} 0 ${pdfNum(page.heightMm * k, 6)} cm`];
    if (page.transform) ops.push(`${m6(page.transform)} cm`);
    for (const op of page.ops) {
        if (op.kind === "path") {
            const parts: string[] = [];
            if (op.fill !== undefined) parts.push(`${pdfNum(op.fill)} g`);
            if (op.stroke) {
                const s = op.stroke;
                parts.push(`${pdfNum(s.gray)} G ${pdfNum(s.widthMm, 5)} w ${s.cap ?? 0} J ${s.join ?? 0} j`);
            }
            parts.push(segOps(op.segs));
            parts.push(op.fill !== undefined && op.stroke ? "B" : op.fill !== undefined ? "f" : "S");
            ops.push(parts.join(" "));
        } else {
            const size = op.sizePt * PT_TO_MM;
            ops.push(`BT /${op.bold ? "F2" : "F1"} ${pdfNum(size, 5)} Tf ${pdfNum(op.gray)} g 1 0 0 -1 ${pdfNum(op.x)} ${pdfNum(op.y)} Tm ${pdfString(op.text)} Tj ET`);
        }
    }
    ops.push("Q");
    return `${ops.join("\n")}\n`;
}

export async function sheetPdfBytes(pages: SheetPage[], title: string): Promise<Uint8Array> {
    const chunks: Uint8Array[] = [];
    const writer = new PdfWriter({ write: async (c) => { chunks.push(c); } }, { title });
    const fonts = new Map([["F1", await writer.standardFont("Helvetica")], ["F2", await writer.standardFont("Helvetica-Bold")]]);
    const encoder = new TextEncoder();
    const canDeflate = typeof CompressionStream !== "undefined";
    for (const page of pages) {
        const raw = encoder.encode(sheetPageContent(page));
        const content = canDeflate ? await deflate(raw) : raw;
        await writer.addPage({
            widthPt: page.widthMm * MM_TO_PT,
            heightPt: page.heightMm * MM_TO_PT,
            content,
            contentFlate: canDeflate,
            images: new Map(),
            fonts,
        });
    }
    await writer.finish();
    const total = chunks.reduce((n, c) => n + c.byteLength, 0);
    const out = new Uint8Array(total);
    let at = 0;
    for (const c of chunks) {
        out.set(c, at);
        at += c.byteLength;
    }
    return out;
}

const num = (v: number) => pdfNum(v, 4);
const grayCss = (g: number) => {
    const v = Math.round(Math.max(0, Math.min(1, g)) * 255);
    return `rgb(${v},${v},${v})`;
};
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function segD(segs: PathSeg[]): string {
    return segs.map((s) => {
        if (s.op === "M") return `M${num(s.x)} ${num(s.y)}`;
        if (s.op === "L") return `L${num(s.x)} ${num(s.y)}`;
        if (s.op === "C") return `C${num(s.x1)} ${num(s.y1)} ${num(s.x2)} ${num(s.y2)} ${num(s.x)} ${num(s.y)}`;
        return "Z";
    }).join("");
}

const CAPS = ["butt", "round", "square"] as const;
const JOINS = ["miter", "round", "bevel"] as const;

/** SVG markup of a sheet page, sized in mm. `title` is its accessible name; without it the drawing is aria-hidden. */
export function sheetPageToSvg(page: SheetPage, opts: { title?: string; background?: boolean } = {}): string {
    const parts: string[] = [];
    const a11y = opts.title ? ` role="img" aria-label="${esc(opts.title)}"` : ` aria-hidden="true"`;
    parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${num(page.widthMm)} ${num(page.heightMm)}" width="${num(page.widthMm)}mm" height="${num(page.heightMm)}mm"${a11y}>`);
    if (opts.background !== false) parts.push(`<rect width="${num(page.widthMm)}" height="${num(page.heightMm)}" fill="#fff"/>`);
    parts.push(page.transform ? `<g transform="matrix(${page.transform.map((v) => pdfNum(v, 6)).join(" ")})">` : "<g>");
    for (const op of page.ops) {
        if (op.kind === "path") {
            const fill = op.fill !== undefined ? grayCss(op.fill) : "none";
            const stroke = op.stroke
                ? ` stroke="${grayCss(op.stroke.gray)}" stroke-width="${pdfNum(op.stroke.widthMm, 5)}" stroke-linecap="${CAPS[op.stroke.cap ?? 0]}" stroke-linejoin="${JOINS[op.stroke.join ?? 0]}"`
                : "";
            parts.push(`<path d="${segD(op.segs)}" fill="${fill}"${stroke}/>`);
        } else {
            const weight = op.bold ? ` font-weight="bold"` : "";
            parts.push(`<text x="${num(op.x)}" y="${num(op.y)}" font-family="Helvetica, Arial, sans-serif" font-size="${pdfNum(op.sizePt * PT_TO_MM, 4)}"${weight} fill="${grayCss(op.gray)}">${esc(op.text)}</text>`);
        }
    }
    parts.push("</g></svg>");
    return parts.join("");
}
