/**
 * Turns a project and its settings into a page plan in millimetres, origin top-left, y down. The
 * PDF writer and the cutting templates both read it, so cards print where the template says.
 *
 * Paint order: cut lines, then each slot's card and guide, then registration marks, then labels.
 * Back pages are planned from their front pages in backPages.ts.
 */
import type { CardOption } from "../../../../shared/types";
import { CONSTANTS } from "@/constants/commonConstants";
import { getCardTargetBleed, type SourceTypeSettings } from "../layout";
import { generatePerCardGuide, type GuideStyle } from "../cutGuideUtils";
import type { FlipEdge, MirrorAxis } from "../duplex/geometry";
import type { BackOrder, Correction } from "../duplex/types";

export type ExportMode = "fronts" | "interleaved-all" | "interleaved-custom" | "duplex" | "backs" | "visible_faces";
export type CutLineStyle = "none" | "edges" | "full";
export type GuidePlacement = "inside" | "outside" | "center";
export type RegistrationMarks = "none" | "3" | "4";

export interface TwoSidedLayout {
    /** automatic: one file, fronts and backs alternating; manual: a fronts file and a backs file */
    mode: "automatic" | "manual";
    /** The print-dialog flip; ignored in manual mode, which always uses the long edge */
    flip: FlipEdge;
    /** Manual only: sheet order of the backs file */
    backOrder: BackOrder;
    /** Applied to everything on every back page */
    correction: Correction | null;
    /** Each card's own back, one back for all (`sameBack`), or blank */
    backs: "own" | "same" | "blank";
    sameBack?: CardOption;
    /** Cut lines, card guides and registration marks on the backs */
    backGuides: boolean;
    /** The same marks on the fronts. Default: true */
    frontGuides?: boolean;
}

export const DEFAULT_TWO_SIDED: TwoSidedLayout = {
    mode: "automatic",
    flip: "long",
    backOrder: "same",
    correction: null,
    backs: "own",
    backGuides: false,
};

/** The built-in blank back: nothing is printed for it, not even guides. */
export const BLANK_CARD_IMAGE_ID = "cardback_builtin_blank";

export interface Rect { x: number; y: number; w: number; h: number }
/** Affine matrix [a b c d e f]: x' = a x + c y + e, y' = b x + d y + f. */
export type Matrix = [number, number, number, number, number, number];
export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

