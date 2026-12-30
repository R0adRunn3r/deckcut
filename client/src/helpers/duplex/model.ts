/**
 * The maths of guided two-sided printing. Front view, millimetres, origin top-left, y down.
 * With c the page centre, a back mark meant for q lands at
 *
 *     f(q) = c + M (q - c) + t,   M = I + A,   A = [[ex, -th], [th, ey]]
 *
 * t = (tx, ty) shift, th turn in radians (clockwise seen from the front), ex, ey size difference
 * (0.003 = 0.3 % larger). A mark that must land on p is drawn at g(p) = c + M^-1 (p - c - t),
 * the exact inverse of f.
 */
import {
    AFFINE_IDENTITY, apply, compose, invert, mirrorMap, translation,
    type Affine, type FlipEdge, type MirrorAxis,
} from "./geometry";
import type { Correction, DuplexMode, FineAttempt, ReadingAxis, Site, SiteReadings } from "./types";
import { SITES } from "./types";

export interface PageSize { widthMm: number; heightMm: number }

/** The printer's error, with the parameters of the header. */
export interface PrinterModel { tx: number; ty: number; th: number; ex: number; ey: number }

export const ZERO_MODEL: PrinterModel = { tx: 0, ty: 0, th: 0, ex: 0, ey: 0 };
export const NO_CORRECTION: Correction = { shiftXmm: 0, shiftYmm: 0, turnDeg: 0, sizeXpct: 0, sizeYpct: 0 };

/** Test sheet scales run from -8 to 8 mm in 0.5 mm steps */
export const RULER_RANGE_MM = 8;
export const READING_STEP_MM = 0.5;
/** Finer than the printed scale, for a line that falls between two marks */
export const READING_ENTRY_STEP_MM = 0.25;
/** Stored for a line past the end of a scale (its sign gives the side) */
export const PAST_END_MM = 8.5;
export const SHEET_MARGIN_MM = 12;
/** Check sheet combs: front pitch 3 mm, back pitch 2.75 mm, pairs -5..5 of 0.25 mm */
export const COMB_PITCH_MM = 3;
export const COMB_STEP_MM = 0.25;
export const COMB_PAIRS = 5;
export const CHECK_CARD_W = 63;
export const CHECK_CARD_H = 88;
export const CHECK_MIN_MARGIN_MM = 6;

/**
 * Smallest pages the two sheets fit on. The 201 and 188 mm come from the check sheet (three
 * columns of 63 mm frames, two rows of 88 mm), the 279 mm from the test sheet's layout.
 */
export const MIN_SHEET_PORTRAIT = { widthMm: 201, heightMm: 279 } as const;
export const MIN_SHEET_LANDSCAPE = { widthMm: 279, heightMm: 188 } as const;

/** Thresholds of the warning rules. */
export const RULES = {
    /** Shift above which a soft note appears (automatic printers) */
    largeShiftMm: 4,
    /** Turn above which a soft note appears */
    largeTurnDeg: 0.5,
    /** Size difference above which the readings are suspect (fraction) */
    sizeLimit: 0.005,
    /** Disagreement between readings above which they are suspect */
    rmsLimitMm: 0.25,
    /** Manual two-sided: size difference that points to a scaled print (fraction) */
    manualSizeLimit: 0.02,
    /** A check sheet passes when every pair is within this many steps */
    finePassPairs: 1,
    /** Two check sheets further apart than this mean the printer varies */
    sheetSpreadMm: 0.5,
    /** Check sheets before giving up and saving the best */
    maxAttempts: 3,
} as const;

const DEG = Math.PI / 180;
const clean = (v: number) => (Object.is(v, -0) || Math.abs(v) < 1e-15 ? 0 : v);

export function correctionToModel(c: Correction): PrinterModel {
    return {
        tx: clean(-c.shiftXmm),
        ty: clean(-c.shiftYmm),
        th: clean(-c.turnDeg * DEG),
        ex: clean(-c.sizeXpct / 100),
        ey: clean(-c.sizeYpct / 100),
    };
}

export function modelToCorrection(m: PrinterModel): Correction {
    return {
        shiftXmm: clean(-m.tx),
        shiftYmm: clean(-m.ty),
        turnDeg: clean(-m.th / DEG),
        sizeXpct: clean(-m.ex * 100),
        sizeYpct: clean(-m.ey * 100),
    };
}

