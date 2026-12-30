/**
 * Back pages: backs only, and two-sided printing. Separate from pageLayout.ts so that screens
 * using the plain page plan do not load the calibration maths.
 */
import type { CardOption } from "../../../../shared/types";
import {
    DEFAULT_TWO_SIDED, blankBackFor, buildCardGuide, buildSections, cutLineRects, frontSection, grow, imageBleedMm,
    isBlankCard, planDocument, planSectionPages, registrationMarkRects, slotTransform,
    type ExportMode, type ExportSourceCards, type GuideMark, type Matrix, type PageGrid, type PageLabel,
    type PlannedPage, type PlannedSlot, type PrintLayoutSettings, type PrintPlan, type Rect, type TwoSidedLayout,
} from "./pageLayout";
import { mirrorAxisFor, type FlipEdge, type MirrorAxis } from "../duplex/geometry";
import { backPageMatrix, isZeroCorrection } from "../duplex/model";
import { GREY, PT_TO_MM, textWidthMm } from "../duplex/drawList";

function mirrorRect(r: Rect, axis: MirrorAxis, w: number, h: number): Rect {
    return axis === "x" ? { x: w - r.x - r.w, y: r.y, w: r.w, h: r.h } : { x: r.x, y: h - r.y - r.h, w: r.w, h: r.h };
}

/**
 * How far the separate back offset moves the backs from the mirror of their fronts, in back-page
 * coordinates. The setting itself is the back grid's position on the back page.
 */
export function backOffsetDelta(s: PrintLayoutSettings, axis: MirrorAxis): { x: number; y: number } {
    if (!s.useCustomBackOffset) return { x: 0, y: 0 };
    const mirrored = axis === "x"
        ? { x: -s.cardPositionXMm, y: s.cardPositionYMm }
        : { x: s.cardPositionXMm, y: -s.cardPositionYMm };
    return { x: s.cardBackPositionXMm - mirrored.x, y: s.cardBackPositionYMm - mirrored.y };
}

export interface BackPageOptions {
    axis: MirrorAxis;
    backFor: (front: CardOption) => CardOption;
    /** Cut lines, card guides and registration marks on this back page */
    guides: boolean;
    guide: GuideMark | null;
    /** The printer correction, in back-page millimetres */
    transform: Matrix | null;
    index: number;
}

/** Room around each trim box: half the gap to the nearest card on each side, or the distance to the paper edge. */
function roomAround(trims: Rect[], w: number, h: number): Array<{ l: number; r: number; t: number; b: number }> {
    return trims.map((a, i) => {
        const room = { l: a.x, r: w - a.x - a.w, t: a.y, b: h - a.y - a.h };
        trims.forEach((o, j) => {
            if (i === j) return;
            const overlapY = a.y < o.y + o.h - 1e-9 && o.y < a.y + a.h - 1e-9;
            const overlapX = a.x < o.x + o.w - 1e-9 && o.x < a.x + a.w - 1e-9;
            if (overlapY && o.x >= a.x + a.w - 1e-9) room.r = Math.min(room.r, (o.x - a.x - a.w) / 2);
            if (overlapY && o.x + o.w <= a.x + 1e-9) room.l = Math.min(room.l, (a.x - o.x - o.w) / 2);
            if (overlapX && o.y >= a.y + a.h - 1e-9) room.b = Math.min(room.b, (o.y - a.y - a.h) / 2);
            if (overlapX && o.y + o.h <= a.y + 1e-9) room.t = Math.min(room.t, (a.y - o.y - o.h) / 2);
        });
        return { l: Math.max(0, room.l), r: Math.max(0, room.r), t: Math.max(0, room.t), b: Math.max(0, room.b) };
    });
}

/**
 * The back page of a planned front page. Each back sits at the mirror image of its front's trim
 * box; then the separate back offset and the per-slot offsets apply, in back-page coordinates;
 * then the page transform moves everything printed on the page.
 *
 * Back images keep their own bleed, clipped to roomAround: a back with a larger bleed than its
 * front never covers a neighbour's trim area.
 */