export type PathSeg =
    | { op: "M"; x: number; y: number }
    | { op: "L"; x: number; y: number }
    | { op: "C"; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
    | { op: "Z" };

export interface SlotOffset { x: number; y: number; rotation: number }

export interface PrintLayoutSettings {
    pageWidthMm: number;
    pageHeightMm: number;
    /** Card size without bleed */
    cardWidthMm: number;
    cardHeightMm: number;
    cardCornerRadiusMm: number;
    columns: number;
    rows: number;
    cardSpacingMm: number;
    cardPositionXMm: number;
    cardPositionYMm: number;
    useCustomBackOffset: boolean;
    cardBackPositionXMm: number;
    cardBackPositionYMm: number;
    /** Keyed by printed slot of the back page: row * columns + col */
    perSlotBackOffsets: Record<number, SlotOffset>;
    bleedEdge: boolean;
    bleedEdgeWidthMm: number;
    sourceSettings: SourceTypeSettings;
    guideColor: string;
    /** In CSS pixels (1/96 inch) */
    guideWidthCssPx: number;
    cutLineStyle: CutLineStyle;
    perCardGuideStyle: GuideStyle;
    guidePlacement: GuidePlacement;
    cutGuideLengthMm: number;
    registrationMarks: RegistrationMarks;
    registrationMarksPortrait: boolean;
}

/** The settings as serializeSettingsForWorker produces them. Only the page size is in `pageSizeUnit`; other lengths are in mm. */
export interface LayoutSourceSettings {
    pageWidth: number;
    pageHeight: number;
    pageSizeUnit: "mm" | "in";
    cardWidthMm: number;
    cardHeightMm: number;
    cardCornerRadiusMm: number;
    columns: number;
    rows: number;
    cardSpacingMm: number;
    cardPositionX: number;
    cardPositionY: number;
    useCustomBackOffset: boolean;
    cardBackPositionX: number;
    cardBackPositionY: number;
    perCardBackOffsets: Record<number, SlotOffset>;
    bleedEdge: boolean;
    bleedEdgeWidthMm: number;
    sourceSettings: SourceTypeSettings;
    guideColor: string;
    guideWidthCssPx: number;
    cutLineStyle: CutLineStyle;
    perCardGuideStyle: GuideStyle;
    guidePlacement: GuidePlacement;
    cutGuideLengthMm: number;
    registrationMarks: RegistrationMarks;
    registrationMarksPortrait: boolean;
}

export function toLayoutSettings(s: LayoutSourceSettings): PrintLayoutSettings {
    const toMm = (v: number) => (s.pageSizeUnit === "in" ? v * CONSTANTS.MM_PER_IN : v);
    return {
        pageWidthMm: toMm(s.pageWidth),
        pageHeightMm: toMm(s.pageHeight),
        cardWidthMm: s.cardWidthMm,
        cardHeightMm: s.cardHeightMm,
        cardCornerRadiusMm: s.cardCornerRadiusMm,
        columns: Math.max(1, Math.floor(s.columns)),
        rows: Math.max(1, Math.floor(s.rows)),
        cardSpacingMm: s.cardSpacingMm || 0,
        cardPositionXMm: s.cardPositionX || 0,
        cardPositionYMm: s.cardPositionY || 0,
        useCustomBackOffset: s.useCustomBackOffset,
        cardBackPositionXMm: s.cardBackPositionX || 0,
        cardBackPositionYMm: s.cardBackPositionY || 0,
        perSlotBackOffsets: s.perCardBackOffsets ?? {},
        bleedEdge: s.bleedEdge,
        bleedEdgeWidthMm: s.bleedEdgeWidthMm,
        sourceSettings: s.sourceSettings,
        guideColor: s.guideColor,
        guideWidthCssPx: s.guideWidthCssPx,
        cutLineStyle: s.cutLineStyle,
        perCardGuideStyle: s.perCardGuideStyle,
        guidePlacement: s.guidePlacement,
        cutGuideLengthMm: s.cutGuideLengthMm,
        registrationMarks: s.registrationMarks,
        registrationMarksPortrait: s.registrationMarksPortrait,
    };
}

/**
 * A run of cards laid out in grid order. The three flags are for callers that lay out a list of
 * backs directly; the export's back pages come from backPages.ts.
 */
export interface PrintSection {
    side: "front" | "back";
    cards: CardOption[];
    /** Incomplete rows hug the right edge */
    rightAlignRows: boolean;
    /** Use the separate back offset, when enabled, instead of the card position */
    useBackPosition: boolean;
    applySlotOffsets: boolean;
}

export interface ExportSourceCards {
    /** Already filtered and sorted as on screen */
    fronts: CardOption[];
    backOf: (front: CardOption) => CardOption | undefined;
    /** Whether a front is currently flipped on screen */
    isFlipped: (front: CardOption) => boolean;
}

export function isBlankCard(card: CardOption): boolean {
    return card.imageId === BLANK_CARD_IMAGE_ID;
}

export function blankBackFor(front: CardOption): CardOption {
    return {
        ...front,
        uuid: `blank-back-${front.uuid}`,
        name: "",
        imageId: BLANK_CARD_IMAGE_ID,
        linkedFrontId: front.uuid,
        linkedBackId: undefined,
        overrides: undefined,
    };
}

/** Backs in front order, each row reversed so a sheet printed on both sides lines up. */
export function mirroredBacks(src: ExportSourceCards, columns: number): CardOption[] {
    const backs = src.fronts.map((f) => src.backOf(f) ?? blankBackFor(f));
    const out: CardOption[] = [];
    const cols = Math.max(1, columns);
    for (let i = 0; i < backs.length; i += cols) {
        out.push(...backs.slice(i, i + cols).reverse());
    }
    return out;
}

export function frontSection(cards: CardOption[]): PrintSection {
    return { side: "front", cards, rightAlignRows: false, useBackPosition: false, applySlotOffsets: false };
}

/** For "backs" and "duplex", returns the fronts that planExportPages plans the backs from. */
export function buildSections(mode: ExportMode, src: ExportSourceCards, _columns?: number): PrintSection[] {
    const front = frontSection;
    switch (mode) {
        case "fronts":
            return [front(src.fronts)];
        case "interleaved-all":
        case "interleaved-custom": {
            const cards: CardOption[] = [];
            for (const f of src.fronts) {
                cards.push(f);
                const back = src.backOf(f);
                if (!back || isBlankCard(back)) continue;
                if (mode === "interleaved-custom" && back.usesDefaultCardback) continue;
                cards.push(back);
            }
            return [front(cards)];
        }
        case "visible_faces":
            return [front(src.fronts.map((f) => (src.isFlipped(f) ? src.backOf(f) ?? f : f)))];
        case "backs":
        case "duplex":
            return [front(src.fronts)];
    }
}

export interface GuideMark {
    color: string;
    widthMm: number;
    /** The trim box grown by the bleed width, as on screen */
    clip: Rect;
    /** Relative to the trim box's top-left corner */
    path: PathSeg[];
}

export interface PlannedSlot {
    /** Printed position: row * columns + col */
    slotIndex: number;
    row: number;
    col: number;
    /** Index of the card within its section */
    cardIndex: number;
    card: CardOption;
    blank: boolean;
    /** Before rotation and offset */
    trim: Rect;
    /** Bleed this slot reserves around the trim */
    bleedMm: number;
    /** Bleed the card image carries (0 when bleed is off for the export) */
    imageBleedMm: number;
    /** `trim` grown by imageBleedMm, before the transform */
    imageBox: Rect;
    rotationDeg: number;
    offset: { x: number; y: number };
    /** Rotation, then offset */
    transform: Matrix;
    /** Drawn at the trim origin under `transform` */
    guide: GuideMark | null;
    /** Back pages: clip box (before the transform) of an image that would cover a neighbour */
    imageClip?: Rect | null;
    /**
     * Back pages mirrored top to bottom: the face alone is turned 180 degrees about the trim
     * centre, so its top stays at the cut card's top edge. Offsets, `imageClip` and guide do not turn.
     */
    turned?: boolean;
}

/** Small text in a page margin. */
export interface PageLabel {
    /** Baseline start, page millimetres */
    x: number;
    y: number;
    text: string;
    sizePt: number;
    /** 0: left to right; -90: bottom to top (left margin); 90: top to bottom (right margin) */
    rotateDeg: 0 | 90 | -90;
    /** Grey level, 0 black */
    gray: number;
}

export interface PlannedPage {
    /** Position in the document, from 0 */
    index: number;
    side: "front" | "back";
    widthMm: number;
    heightMm: number;
    /** Drawn first so cards cover them */
    cutLines: Rect[];
    cutLineColor: string;
    slots: PlannedSlot[];
    registrationMarks: Rect[];
    grid: PageGrid;
    /** Applied to everything on the page (a back page's correction) */
    transform?: Matrix | null;
    labels?: PageLabel[];
    /** Two-sided: the sheet this page belongs to, from 1 */
    sheet?: number;
}

/** One output file, before any split into parts. */
export interface PlannedDocument {
    /** all: the only file; both: automatic two-sided; fronts / backs: manual two-sided */
    role: "all" | "both" | "fronts" | "backs";
    /** Appended to the file's base name ("-fronts", "-backs" or "") */
    suffix: string;
    pages: PlannedPage[];
}

export interface PrintPlan {
    /** In the order the files are written */
    pages: PlannedPage[];
    settings: PrintLayoutSettings;
    /** Default: one file with all pages */
    documents?: PlannedDocument[];
    twoSided?: { layout: TwoSidedLayout; axis: MirrorAxis; sheets: number };
    /** Lines required by publishers that did not fit on some sheet (sheetMentions.ts) */
    mentionsLeftOut?: readonly string[];
}

export const MM_PER_CSS_PX = CONSTANTS.MM_PER_IN / 96;

export function guideWidthMm(settings: Pick<PrintLayoutSettings, "guideWidthCssPx">): number {
    return Math.max(0, settings.guideWidthCssPx) * MM_PER_CSS_PX;
}

/** Bleed the layout reserves for a card. */
export function slotBleedMm(card: CardOption, s: PrintLayoutSettings): number {
    return getCardTargetBleed(card, s.sourceSettings, s.bleedEdge ? s.bleedEdgeWidthMm : 0);
}

/** Bleed the rendered card image carries. */
export function imageBleedMm(card: CardOption, s: PrintLayoutSettings): number {
    return s.bleedEdge ? getCardTargetBleed(card, s.sourceSettings, s.bleedEdgeWidthMm) : 0;
}

export function grow(r: Rect, by: number): Rect {
    return { x: r.x - by, y: r.y - by, w: r.w + 2 * by, h: r.h + 2 * by };
}

/** m applied after n. */
export function multiply(m: Matrix, n: Matrix): Matrix {
    return [
        m[0] * n[0] + m[2] * n[1],
        m[1] * n[0] + m[3] * n[1],
        m[0] * n[2] + m[2] * n[3],
        m[1] * n[2] + m[3] * n[3],
        m[0] * n[4] + m[2] * n[5] + m[4],
        m[1] * n[4] + m[3] * n[5] + m[5],
    ];
}

export function applyMatrix(m: Matrix, x: number, y: number): { x: number; y: number } {
    return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
}

/** Rotation (clockwise on paper for positive degrees) about a centre, then a translation. */
export function slotTransform(centerX: number, centerY: number, rotationDeg: number, dx: number, dy: number): Matrix {
    if (!rotationDeg) return [1, 0, 0, 1, dx, dy];
    const a = (rotationDeg * Math.PI) / 180;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    return [cos, sin, -sin, cos, centerX - cos * centerX + sin * centerY + dx, centerY - sin * centerX - cos * centerY + dy];
}

export interface PageGrid {
    colWidths: number[];
    rowHeights: number[];
    startX: number;
    startY: number;
    gridWidth: number;
    gridHeight: number;
}

export type GridSettings = Pick<PrintLayoutSettings, "pageWidthMm" | "pageHeightMm" | "columns" | "rows" | "cardSpacingMm" | "cardWidthMm" | "cardHeightMm">;

/** Columns and rows grow to their largest card; those without a card take the size of `empty`. */
export function computePageGrid(
    s: GridSettings,
    cells: Array<{ row: number; col: number; widthMm: number; heightMm: number }>,
    position: { x: number; y: number },
    empty: { widthMm: number; heightMm: number } = { widthMm: s.cardWidthMm, heightMm: s.cardHeightMm },
): PageGrid {
    const colWidths = Array.from({ length: s.columns }, () => s.cardWidthMm);
    const rowHeights = Array.from({ length: s.rows }, () => s.cardHeightMm);
    const usedCols = new Set(cells.map((c) => c.col));
    const usedRows = new Set(cells.map((c) => c.row));
    for (let c = 0; c < s.columns; c++) if (!usedCols.has(c)) colWidths[c] = empty.widthMm;
    for (let r = 0; r < s.rows; r++) if (!usedRows.has(r)) rowHeights[r] = empty.heightMm;
    for (const c of cells) {
        if (c.col < s.columns) colWidths[c.col] = Math.max(colWidths[c.col], c.widthMm);
        if (c.row < s.rows) rowHeights[c.row] = Math.max(rowHeights[c.row], c.heightMm);
    }
    const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
    const gridWidth = sum(colWidths) + Math.max(0, s.columns - 1) * s.cardSpacingMm;
    const gridHeight = sum(rowHeights) + Math.max(0, s.rows - 1) * s.cardSpacingMm;
    return {
        colWidths,
        rowHeights,
        startX: (s.pageWidthMm - gridWidth) / 2 + position.x,
        startY: (s.pageHeightMm - gridHeight) / 2 + position.y,
        gridWidth,
        gridHeight,
    };
}

function cellOrigin(grid: PageGrid, spacing: number, row: number, col: number): { x: number; y: number } {
    let x = grid.startX;
    for (let c = 0; c < col; c++) x += grid.colWidths[c] + spacing;
    let y = grid.startY;
    for (let r = 0; r < row; r++) y += grid.rowHeights[r] + spacing;
    return { x, y };
}

/** Trim boxes of a full page where every card has the same bleed. */
export function uniformSlotTrims(s: GridSettings, bleedMm: number, position: { x: number; y: number }): Rect[] {
    const w = s.cardWidthMm + 2 * bleedMm;
    const h = s.cardHeightMm + 2 * bleedMm;
    const cells: Array<{ row: number; col: number; widthMm: number; heightMm: number }> = [];
    for (let row = 0; row < s.rows; row++) {
        for (let col = 0; col < s.columns; col++) cells.push({ row, col, widthMm: w, heightMm: h });
    }
    const grid = computePageGrid(s, cells, position);
    return cells.map((c) => {
        const o = cellOrigin(grid, s.cardSpacingMm, c.row, c.col);
        return { x: o.x + bleedMm, y: o.y + bleedMm, w: s.cardWidthMm, h: s.cardHeightMm };
    });
}

function arcToBeziers(cx: number, cy: number, r: number, a0: number, a1: number): PathSeg[] {
    const sweep = a1 - a0;
    const n = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9));
    const step = sweep / n;
    const k = (4 / 3) * Math.tan(step / 4);
    const segs: PathSeg[] = [{ op: "M", x: cx + r * Math.cos(a0), y: cy + r * Math.sin(a0) }];
    for (let i = 0; i < n; i++) {
        const s0 = a0 + i * step;
        const s1 = s0 + step;
        const c0 = Math.cos(s0), n0 = Math.sin(s0);
        const c1 = Math.cos(s1), n1 = Math.sin(s1);
        segs.push({
            op: "C",
            x1: cx + r * (c0 - k * n0), y1: cy + r * (n0 + k * c0),
            x2: cx + r * (c1 + k * n1), y2: cy + r * (n1 - k * c1),
            x: cx + r * c1, y: cy + r * n1,
        });
    }
    return segs;
}