export function isZeroCorrection(c: Correction | null | undefined): boolean {
    return !c || (c.shiftXmm === 0 && c.shiftYmm === 0 && c.turnDeg === 0 && c.sizeXpct === 0 && c.sizeYpct === 0);
}

/** The printer's map f as an absolute affine map of the page. */
export function modelAffine(m: PrinterModel, page: PageSize): Affine {
    const cx = page.widthMm / 2;
    const cy = page.heightMm / 2;
    return [
        1 + m.ex, m.th, -m.th, 1 + m.ey,
        -m.ex * cx + m.th * cy + m.tx,
        -m.th * cx - m.ey * cy + m.ty,
    ];
}

/** The five-parameter model closest to an affine map (exact when it has that form). */
export function affineToModel(f: Affine, page: PageSize): PrinterModel {
    const cx = page.widthMm / 2;
    const cy = page.heightMm / 2;
    const [a, b, c, d, e, g] = f;
    return {
        tx: clean(e - cx + a * cx + c * cy),
        ty: clean(g - cy + b * cx + d * cy),
        th: clean((b - c) / 2),
        ex: clean(a - 1),
        ey: clean(d - 1),
    };
}

/** Displacement D(q) = f(q) - q of a back mark meant for (x, y). */
export function displacement(m: PrinterModel, page: PageSize, x: number, y: number): { dx: number; dy: number } {
    const u = x - page.widthMm / 2;
    const v = y - page.heightMm / 2;
    return { dx: m.tx + m.ex * u - m.th * v, dy: m.ty + m.th * u + m.ey * v };
}

/** Where a back mark meant for (x, y) lands; `exaggerate` multiplies the displacement for display. */
export function landing(m: PrinterModel, page: PageSize, x: number, y: number, exaggerate = 1): { x: number; y: number } {
    const d = displacement(m, page, x, y);
    return { x: x + exaggerate * d.dx, y: y + exaggerate * d.dy };
}

/** The front-view map g the back is drawn through: exact inverse of the printer model. */
export function correctionMatrix(c: Correction, page: PageSize): Affine {
    if (isZeroCorrection(c)) return [...AFFINE_IDENTITY];
    return invert(modelAffine(correctionToModel(c), page));
}

/** The same correction in the back page's own coordinates: S g S^-1, with S the mirror of the flip. */
export function backPageMatrix(c: Correction, page: PageSize, axis: MirrorAxis): Affine {
    if (isZeroCorrection(c)) return [...AFFINE_IDENTITY];
    const s = mirrorMap(axis, page.widthMm, page.heightMm);
    return compose(s, compose(correctionMatrix(c, page), s));
}

export interface Pt { x: number; y: number }

/** One reading place of the test sheet: its badge and the zero of each scale. */
export interface TestSiteGeometry {
    site: Site;
    badge: Pt;
    /** Zero of the horizontal scale (read left/right) */
    across: Pt;
    /** Zero of the vertical scale (read up/down) */
    updown: Pt;
}

export function testSheetSites(page: PageSize): TestSiteGeometry[] {
    const m = SHEET_MARGIN_MM;
    const W = page.widthMm;
    const H = page.heightMm;
    const A = { x: m + 8, y: 50 };
    const B = { x: W - m - 16, y: 50 };
    const C = { x: m + 8, y: H - m - 30 };
    return [
        { site: "A", badge: A, across: { x: A.x + 20, y: A.y }, updown: { x: A.x, y: A.y + 20 } },
        { site: "B", badge: B, across: { x: B.x - 20, y: B.y }, updown: { x: B.x, y: B.y + 20 } },
        { site: "C", badge: C, across: { x: C.x + 20, y: C.y }, updown: { x: C.x, y: C.y - 20 } },
    ];
}

/** A point where one reading is taken. */
export interface ReadingSite { site: Site; axis: ReadingAxis; x: number; y: number }

/**
 * Where each back line is read, in the order A across, A up-down, B..., C...: where it crosses
 * the tick band, 2 mm under the horizontal scale or 2 mm right of the vertical one.
 */
export function testReadingSites(page: PageSize): ReadingSite[] {
    const out: ReadingSite[] = [];
    for (const s of testSheetSites(page)) {
        out.push({ site: s.site, axis: "across", x: s.across.x, y: s.across.y + 2 });
        out.push({ site: s.site, axis: "updown", x: s.updown.x + 2, y: s.updown.y });
    }
    return out;
}