export function planBackPage(front: PlannedPage, s: PrintLayoutSettings, o: BackPageOptions): PlannedPage {
    const W = front.widthMm;
    const H = front.heightMm;
    const delta = backOffsetDelta(s, o.axis);
    const trims = front.slots.map((fs) => {
        const m = mirrorRect(fs.trim, o.axis, W, H);
        return { ...m, x: m.x + delta.x, y: m.y + delta.y };
    });
    const room = roomAround(trims, W, H);
    const slots: PlannedSlot[] = front.slots.map((fs, i) => {
        const card = o.backFor(fs.card);
        const blank = isBlankCard(card);
        const trim = trims[i];
        const row = o.axis === "y" ? s.rows - 1 - fs.row : fs.row;
        const col = o.axis === "x" ? s.columns - 1 - fs.col : fs.col;
        const slotIndex = row * s.columns + col;
        const target = imageBleedMm(card, s);
        const rm = room[i];
        const clipNeeded = target > rm.l + 1e-9 || target > rm.r + 1e-9 || target > rm.t + 1e-9 || target > rm.b + 1e-9;
        const imageClip = clipNeeded ? {
            x: trim.x - Math.min(target, rm.l),
            y: trim.y - Math.min(target, rm.t),
            w: trim.w + Math.min(target, rm.l) + Math.min(target, rm.r),
            h: trim.h + Math.min(target, rm.t) + Math.min(target, rm.b),
        } : null;
        const off = s.perSlotBackOffsets[slotIndex];
        const rotationDeg = off?.rotation ?? 0;
        const offset = { x: off?.x ?? 0, y: off?.y ?? 0 };
        return {
            slotIndex,
            row,
            col,
            cardIndex: fs.cardIndex,
            card,
            blank,
            trim,
            bleedMm: fs.bleedMm,
            imageBleedMm: target,
            imageBox: grow(trim, target),
            imageClip,
            rotationDeg,
            offset,
            transform: slotTransform(trim.x + trim.w / 2, trim.y + trim.h / 2, rotationDeg, offset.x, offset.y),
            guide: blank || !o.guides ? null : o.guide,
            // A top-to-bottom mirror would leave the face upside down on the cut card
            turned: o.axis === "y",
        };
    });
    const g = front.grid;
    const grid: PageGrid = o.axis === "x"
        ? { ...g, colWidths: [...g.colWidths].reverse(), startX: W - g.startX - g.gridWidth + delta.x, startY: g.startY + delta.y }
        : { ...g, rowHeights: [...g.rowHeights].reverse(), startX: g.startX + delta.x, startY: H - g.startY - g.gridHeight + delta.y };
    return {
        index: o.index,
        side: "back",
        widthMm: W,
        heightMm: H,
        cutLines: o.guides ? cutLineRects(s, grid, slots) : [],
        cutLineColor: "#000000",
        slots,
        // Marks keep their standard places on whichever side is fed to the cutter
        registrationMarks: o.guides ? registrationMarkRects(W, H, s.registrationMarks, s.registrationMarksPortrait) : [],
        grid,
        transform: o.transform,
        ...(front.sheet !== undefined ? { sheet: front.sheet } : {}),
    };
}

export type MarginSide = "bottom" | "top" | "right" | "left";

/** Margin widths (mm), from the paper's edge to the card grid. */
export function marginsOf({ widthMm, heightMm, grid: g }: Pick<PlannedPage, "widthMm" | "heightMm" | "grid">): Record<MarginSide, number> {
    return {
        bottom: heightMm - (g.startY + g.gridHeight),
        top: g.startY,
        right: widthMm - (g.startX + g.gridWidth),
        left: g.startX,
    };
}

/** A small label centred in a margin, by default the widest; rotated in the left and right ones. */
export function marginLabel(page: Pick<PlannedPage, "widthMm" | "heightMm" | "grid">, text: string, sizePt = 6, inMargin?: MarginSide): PageLabel {
    const W = page.widthMm;
    const H = page.heightMm;
    const margins = marginsOf(page);
    const side = inMargin ?? (Object.keys(margins) as MarginSide[]).reduce((a, b) => (margins[b] > margins[a] + 1e-9 ? b : a));
    const width = textWidthMm(text, sizePt);
    const capHalf = 0.36 * sizePt * PT_TO_MM;
    switch (side) {
        case "bottom": return { x: (W - width) / 2, y: H - margins.bottom / 2 + capHalf, text, sizePt, rotateDeg: 0, gray: GREY };
        case "top": return { x: (W - width) / 2, y: margins.top / 2 + capHalf, text, sizePt, rotateDeg: 0, gray: GREY };
        case "left": return { x: margins.left / 2 + capHalf, y: (H + width) / 2, text, sizePt, rotateDeg: -90, gray: GREY };
        case "right": return { x: W - margins.right / 2 - capHalf, y: (H - width) / 2, text, sizePt, rotateDeg: 90, gray: GREY };
    }
}