function roundRectPath(x: number, y: number, w: number, h: number, radius: number): PathSeg[] {
    const r = Math.max(0, Math.min(radius, Math.abs(w) / 2, Math.abs(h) / 2));
    if (r === 0) {
        return [{ op: "M", x, y }, { op: "L", x: x + w, y }, { op: "L", x: x + w, y: y + h }, { op: "L", x, y: y + h }, { op: "Z" }];
    }
    const corner = (cx: number, cy: number, a0: number, a1: number) => arcToBeziers(cx, cy, r, a0, a1).slice(1);
    return [
        { op: "M", x: x + r, y },
        { op: "L", x: x + w - r, y },
        ...corner(x + w - r, y + r, -Math.PI / 2, 0),
        { op: "L", x: x + w, y: y + h - r },
        ...corner(x + w - r, y + h - r, 0, Math.PI / 2),
        { op: "L", x: x + r, y: y + h },
        ...corner(x + r, y + h - r, Math.PI / 2, Math.PI),
        { op: "L", x, y: y + r },
        ...corner(x + r, y + r, Math.PI, Math.PI * 1.5),
        { op: "Z" },
    ];
}

/** The per-card cut guide, with the same geometry as the on-screen one (cutGuideUtils). */
export function buildCardGuide(s: PrintLayoutSettings): GuideMark | null {
    const style = s.perCardGuideStyle ?? "corners";
    const width = guideWidthMm(s);
    if (style === "none" || width <= 0) return null;
    const w = Math.max(0.1 * MM_PER_CSS_PX, width);
    const contentW = s.cardWidthMm;
    const contentH = s.cardHeightMm;
    const radius = Math.max(0, Math.min(s.cardCornerRadiusMm, contentW / 2, contentH / 2));
    const placement = s.guidePlacement ?? "outside";
    const commands = generatePerCardGuide(contentW, contentH, radius, w, style, placement, s.cutGuideLengthMm ?? 6.25);
    let path: PathSeg[] = [];
    if (commands.length > 0) {
        for (const cmd of commands) {
            if (cmd.type === "moveTo") path.push({ op: "M", x: cmd.x, y: cmd.y });
            else if (cmd.type === "lineTo") path.push({ op: "L", x: cmd.x, y: cmd.y });
            else path.push(...arcToBeziers(cmd.cx, cmd.cy, cmd.r, cmd.startAngle, cmd.endAngle));
        }
    } else {
        // No commands for solid rectangles. The stroke's centre line sits half a width outside or
        // inside the trim, or on it for "center"
        const isSquare = style.includes("squared");
        const half = w / 2;
        const shift = placement === "outside" ? -half : placement === "inside" ? half : 0;
        const r = (isSquare ? 0 : radius) + (placement === "center" ? 0 : half);
        path = roundRectPath(shift, shift, contentW - 2 * shift, contentH - 2 * shift, r);
    }
    const clipBleed = Math.max(0, s.bleedEdgeWidthMm);
    return {
        color: s.guideColor,
        widthMm: w,
        clip: { x: -clipBleed, y: -clipBleed, w: contentW + 2 * clipBleed, h: contentH + 2 * clipBleed },
        path,
    };
}