export interface Rect { x: number; y: number; w: number; h: number }

/** The check sheet's grid of card frames. A, B and C are indexes into `cards`. */
export interface CheckGrid {
    cols: number;
    rows: number;
    gx: number;
    gy: number;
    /** Row-major frames */
    cards: Rect[];
    A: number;
    B: number;
    C: number;
}

/** As many frames as fit, centred; null when fewer than 3 x 2 fit. */
export function checkSheetGrid(page: PageSize): CheckGrid | null {
    const cols = Math.floor((page.widthMm - 2 * CHECK_MIN_MARGIN_MM) / CHECK_CARD_W + 1e-9);
    const rows = Math.floor((page.heightMm - 2 * CHECK_MIN_MARGIN_MM) / CHECK_CARD_H + 1e-9);
    if (cols < 3 || rows < 2) return null;
    const gx = (page.widthMm - cols * CHECK_CARD_W) / 2;
    const gy = (page.heightMm - rows * CHECK_CARD_H) / 2;
    const cards: Rect[] = [];
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) cards.push({ x: gx + c * CHECK_CARD_W, y: gy + r * CHECK_CARD_H, w: CHECK_CARD_W, h: CHECK_CARD_H });
    }
    return { cols, rows, gx, gy, cards, A: 0, B: cols - 1, C: (rows - 1) * cols };
}

export function sheetsFitPage(page: PageSize): boolean {
    const min = page.widthMm > page.heightMm ? MIN_SHEET_LANDSCAPE : MIN_SHEET_PORTRAIT;
    return page.widthMm >= min.widthMm && page.heightMm >= min.heightMm && checkSheetGrid(page) !== null;
}

/** Centre of each fine comb (where pair 0 sits), in the order A across, A up-down, B..., C... */
export function checkCombSites(page: PageSize): ReadingSite[] {
    const g = checkSheetGrid(page);
    if (!g) return [];
    const a = g.cards[g.A];
    const b = g.cards[g.B];
    const c = g.cards[g.C];
    const cw = CHECK_CARD_W;
    const ch = CHECK_CARD_H;
    return [
        { site: "A", axis: "across", x: a.x + cw / 2, y: a.y + 17 },
        { site: "A", axis: "updown", x: a.x + 13, y: a.y + 60 },
        { site: "B", axis: "across", x: b.x + cw / 2, y: b.y + 17 },
        { site: "B", axis: "updown", x: b.x + cw - 9, y: b.y + 60 },
        { site: "C", axis: "across", x: c.x + cw / 2, y: c.y + ch - 12 },
        { site: "C", axis: "updown", x: c.x + 13, y: c.y + 32 },
    ];
}

export interface FitResult {
    model: PrinterModel;
    /** Cancels `model` */
    correction: Correction;
    /** Model minus reading at each site (mm), in the order of the sites */
    residuals: number[];
    rmsMm: number;
}

/** Gaussian elimination with partial pivoting; null when singular. */
function solve(a: number[][], b: number[]): number[] | null {
    const n = b.length;
    const m = a.map((row, i) => [...row, b[i]]);
    for (let col = 0; col < n; col++) {
        let piv = col;
        for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[piv][col])) piv = r;
        if (Math.abs(m[piv][col]) < 1e-12) return null;
        [m[col], m[piv]] = [m[piv], m[col]];
        for (let r = col + 1; r < n; r++) {
            const f = m[r][col] / m[col][col];
            for (let k = col; k <= n; k++) m[r][k] -= f * m[col][k];
        }
    }
    const x = new Array<number>(n).fill(0);
    for (let r = n - 1; r >= 0; r--) {
        let s = m[r][n];
        for (let k = r + 1; k < n; k++) s -= m[r][k] * x[k];
        x[r] = s / m[r][r];
    }
    return x;
}

function designRow(site: ReadingSite, page: PageSize): number[] {
    const u = site.x - page.widthMm / 2;
    const v = site.y - page.heightMm / 2;
    return site.axis === "across" ? [1, 0, -v, u, 0] : [0, 1, u, 0, v];
}

/**
 * Least-squares fit of the five parameters to the displacements read at `sites` (+ right / + down).
 * The model still includes any correction the sheet was printed with; fitPrinter takes it out.
 */