function reindex(pages: PlannedPage[]): PlannedPage[] {
    return pages.map((p, i) => ({ ...p, index: i }));
}

/** The fronts' layout mirrored for a long-edge flip, with the hand offsets but no correction. */
export function planBacksOnly(src: ExportSourceCards, s: PrintLayoutSettings): PrintPlan {
    const guide = buildCardGuide(s);
    const fronts = planSectionPages(frontSection(src.fronts), s, 0, guide);
    const backs = fronts.map((f, i) => planBackPage(f, s, {
        axis: "x",
        backFor: (c) => src.backOf(c) ?? blankBackFor(c),
        guides: true,
        guide,
        transform: null,
        index: i,
    }));
    return { pages: backs, settings: s, documents: [{ role: "all", suffix: "", pages: backs }] };
}

/**
 * Two-sided printing: every sheet is a front page and its mirrored, corrected back page.
 * Automatic: one file, front and back alternating. Manual: a fronts file and a backs file (same
 * or reverse sheet order), every page labelled "Sheet n of N, front/back".
 */
export function planTwoSided(src: ExportSourceCards, s: PrintLayoutSettings, layout: TwoSidedLayout = DEFAULT_TWO_SIDED): PrintPlan {
    const flip: FlipEdge = layout.mode === "manual" ? "long" : layout.flip;
    const axis = mirrorAxisFor(flip, s.pageWidthMm, s.pageHeightMm);
    const guide = buildCardGuide(s);
    const fronts = planSectionPages(frontSection(src.fronts), s, 0, guide).map((p, i) => ({ ...p, sheet: i + 1 }));
    const page = { widthMm: s.pageWidthMm, heightMm: s.pageHeightMm };
    const transform = layout.correction && !isZeroCorrection(layout.correction) ? backPageMatrix(layout.correction, page, axis) : null;
    const backFor = (c: CardOption): CardOption => {
        if (layout.backs === "blank") return blankBackFor(c);
        if (layout.backs === "same") return layout.sameBack ? { ...layout.sameBack, uuid: `same-back-${c.uuid}`, linkedFrontId: c.uuid } : blankBackFor(c);
        return src.backOf(c) ?? blankBackFor(c);
    };
    const backs = fronts.map((f, i) => planBackPage(f, s, {
        axis,
        backFor,
        guides: layout.backGuides,
        guide,
        transform,
        index: i,
    }));
    // Guides on the backs only: the sheet is cut from the back, so the fronts stay clean
    if (layout.frontGuides === false) {
        for (let i = 0; i < fronts.length; i++) {
            const f = fronts[i];
            fronts[i] = { ...f, cutLines: [], registrationMarks: [], slots: f.slots.map((slot) => ({ ...slot, guide: null })) };
        }
    }
    const sheets = fronts.length;
    const twoSided = { layout: { ...layout, flip }, axis, sheets };
    if (layout.mode === "automatic") {
        const pages = reindex(fronts.flatMap((f, i) => [f, backs[i]]));
        return { pages, settings: s, documents: [{ role: "both", suffix: "", pages }], twoSided };
    }
    const label = (p: PlannedPage, side: "front" | "back"): PlannedPage =>
        ({ ...p, labels: [...(p.labels ?? []), marginLabel(p, `Sheet ${p.sheet} of ${sheets}, ${side}`)] });
    const frontPages = reindex(fronts.map((p) => label(p, "front")));
    const ordered = layout.backOrder === "reverse" ? [...backs].reverse() : backs;
    const backPages = reindex(ordered.map((p) => label(p, "back")));
    return {
        pages: [...frontPages, ...backPages],
        settings: s,
        documents: [
            { role: "fronts", suffix: "-fronts", pages: frontPages },
            { role: "backs", suffix: "-backs", pages: backPages },
        ],
        twoSided,
    };
}

export function planExportPages(mode: ExportMode, src: ExportSourceCards, s: PrintLayoutSettings, twoSided?: TwoSidedLayout | null): PrintPlan {
    if (twoSided || mode === "duplex") return planTwoSided(src, s, twoSided ?? DEFAULT_TWO_SIDED);
    if (mode === "backs") return planBacksOnly(src, s);
    const plan = planDocument(buildSections(mode, src, s.columns), s);
    return { ...plan, documents: [{ role: "all", suffix: "", pages: plan.pages }] };
}