export function cutLineRects(s: PrintLayoutSettings, grid: PageGrid, slots: PlannedSlot[]): Rect[] {
    const width = guideWidthMm(s);
    if (s.cutLineStyle === "none" || width <= 0) return [];
    const printed = slots.filter((sl) => !sl.blank);
    if (printed.length === 0) return [];
    const half = width / 2;
    const key = (v: number) => Math.round(v * 1e4);
    type V = { pos: number; type: "a" | "b" | "both" };
    const xs = new Map<number, V>();
    const ys = new Map<number, V>();
    const mark = (map: Map<number, V>, pos: number, side: "a" | "b") => {
        const k = key(pos);
        const prev = map.get(k);
        map.set(k, { pos: prev?.pos ?? pos, type: prev && prev.type !== side ? "both" : side });
    };
    for (const sl of printed) {
        mark(xs, sl.trim.x, "a");
        mark(xs, sl.trim.x + sl.trim.w, "b");
        mark(ys, sl.trim.y, "a");
        mark(ys, sl.trim.y + sl.trim.h, "b");
    }
    // 'a' is a left/top edge, 'b' a right/bottom edge
    const shift = (side: "a" | "b") =>
        s.guidePlacement === "outside" ? (side === "a" ? -half : half)
            : s.guidePlacement === "inside" ? (side === "a" ? half : -half) : 0;
    const offsets = (t: V["type"]) => {
        if (t !== "both") return [shift(t)];
        const a = shift("a");
        const b = shift("b");
        return a === b ? [a] : [a, b];
    };
    const rects: Rect[] = [];
    const W = s.pageWidthMm;
    const H = s.pageHeightMm;
    for (const v of xs.values()) {
        for (const o of offsets(v.type)) {
            const x = v.pos + o - half;
            if (s.cutLineStyle === "full") rects.push({ x, y: 0, w: width, h: H });
            else {
                if (grid.startY > 0) rects.push({ x, y: 0, w: width, h: grid.startY });
                const end = grid.startY + grid.gridHeight;
                if (H - end > 0) rects.push({ x, y: end, w: width, h: H - end });
            }
        }
    }
    for (const v of ys.values()) {
        for (const o of offsets(v.type)) {
            const y = v.pos + o - half;
            if (s.cutLineStyle === "full") rects.push({ x: 0, y, w: W, h: width });
            else {
                if (grid.startX > 0) rects.push({ x: 0, y, w: grid.startX, h: width });
                const end = grid.startX + grid.gridWidth;
                if (W - end > 0) rects.push({ x: end, y, w: W - end, h: width });
            }
        }
    }
    return rects;
}