export function fitDisplacement(values: number[], sites: ReadingSite[], page: PageSize): { model: PrinterModel; residuals: number[]; rmsMm: number } | null {
    if (values.length !== sites.length || values.length < 5) return null;
    const rows = sites.map((s) => designRow(s, page));
    const ata = Array.from({ length: 5 }, () => new Array<number>(5).fill(0));
    const atb = new Array<number>(5).fill(0);
    rows.forEach((r, i) => {
        for (let j = 0; j < 5; j++) {
            atb[j] += r[j] * values[i];
            for (let k = 0; k < 5; k++) ata[j][k] += r[j] * r[k];
        }
    });
    const x = solve(ata, atb);
    if (!x) return null;
    const residuals = rows.map((r, i) => r.reduce((s, v, j) => s + v * x[j], 0) - values[i]);
    const rmsMm = Math.sqrt(residuals.reduce((s, r) => s + r * r, 0) / residuals.length);
    return { model: { tx: x[0], ty: x[1], th: x[2], ex: x[3], ey: x[4] }, residuals, rmsMm };
}

/**
 * Fits the printer from readings on a sheet whose back was drawn through the front-view map
 * `sheetMap`. The readings measure f after sheetMap, so its inverse is composed out.
 */
export function fitPrinter(values: number[], sites: ReadingSite[], page: PageSize, sheetMap: Affine = AFFINE_IDENTITY): FitResult | null {
    const fit = fitDisplacement(values, sites, page);
    if (!fit) return null;
    const composite = modelAffine(fit.model, page);
    const model = affineToModel(compose(composite, invert(sheetMap)), page);
    return { model, correction: modelToCorrection(model), residuals: fit.residuals, rmsMm: fit.rmsMm };
}

/** Readings as six numbers in site order, or null while any is missing. */
export function readingValues(r: SiteReadings): number[] | null {
    const out: number[] = [];
    for (const s of SITES) {
        const [a, u] = r[s];
        if (a === null || u === null || !Number.isFinite(a) || !Number.isFinite(u)) return null;
        out.push(a, u);
    }
    return out;
}

/** The front-view map the test sheet's back is drawn through. */
export function testSheetMap(page: PageSize, opts: { correction?: Correction | null; preShift?: { xMm: number; yMm: number } | null } = {}): Affine {
    const g = opts.correction ? correctionMatrix(opts.correction, page) : [...AFFINE_IDENTITY] as Affine;
    const ps = opts.preShift;
    return ps && (ps.xMm || ps.yMm) ? compose(translation(ps.xMm, ps.yMm), g) : g;
}

/** Null while a reading is missing or past the end of its scale. */
export function fitTestReadings(
    readings: SiteReadings,
    page: PageSize,
    opts: { correction?: Correction | null; preShift?: { xMm: number; yMm: number } | null } = {},
): FitResult | null {
    const values = readingValues(readings);
    if (!values || values.some((v) => Math.abs(v) > RULER_RANGE_MM)) return null;
    return fitPrinter(values, testReadingSites(page), page, testSheetMap(page, opts));
}

export function roundToStep(v: number, step = READING_STEP_MM): number {
    return clean(Math.round(v / step) * step);
}

/**
 * Simulation: exact test-sheet readings of a known printer `truth` when the back is drawn through
 * `sheetMap`. Values beyond the scale are not clamped.
 */
export function exactTestReadings(truth: PrinterModel, page: PageSize, sheetMap: Affine = AFFINE_IDENTITY): SiteReadings {
    const L = compose(modelAffine(truth, page), sheetMap);
    const out = {} as SiteReadings;
    for (const s of testSheetSites(page)) {
        // The back line x = x0 is read where it crosses y0 + 2
        const x0 = s.across.x;
        const yb = s.across.y + 2;
        const t = (yb - L[1] * x0 - L[5]) / L[3];
        const across = apply(L, x0, t).x - x0;
        // The back line y = y0 is read where it crosses x0 + 2
        const y0 = s.updown.y;
        const xb = s.updown.x + 2;
        const u = (xb - L[2] * y0 - L[4]) / L[0];
        const updown = apply(L, u, y0).y - y0;
        out[s.site] = [across, updown];
    }
    return out;
}

export function roundReadings(r: SiteReadings, step = READING_STEP_MM): SiteReadings {
    const out = {} as SiteReadings;
    for (const s of SITES) {
        const [a, u] = r[s];
        out[s] = [a === null ? null : roundToStep(a, step), u === null ? null : roundToStep(u, step)];
    }
    return out;
}

/** Check sheet pairs as displacements in mm, in site order; null while any is missing. */
export function fineValues(a: Pick<FineAttempt, Site>): number[] | null {
    const out: number[] = [];
    for (const s of SITES) {
        const [x, y] = a[s];
        if (x === null || y === null) return null;
        out.push(x * COMB_STEP_MM, y * COMB_STEP_MM);
    }
    return out;
}

/** Refines a correction with the fine readings of the check sheet printed with it. */
export function refineCorrection(sheetCorrection: Correction, fine: Pick<FineAttempt, Site>, page: PageSize): FitResult | null {
    const values = fineValues(fine);
    if (!values) return null;
    return fitPrinter(values, checkCombSites(page), page, correctionMatrix(sheetCorrection, page));
}

/** Simulation: the pairs that line up on a check sheet with `sheetCorrection` printed by `truth`. */
export function exactFineReadings(truth: PrinterModel, sheetCorrection: Correction, page: PageSize): Pick<FineAttempt, Site> {
    const L = compose(modelAffine(truth, page), correctionMatrix(sheetCorrection, page));
    const sites = checkCombSites(page);
    const pairs: number[] = sites.map((s) => {
        const p = apply(L, s.x, s.y);
        const d = s.axis === "across" ? p.x - s.x : p.y - s.y;
        return Math.max(-COMB_PAIRS, Math.min(COMB_PAIRS, clean(Math.round(d / COMB_STEP_MM))));
    });
    return { A: [pairs[0], pairs[1]], B: [pairs[2], pairs[3]], C: [pairs[4], pairs[5]] };
}

export function finePassed(fine: Pick<FineAttempt, Site>): boolean {
    for (const s of SITES) {
        for (const k of fine[s]) if (k === null || Math.abs(k) > RULES.finePassPairs) return false;
    }
    return true;
}

export interface AttemptsSummary {
    /** Largest change in the printer's own placement between any two check sheets (mm) */
    spreadMm: number;
    /** Index of the check sheet with the smallest residual */
    best: number;
    /** Mean distance of the best sheet's readings from zero (mm) */
    bestMeanMm: number;
    bestRmsMm: number;
    /** Two consecutive sheets differ by more than 0.5 mm */
    varies: boolean;
    /** RULES.maxAttempts reached, or `varies`: offer the best sheet */
    stuck: boolean;
}

/**
 * Compares the check sheets read so far by the printer error each one implies (its readings with
 * its own correction taken out), measured at the combs.
 */
export function summarizeAttempts(attempts: FineAttempt[], page: PageSize, fallback: Correction = NO_CORRECTION): AttemptsSummary | null {
    const read = attempts
        .map((a, i) => ({ a, i, values: fineValues(a) }))
        .filter((x): x is { a: FineAttempt; i: number; values: number[] } => x.values !== null);
    if (read.length === 0) return null;
    const sites = checkCombSites(page);
    const placed = read.map(({ a }) => {
        const fit = refineCorrection(a.correction ?? fallback, a, page);
        return fit ? fit.model : null;
    });
    const at = (m: PrinterModel | null) => sites.map((s) => (m ? landing(m, page, s.x, s.y) : null));
    const spots = placed.map(at);
    const gap = (i: number, j: number) => {
        let worst = 0;
        spots[i].forEach((p, k) => {
            const q = spots[j][k];
            if (p && q) worst = Math.max(worst, Math.hypot(p.x - q.x, p.y - q.y));
        });
        return worst;
    };
    let spreadMm = 0;
    let varies = false;
    for (let i = 0; i < read.length; i++) {
        for (let j = i + 1; j < read.length; j++) spreadMm = Math.max(spreadMm, gap(i, j));
        if (i > 0 && read[i].i === read[i - 1].i + 1 && gap(i - 1, i) > RULES.sheetSpreadMm) varies = true;
    }
    let best = 0;
    let bestRms = Infinity;
    let bestMean = Infinity;
    read.forEach(({ values }, k) => {
        const rms = Math.sqrt(values.reduce((s, v) => s + v * v, 0) / values.length);
        const mean = values.reduce((s, v) => s + Math.abs(v), 0) / values.length;
        if (rms < bestRms - 1e-12) {
            bestRms = rms;
            bestMean = mean;
            best = k;
        }
    });
    return {
        spreadMm,
        best: read[best].i,
        bestMeanMm: bestMean,
        bestRmsMm: bestRms,
        varies,
        stuck: varies || attempts.length >= RULES.maxAttempts,
    };
}