/** Registration marks of Silhouette cutters. */
export const REGISTRATION_MARK = {
    offsetMm: 10.0076, // 0.394" from the page edge
    squareMm: 5, // 3-point origin square
    armMm: 8.382, // 0.33" arms
    lineMm: 0.9906, // 0.039" line width
} as const;

export function registrationMarkRects(widthMm: number, heightMm: number, marks: RegistrationMarks, portrait: boolean): Rect[] {
    if (marks === "none") return [];
    const { offsetMm: o, squareMm: sq, armMm: arm, lineMm: lw } = REGISTRATION_MARK;
    const hw = lw / 2;
    const rects: Rect[] = [];
    // An L with square ends: two bars meeting at (x, y)
    const lShape = (x: number, y: number, down: boolean, right: boolean) => {
        rects.push({ x: x - hw, y: down ? y - hw : y - arm - hw, w: lw, h: arm + lw });
        rects.push({ x: right ? x - hw : x - arm - hw, y: y - hw, w: arm + lw, h: lw });
    };
    const L = o, T = o, R = widthMm - o, B = heightMm - o;
    if (portrait) {
        if (marks === "3") rects.push({ x: L, y: B - sq, w: sq, h: sq });
        else lShape(L, B, false, true);
        lShape(L, T, true, true);
        lShape(R, B, false, false);
        if (marks === "4") lShape(R, T, true, false);
    } else {
        if (marks === "3") rects.push({ x: L, y: T, w: sq, h: sq });
        else lShape(L, T, true, true);
        lShape(R, T, true, false);
        lShape(L, B, false, true);
        if (marks === "4") lShape(R, B, false, false);
    }
    return rects;
}