export type ScaleSide = "left" | "right" | "up" | "down";

export interface OutOfScale { site: Site; axis: ReadingAxis; side: ScaleSide }

export interface ReadingRef { site: Site; axis: ReadingAxis }

/** Stops the user before the check sheet. */
export type ReadingsProblem =
    /** One reading taken on the wrong side: flipping its sign makes everything plausible */
    | { code: "single-flip"; site: Site; axis: ReadingAxis; value: number; suggested: number; fit: FitResult }
    /** Manual two-sided, size off by more than 2 %: probably one page printed scaled */
    | { code: "manual-size"; sizePct: number }
    /** The readings do not fit together and no single flip explains it; worst first */
    | { code: "disagree"; rmsMm: number; worst: Array<ReadingRef & { residualMm: number }> };

/** Does not stop the user. */
export type ReadingsNote =
    | { code: "large-shift"; shiftMm: number }
    | { code: "large-turn"; turnDeg: number };

export interface ReadingsCheck {
    /** All six readings are set */
    complete: boolean;
    outOfScale: OutOfScale[];
    /** Set when complete and in range */
    fit: FitResult | null;
    /** Axes whose size difference is over 0.5 % */
    implausibleSize: Array<"x" | "y">;
    problem: ReadingsProblem | null;
    notes: ReadingsNote[];
    ok: boolean;
}

/**
 * How far a fit is from a real printer (0: plausible). `withTurn` also counts a large turn; used
 * only to rank candidate flips, since a large turn alone is a soft note, not a suspect reading.
 */
function plausibility(m: PrinterModel, rms: number, withTurn = false): number {
    let score = 0;
    score += Math.max(0, rms - RULES.rmsLimitMm) / RULES.rmsLimitMm;
    score += Math.max(0, Math.abs(m.ex) - RULES.sizeLimit) / (RULES.sizeLimit / 2);
    score += Math.max(0, Math.abs(m.ey) - RULES.sizeLimit) / (RULES.sizeLimit / 2);
    if (withTurn) score += Math.max(0, Math.abs(m.th / DEG) - RULES.largeTurnDeg) / (RULES.largeTurnDeg / 2);
    return score;
}

const ORDER: ReadingRef[] = SITES.flatMap((site) => [
    { site, axis: "across" as const },
    { site, axis: "updown" as const },
]);

function withValue(r: SiteReadings, ref: ReadingRef, v: number): SiteReadings {
    const out: SiteReadings = { A: [...r.A], B: [...r.B], C: [...r.C] };
    out[ref.site][ref.axis === "across" ? 0 : 1] = v;
    return out;
}