export function planSectionPages(section: PrintSection, s: PrintLayoutSettings, firstPageIndex: number, guide: GuideMark | null): PlannedPage[] {
    const perPage = s.columns * s.rows;
    const pages: PlannedPage[] = [];
    const position = section.useBackPosition && s.useCustomBackOffset
        ? { x: s.cardBackPositionXMm, y: s.cardBackPositionYMm }
        : { x: s.cardPositionXMm, y: s.cardPositionYMm };
    const regMarks = registrationMarkRects(s.pageWidthMm, s.pageHeightMm, s.registrationMarks, s.registrationMarksPortrait);

    for (let start = 0; start < section.cards.length; start += perPage) {
        const pageCards = section.cards.slice(start, start + perPage);
        const cells = pageCards.map((card, i) => {
            const row = Math.floor(i / s.columns);
            let col = i % s.columns;
            if (section.rightAlignRows) {
                const inRow = Math.min(s.columns, pageCards.length - row * s.columns);
                col += s.columns - inRow;
            }
            const bleed = slotBleedMm(card, s);
            return { row, col, bleed, widthMm: s.cardWidthMm + 2 * bleed, heightMm: s.cardHeightMm + 2 * bleed };
        });
        // Keeps the grid of a partial last page where a full page puts it
        const empty = {
            widthMm: Math.max(...cells.map((c) => c.widthMm)),
            heightMm: Math.max(...cells.map((c) => c.heightMm)),
        };
        const grid = computePageGrid(s, cells, position, empty);
        const slots: PlannedSlot[] = pageCards.map((card, i) => {
            const cell = cells[i];
            const origin = cellOrigin(grid, s.cardSpacingMm, cell.row, cell.col);
            const cardX = origin.x + (grid.colWidths[cell.col] - cell.widthMm) / 2;
            const cardY = origin.y + (grid.rowHeights[cell.row] - cell.heightMm) / 2;
            const trim: Rect = { x: cardX + cell.bleed, y: cardY + cell.bleed, w: s.cardWidthMm, h: s.cardHeightMm };
            const imgBleed = Math.min(imageBleedMm(card, s), cell.bleed);
            const slotIndex = cell.row * s.columns + cell.col;
            const off = section.applySlotOffsets ? s.perSlotBackOffsets[slotIndex] : undefined;
            const rotationDeg = off?.rotation ?? 0;
            const offset = { x: off?.x ?? 0, y: off?.y ?? 0 };
            const blank = isBlankCard(card);
            return {
                slotIndex,
                row: cell.row,
                col: cell.col,
                cardIndex: start + i,
                card,
                blank,
                trim,
                bleedMm: cell.bleed,
                imageBleedMm: imgBleed,
                imageBox: grow(trim, imgBleed),
                rotationDeg,
                offset,
                transform: slotTransform(cardX + cell.widthMm / 2, cardY + cell.heightMm / 2, rotationDeg, offset.x, offset.y),
                guide: blank ? null : guide,
            };
        });
        pages.push({
            index: firstPageIndex + pages.length,
            side: section.side,
            widthMm: s.pageWidthMm,
            heightMm: s.pageHeightMm,
            cutLines: cutLineRects(s, grid, slots),
            cutLineColor: "#000000",
            slots,
            registrationMarks: regMarks,
            grid,
        });
    }
    return pages;
}

export function planDocument(sections: PrintSection[], s: PrintLayoutSettings): PrintPlan {
    const guide = buildCardGuide(s);
    const pages: PlannedPage[] = [];
    for (const section of sections) {
        pages.push(...planSectionPages(section, s, pages.length, guide));
    }
    return { pages, settings: s };
}

export function cardPixelSize(bleedMm: number, dpi: number, card: Pick<PrintLayoutSettings, "cardWidthMm" | "cardHeightMm">): { width: number; height: number } {
    const px = (mm: number) => Math.round((mm / CONSTANTS.MM_PER_IN) * dpi);
    return { width: px(card.cardWidthMm + 2 * bleedMm), height: px(card.cardHeightMm + 2 * bleedMm) };
}