export function checkReadings(
    readings: SiteReadings,
    page: PageSize,
    opts: { mode?: DuplexMode; correction?: Correction | null; preShift?: { xMm: number; yMm: number } | null } = {},
): ReadingsCheck {
    const outOfScale: OutOfScale[] = [];
    let complete = true;
    for (const ref of ORDER) {
        const v = readings[ref.site][ref.axis === "across" ? 0 : 1];
        if (v === null || !Number.isFinite(v)) { complete = false; continue; }
        if (Math.abs(v) > RULER_RANGE_MM) {
            const side: ScaleSide = ref.axis === "across" ? (v > 0 ? "right" : "left") : (v > 0 ? "down" : "up");
            outOfScale.push({ ...ref, side });
        }
    }
    const empty: ReadingsCheck = { complete, outOfScale, fit: null, implausibleSize: [], problem: null, notes: [], ok: false };
    if (!complete || outOfScale.length > 0) return empty;
    const fitOpts = { correction: opts.correction, preShift: opts.preShift };
    const fit = fitTestReadings(readings, page, fitOpts);
    if (!fit) return empty;

    const implausibleSize: Array<"x" | "y"> = [];
    if (Math.abs(fit.model.ex) > RULES.sizeLimit) implausibleSize.push("x");
    if (Math.abs(fit.model.ey) > RULES.sizeLimit) implausibleSize.push("y");

    let problem: ReadingsProblem | null = null;
    if (plausibility(fit.model, fit.rmsMm) > 0) {
        let best: { ref: ReadingRef; value: number; fit: FitResult; score: number; rank: number } | null = null;
        for (const ref of ORDER) {
            const value = readings[ref.site][ref.axis === "across" ? 0 : 1] as number;
            if (value === 0) continue;
            const trial = fitTestReadings(withValue(readings, ref, -value), page, fitOpts);
            if (!trial) continue;
            const score = plausibility(trial.model, trial.rmsMm);
            const rank = score + plausibility(trial.model, trial.rmsMm, true);
            if (!best || rank < best.rank - 1e-12 || (Math.abs(rank - best.rank) <= 1e-12 && trial.rmsMm < best.fit.rmsMm)) {
                best = { ref, value, fit: trial, score, rank };
            }
        }
        const sizeOff = implausibleSize.length > 0;
        const maxSize = Math.max(Math.abs(fit.model.ex), Math.abs(fit.model.ey));
        if (best && best.score === 0) {
            problem = { code: "single-flip", site: best.ref.site, axis: best.ref.axis, value: best.value, suggested: -best.value, fit: best.fit };
        } else if (opts.mode === "manual" && maxSize > RULES.manualSizeLimit) {
            problem = { code: "manual-size", sizePct: (Math.abs(fit.model.ex) >= Math.abs(fit.model.ey) ? fit.model.ex : fit.model.ey) * 100 };
        } else if (sizeOff || fit.rmsMm > RULES.rmsLimitMm) {
            const worst = ORDER.map((ref, i) => ({ ...ref, residualMm: fit.residuals[i] }))
                .sort((a, b) => Math.abs(b.residualMm) - Math.abs(a.residualMm));
            const marked = worst.filter((w) => Math.abs(w.residualMm) > RULES.rmsLimitMm);
            problem = { code: "disagree", rmsMm: fit.rmsMm, worst: marked.length >= 2 ? marked : worst.slice(0, 2) };
        }
    }

    const notes: ReadingsNote[] = [];
    if (!problem) {
        const shift = Math.hypot(fit.model.tx, fit.model.ty);
        if ((opts.mode ?? "automatic") === "automatic" && shift > RULES.largeShiftMm) notes.push({ code: "large-shift", shiftMm: shift });
        const turn = fit.model.th / DEG;
        if (Math.abs(turn) > RULES.largeTurnDeg) notes.push({ code: "large-turn", turnDeg: turn });
    }
    return { complete, outOfScale, fit, implausibleSize, problem, notes, ok: problem === null };
}

/**
 * Shift for a new test sheet when a line falls past the end of a scale: 8 mm the other way.
 * Readings of that sheet must be fitted with the same preShift.
 */
export function preShiftFor(outOfScale: OutOfScale[]): { xMm: number; yMm: number } {
    let xMm = 0;
    let yMm = 0;
    for (const o of outOfScale) {
        if (o.side === "right") xMm = -RULER_RANGE_MM;
        else if (o.side === "left") xMm = RULER_RANGE_MM;
        else if (o.side === "down") yMm = -RULER_RANGE_MM;
        else yMm = RULER_RANGE_MM;
    }
    return { xMm, yMm };
}

/**
 * Live estimate while readings come in: the full fit once all six are in range, before that the
 * mean shift so far. Null with no reading at all.
 */
export function estimateFromPartial(
    readings: SiteReadings,
    page: PageSize,
    opts: { preShift?: { xMm: number; yMm: number } | null } = {},
): PrinterModel | null {
    const full = fitTestReadings(readings, page, { preShift: opts.preShift });
    if (full) return full.model;
    const across: number[] = [];
    const updown: number[] = [];
    for (const s of SITES) {
        const [a, u] = readings[s];
        if (a !== null && Number.isFinite(a) && Math.abs(a) <= RULER_RANGE_MM) across.push(a);
        if (u !== null && Number.isFinite(u) && Math.abs(u) <= RULER_RANGE_MM) updown.push(u);
    }
    if (across.length === 0 && updown.length === 0) return null;
    const mean = (v: number[]) => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0);
    const ps = opts.preShift ?? { xMm: 0, yMm: 0 };
    return {
        tx: across.length ? clean(mean(across) - ps.xMm) : 0,
        ty: updown.length ? clean(mean(updown) - ps.yMm) : 0,
        th: 0,
        ex: 0,
        ey: 0,
    };
}

export { mirrorAxisFor } from "./geometry";
export type { FlipEdge, MirrorAxis };
