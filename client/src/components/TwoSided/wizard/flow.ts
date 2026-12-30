/**
 * Step logic of the two-sided printing setup, as pure functions from profile to profile.
 * The draft is a PrinterProfile with status "incomplete": `setup.step` is the step (1 to 7; the welcome is
 * never stored) and `setup.answers` holds this module's Answers.
 */
import {
    NO_CORRECTION, RULER_RANGE_MM, checkReadings, finePassed, preShiftFor, summarizeAttempts,
    type OutOfScale, type PageSize, type ReadingsCheck, type ReadingsProblem,
} from "@/helpers/duplex/model";
import { summarizePinTries, type PinTry } from "@/helpers/duplex/pinChecks";
import {
    emptyReadings, paperInfo, profilePage, uniqueProfileName, withBestAttempt, withFineAttempt, withPinCheck, withReadings,
} from "@/helpers/duplex/profile";
import {
    SITES, type Correction, type FinePair, type FlipEdge, type ManualFeed, type PrinterProfile, type ReadingAxis,
    type ReadingMethod, type Site, type SiteReadings,
} from "@/helpers/duplex/types";
import { paperName } from "./format";
import { S } from "./strings";

/** The view inside a step. Step 3: main, reinsert (manual). Step 5: main, result. Step 6: main, fine, pin, stuck. */
export type Sub = "main" | "reinsert" | "result" | "fine" | "pin" | "stuck";
export type SizeAnswer = "fits" | "no";
export type FlipAnswer = "upright" | "upside" | "none" | "same";
export type VerifyAnswer = "ok" | "close" | "worse";
export type PrinterChoice = "long" | "short" | "manual";
export type FineDraft = Record<Site, FinePair>;
export type Shift = { xMm: number; yMm: number };

export interface Answers {
    sub: Sub;
    /** The place being read, at step 5 and in the pin check */
    site: Site;
    /** Manual mode: the tray question was answered */
    feedChosen: boolean;
    /** sheetKey of each downloaded sheet */
    downloaded: string[];
    size: SizeAnswer | null;
    flip: FlipAnswer | null;
    /** Deliberate shift of the test sheet's back, used when a line fell past the end of a scale */
    preShift: Shift | null;
    verify: VerifyAnswer | null;
    /** Pairs read on the current check sheet */
    fine: FineDraft;
    /** Thick card: holes read on the current corrected test sheet */
    pinRead: SiteReadings;
    /** Thick card: every corrected test sheet read so far */
    pinTries: PinTry[];
    /** readingsKey of the readings the user confirmed after a warning */
    kept: string | null;
    name: string | null;
    useDefault: boolean;
}

export const EMPTY_FINE: FineDraft = { A: [null, null], B: [null, null], C: [null, null] };
const ZERO_FINE: FineDraft = { A: [0, 0], B: [0, 0], C: [0, 0] };
const ZERO_READINGS: SiteReadings = { A: [0, 0], B: [0, 0], C: [0, 0] };

export const DEFAULT_ANSWERS: Answers = {
    sub: "main",
    site: "A",
    feedChosen: false,
    downloaded: [],
    size: null,
    flip: null,
    preShift: null,
    verify: null,
    fine: EMPTY_FINE,
    pinRead: emptyReadings(),
    pinTries: [],
    kept: null,
    name: null,
    useDefault: true,
};

// Stored answers are untyped JSON, so every field is checked

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const oneOf = <T extends string>(v: unknown, values: readonly T[], fallback: T): T => (values.includes(v as T) ? (v as T) : fallback);
const oneOfOrNull = <T extends string>(v: unknown, values: readonly T[]): T | null => (values.includes(v as T) ? (v as T) : null);
const numOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function pairs(v: unknown): Record<Site, [number | null, number | null]> | null {
    if (!isObj(v)) return null;
    const out = {} as Record<Site, [number | null, number | null]>;
    for (const s of SITES) {
        const p = v[s];
        if (!Array.isArray(p) || p.length !== 2) return null;
        out[s] = [numOrNull(p[0]), numOrNull(p[1])];
    }
    return out;
}

function shift(v: unknown): Shift | null {
    if (!isObj(v)) return null;
    const x = numOrNull(v.xMm) ?? 0;
    const y = numOrNull(v.yMm) ?? 0;
    return x || y ? { xMm: x, yMm: y } : null;
}

function correction(v: unknown): Correction | null {
    if (!isObj(v)) return null;
    const keys = ["shiftXmm", "shiftYmm", "turnDeg", "sizeXpct", "sizeYpct"] as const;
    if (!keys.every((k) => numOrNull(v[k]) !== null)) return null;
    return { shiftXmm: v.shiftXmm as number, shiftYmm: v.shiftYmm as number, turnDeg: v.turnDeg as number, sizeXpct: v.sizeXpct as number, sizeYpct: v.sizeYpct as number };
}

export function answersOf(p: PrinterProfile | null | undefined): Answers {
    const a = p?.setup?.answers;
    if (!isObj(a)) return { ...DEFAULT_ANSWERS };
    const tries: PinTry[] = [];
    if (Array.isArray(a.pinTries)) {
        for (const t of a.pinTries) {
            if (!isObj(t)) continue;
            const c = correction(t.correction);
            const r = pairs(t.readings);
            if (c && r) tries.push({ correction: c, readings: r });
        }
    }
    return {
        sub: oneOf(a.sub, ["main", "reinsert", "result", "fine", "pin", "stuck"] as const, "main"),
        site: oneOf(a.site, SITES, "A"),
        feedChosen: a.feedChosen === true,
        downloaded: Array.isArray(a.downloaded) ? a.downloaded.filter((k): k is string => typeof k === "string") : [],
        size: oneOfOrNull(a.size, ["fits", "no"] as const),
        flip: oneOfOrNull(a.flip, ["upright", "upside", "none", "same"] as const),
        preShift: shift(a.preShift),
        verify: oneOfOrNull(a.verify, ["ok", "close", "worse"] as const),
        fine: pairs(a.fine) ?? EMPTY_FINE,
        pinRead: pairs(a.pinRead) ?? emptyReadings(),
        pinTries: tries,
        kept: typeof a.kept === "string" ? a.kept : null,
        name: typeof a.name === "string" ? a.name : null,
        useDefault: a.useDefault !== false,
    };
}

export function patch(p: PrinterProfile, a: Partial<Answers>): PrinterProfile {
    const setup = p.setup ?? { step: 1 };
    const answers: Answers = { ...answersOf(p), ...a };
    return { ...p, setup: { ...setup, answers: answers as unknown as Record<string, unknown> } };
}

/** Moves to a step; the view inside it is "main" unless given. */
export function go(p: PrinterProfile, step: number, a: Partial<Answers> = {}): PrinterProfile {
    const q = patch(p, { sub: "main", ...a });
    return { ...q, setup: { ...q.setup!, step } };
}

export function stepOf(p: PrinterProfile): number {
    return Math.max(1, Math.min(7, Math.round(p.setup?.step ?? 1)));
}

// Sheets

export function pageOf(p: PrinterProfile): PageSize {
    return profilePage(p);
}

/** Identifies a sheet by everything that changes its content, so "Downloaded" refers to that exact file. */
export function sheetKey(kind: "test" | "check" | "pin", p: PrinterProfile): string {
    const a = answersOf(p);
    const base = `${kind}|${p.paper.widthMm}x${p.paper.heightMm}|${p.duplex.flip}`;
    if (kind === "test") return `${base}|${a.preShift ? `${a.preShift.xMm},${a.preShift.yMm}` : "0,0"}`;
    const c = p.correction;
    return `${base}|${attemptNumber(p)}|${[c.shiftXmm, c.shiftYmm, c.turnDeg, c.sizeXpct, c.sizeYpct].map((v) => v.toFixed(4)).join(",")}`;
}

export function isDownloaded(p: PrinterProfile, key: string): boolean {
    return answersOf(p).downloaded.includes(key);
}

export function markDownloaded(p: PrinterProfile, key: string): PrinterProfile {
    const a = answersOf(p);
    return a.downloaded.includes(key) ? p : patch(p, { downloaded: [...a.downloaded, key] });
}

// Steps 1 and 2: printer and paper

export function printerChoice(p: PrinterProfile): PrinterChoice {
    return p.duplex.mode === "manual" ? "manual" : p.duplex.flip;
}

/** Clears everything read from the printed sheets, for a new test sheet. Keeps the printer, the paper and the tray. */
export function resetPrinted(p: PrinterProfile): PrinterProfile {
    const cleared = { ...withReadings(p, emptyReadings()), correction: { ...NO_CORRECTION } };
    return patch(cleared, {
        site: "A", size: null, flip: null, verify: null, fine: EMPTY_FINE, pinRead: emptyReadings(), pinTries: [], kept: null,
    });
}

export function choosePrinter(p: PrinterProfile, choice: PrinterChoice): PrinterProfile {
    if (printerChoice(p) === choice) return p;
    const duplex: PrinterProfile["duplex"] = choice === "manual"
        ? { mode: "manual", flip: "long", manual: p.duplex.manual ?? { feed: "front", backOrder: "same" } }
        : { mode: "automatic", flip: choice, manual: null };
    return resetPrinted({ ...p, duplex });
}

export function chooseReading(p: PrinterProfile, reading: ReadingMethod): PrinterProfile {
    return p.paper.reading === reading ? p : { ...p, paper: { ...p.paper, reading } };
}

export function samePage(a: PageSize, b: PageSize): boolean {
    return Math.abs(a.widthMm - b.widthMm) <= 0.5 && Math.abs(a.heightMm - b.heightMm) <= 0.5;
}

/**
 * A new setup is measured on the project's page, which may have changed since the draft began;
 * a recalibration keeps the profile's paper.
 */
export function paperNext(p: PrinterProfile, projectPage: PageSize): PrinterProfile {
    let q = p;
    if (!p.setup?.replaces && !samePage(pageOf(p), projectPage)) {
        const info = paperInfo(projectPage.widthMm, projectPage.heightMm);
        q = resetPrinted({ ...p, paper: { ...p.paper, size: info.name, widthMm: projectPage.widthMm, heightMm: projectPage.heightMm } });
    }
    return go(q, 3);
}

// Step 3: print the test sheet

export function printNext(p: PrinterProfile): PrinterProfile {
    return p.duplex.mode === "manual" ? go(p, 3, { sub: "reinsert" }) : go(p, 4);
}

export function chooseFeed(p: PrinterProfile, feed: ManualFeed): PrinterProfile {
    const manual = { feed, backOrder: p.duplex.manual?.backOrder ?? "same" as const };
    return patch({ ...p, duplex: { ...p.duplex, manual } }, { feedChosen: true });
}

export function reinsertNext(p: PrinterProfile): PrinterProfile {
    return go(patch(p, { feedChosen: true }), 4);
}

export function clearPreShift(p: PrinterProfile): PrinterProfile {
    return answersOf(p).preShift ? resetPrinted(patch(p, { preShift: null })) : p;
}

// Step 4: check the print

export function checkPasses(p: PrinterProfile): boolean {
    const a = answersOf(p);
    return a.size === "fits" && a.flip === "upright";
}

export function checkNext(p: PrinterProfile): PrinterProfile {
    return go(p, 5, { site: nextSite(p.measurement.readings, null) ?? "A" });
}

/** Back to step 3 for a new print, dropping the old sheet's answers and readings. `flip` applies to automatic mode only. */
export function printAgain(p: PrinterProfile, flip?: FlipEdge): PrinterProfile {
    const q = flip && flip !== p.duplex.flip && p.duplex.mode === "automatic" ? { ...p, duplex: { ...p.duplex, flip } } : p;
    return go(resetPrinted(q), 3);
}

// Step 5: read the marks

const idx = (axis: ReadingAxis) => (axis === "across" ? 0 : 1);

export function readingsKey(r: SiteReadings): string {
    return SITES.map((s) => r[s].map((v) => (v === null ? "-" : v)).join(",")).join(";");
}

export function setReading(p: PrinterProfile, site: Site, axis: ReadingAxis, v: number | null): PrinterProfile {
    const r: SiteReadings = { A: [...p.measurement.readings.A], B: [...p.measurement.readings.B], C: [...p.measurement.readings.C] };
    r[site][idx(axis)] = v;
    return withReadings(p, r, { preShift: answersOf(p).preShift });
}

export function readingsCheck(p: PrinterProfile): ReadingsCheck {
    return checkReadings(p.measurement.readings, pageOf(p), { mode: p.duplex.mode, preShift: answersOf(p).preShift });
}

export function siteComplete(r: SiteReadings, s: Site): boolean {
    return r[s][0] !== null && r[s][1] !== null;
}

export function siteInRange(r: SiteReadings, s: Site): boolean {
    return r[s].every((v) => v === null || Math.abs(v) <= RULER_RANGE_MM);
}

export function needsWork(r: SiteReadings, s: Site): boolean {
    return !siteComplete(r, s) || !siteInRange(r, s);
}

export function readCount(r: SiteReadings): number {
    return SITES.reduce((n, s) => n + r[s].filter((v) => v !== null).length, 0);
}

export function sitesRead(r: SiteReadings): number {
    return SITES.filter((s) => siteComplete(r, s) && siteInRange(r, s)).length;
}

/** The next place after `from` (wrapping) that needs work, or null when no other does. */
export function nextSite(r: SiteReadings, from: Site | null): Site | null {
    const start = from ? SITES.indexOf(from) + 1 : 0;
    for (let i = 0; i < SITES.length; i++) {
        const s = SITES[(start + i) % SITES.length];
        if (s !== from && needsWork(r, s)) return s;
    }
    return null;
}

export function readFooter(p: PrinterProfile): { label: string; enabled: boolean; target: Site | null } {
    const a = answersOf(p);
    const r = p.measurement.readings;
    const target = nextSite(r, a.site);
    return { label: target ? S.w5NextSite(target) : S.w5NextDone, enabled: !needsWork(r, a.site), target };
}

export function readNext(p: PrinterProfile): PrinterProfile {
    const { target, enabled } = readFooter(p);
    if (!enabled) return p;
    return target ? patch(p, { site: target }) : go(p, 5, { sub: "result" });
}

export function outOfScale(p: PrinterProfile): OutOfScale[] {
    return readingsCheck(p).outOfScale;
}

/**
 * The shift for a new test sheet that brings every line back onto its scale. Null when nothing is past an end,
 * or when the sheet is already shifted on that axis: then the print settings are the problem, not the printer.
 */
export function shiftForOut(p: PrinterProfile): Shift | null {
    const out = outOfScale(p);
    if (out.length === 0) return null;
    const cur = answersOf(p).preShift ?? { xMm: 0, yMm: 0 };
    const want = preShiftFor(out);
    if ((want.xMm && cur.xMm) || (want.yMm && cur.yMm)) return null;
    return { xMm: want.xMm || cur.xMm, yMm: want.yMm || cur.yMm };
}

export function printShifted(p: PrinterProfile): PrinterProfile {
    const ps = shiftForOut(p);
    if (!ps) return p;
    return go(resetPrinted(patch(p, { preShift: ps })), 3);
}

// Step 5: the result

export interface ResultView {
    check: ReadingsCheck;
    /** Null also when the user confirmed these readings */
    problem: ReadingsProblem | null;
    canGoOn: boolean;
}

export function resultView(p: PrinterProfile): ResultView {
    const check = readingsCheck(p);
    const kept = answersOf(p).kept === readingsKey(p.measurement.readings);
    const problem = kept ? null : check.problem;
    const canGoOn = check.complete && check.outOfScale.length === 0 && check.fit !== null && problem === null;
    return { check, problem, canGoOn };
}

/** Fixes a reading entered on the wrong side of 0. */
export function applySuggestion(p: PrinterProfile): PrinterProfile {
    const { problem } = resultView(p);
    if (!problem || problem.code !== "single-flip") return p;
    return setReading(p, problem.site, problem.axis, problem.suggested);
}

export function keepReadings(p: PrinterProfile): PrinterProfile {
    return patch(p, { kept: readingsKey(p.measurement.readings) });
}

export function rereadSite(p: PrinterProfile, site: Site): PrinterProfile {
    return go(p, 5, { site });
}

export function readAgain(p: PrinterProfile): PrinterProfile {
    return go(p, 5, { site: "A" });
}

export function resultNext(p: PrinterProfile): PrinterProfile {
    if (!resultView(p).canGoOn) return p;
    return go(p, 6, { verify: null, fine: EMPTY_FINE, pinRead: emptyReadings() });
}

// Step 6: verify

export function usesPins(p: PrinterProfile): boolean {
    return p.paper.reading === "pin";
}

/** Number of the current check sheet (or corrected test sheet), from 1. */
export function attemptNumber(p: PrinterProfile): number {
    return (usesPins(p) ? answersOf(p).pinTries.length : p.measurement.fine.length) + 1;
}

/** Back to the readings, with the correction recomputed from them. */
export function verifyWorse(p: PrinterProfile): PrinterProfile {
    const q = withReadings(p, p.measurement.readings, { preShift: answersOf(p).preShift });
    return go(q, 5, { site: "A", verify: null, pinTries: [], fine: EMPTY_FINE, pinRead: emptyReadings() });
}

export function verifyNext(p: PrinterProfile): PrinterProfile {
    const a = answersOf(p);
    if (a.verify === "worse") return verifyWorse(p);
    if (usesPins(p)) {
        if (a.verify === "ok") {
            const r = withPinCheck(p, ZERO_READINGS);
            return go(patch(r.profile, { pinTries: [...a.pinTries, { correction: { ...p.correction }, readings: ZERO_READINGS }] }), 7);
        }
        if (a.verify === "close") return go(p, 6, { sub: "pin", site: "A", pinRead: emptyReadings() });
        return p;
    }
    if (a.verify === "ok") return go(withFineAttempt(p, ZERO_FINE).profile, 7);
    if (a.verify === "close") return go(p, 6, { sub: "fine", fine: EMPTY_FINE });
    return p;
}

export function setFine(p: PrinterProfile, site: Site, axis: ReadingAxis, k: number | null): PrinterProfile {
    const f = answersOf(p).fine;
    const fine: FineDraft = { A: [...f.A], B: [...f.B], C: [...f.C] };
    fine[site][idx(axis)] = k;
    return patch(p, { fine });
}

export function fineComplete(p: PrinterProfile): boolean {
    const f = answersOf(p).fine;
    return SITES.every((s) => f[s][0] !== null && f[s][1] !== null);
}

export function finePasses(p: PrinterProfile): boolean {
    return fineComplete(p) && finePassed(answersOf(p).fine);
}

/** Records the check sheet, then: saves if it passes, prints another, or stops after three. */
export function fineNext(p: PrinterProfile): PrinterProfile {
    if (!fineComplete(p)) return p;
    const r = withFineAttempt(p, answersOf(p).fine);
    if (r.passed) return go(r.profile, 7);
    const summary = summarizeAttempts(r.profile.measurement.fine, pageOf(r.profile), r.profile.correction);
    if (summary?.stuck) return go(r.profile, 6, { sub: "stuck" });
    return go(r.profile, 6, { verify: null, fine: EMPTY_FINE });
}

export function fineOffZero(p: PrinterProfile): boolean {
    const f = answersOf(p).fine;
    return SITES.some((s) => f[s].some((k) => k !== null && k !== 0));
}

/**
 * Treats a passing check sheet (every pair within one step, 0.25 mm) as a miss, so that the remaining offset
 * is corrected too and a new sheet follows.
 */
export function fineCorrectAnyway(p: PrinterProfile): PrinterProfile {
    if (!fineComplete(p) || !fineOffZero(p)) return fineNext(p);
    const r = withFineAttempt(p, answersOf(p).fine, { correctAnyway: true });
    if (r.passed) return go(r.profile, 7);
    const summary = summarizeAttempts(r.profile.measurement.fine, pageOf(r.profile), r.profile.correction);
    if (summary?.stuck) return go(r.profile, 6, { sub: "stuck" });
    return go(r.profile, 6, { verify: null, fine: EMPTY_FINE });
}

export function setPinRead(p: PrinterProfile, site: Site, axis: ReadingAxis, v: number | null): PrinterProfile {
    const pr = answersOf(p).pinRead;
    const r: SiteReadings = { A: [...pr.A], B: [...pr.B], C: [...pr.C] };
    r[site][idx(axis)] = v;
    return patch(p, { pinRead: r });
}

export function pinComplete(p: PrinterProfile): boolean {
    const r = answersOf(p).pinRead;
    return SITES.every((s) => siteComplete(r, s) && siteInRange(r, s));
}

export function pinPasses(p: PrinterProfile): boolean {
    const r = answersOf(p).pinRead;
    return pinComplete(p) && SITES.every((s) => r[s][0] === 0 && r[s][1] === 0);
}

/** fineNext for thick card, on the corrected test sheet. */
export function pinNext(p: PrinterProfile): PrinterProfile {
    if (!pinComplete(p)) return p;
    const a = answersOf(p);
    const tries: PinTry[] = [...a.pinTries, { correction: { ...p.correction }, readings: a.pinRead }];
    const r = withPinCheck(p, a.pinRead);
    if (r.passed) return go(patch(r.profile, { pinTries: tries }), 7);
    const summary = summarizePinTries(tries, pageOf(p));
    if (summary?.stuck) return go(patch(r.profile, { pinTries: tries }), 6, { sub: "stuck" });
    return go(patch(r.profile, { pinTries: tries }), 6, { verify: null, pinRead: emptyReadings(), site: "A" });
}

export function tryOnceMore(p: PrinterProfile): PrinterProfile {
    return go(p, 6, { verify: null, fine: EMPTY_FINE, pinRead: emptyReadings(), site: "A" });
}

export function saveBest(p: PrinterProfile): PrinterProfile {
    if (usesPins(p)) {
        const tries = answersOf(p).pinTries;
        const s = summarizePinTries(tries, pageOf(p));
        const best = s ? tries[s.best] : undefined;
        const q = best ? { ...p, correction: { ...best.correction } } : p;
        return go(withBestAttempt(q), 7);
    }
    return go(withBestAttempt(p), 7);
}

// Step 7: save

export function suggestedName(p: PrinterProfile, existing: PrinterProfile[]): string {
    if (p.name.trim()) return p.name;
    const name = S.w7NameSuggest(paperName(pageOf(p)), usesPins(p));
    return uniqueProfileName(existing.filter((e) => e.id !== p.id && e.id !== p.setup?.replaces), name);
}

// Navigation

/** Where "Back" leads; null when the view has no way back. */
export function back(p: PrinterProfile): PrinterProfile | "welcome" | null {
    const step = stepOf(p);
    const { sub } = answersOf(p);
    switch (step) {
        case 1: return "welcome";
        case 2: return go(p, 1);
        case 3: return sub === "reinsert" ? go(p, 3) : go(p, 2);
        case 4: return p.duplex.mode === "manual" ? go(p, 3, { sub: "reinsert" }) : go(p, 3);
        case 5: return sub === "result" ? readAgain(p) : go(p, 4);
        case 6: return sub === "fine" || sub === "pin" ? go(p, 6) : sub === "stuck" ? null : go(p, 5, { sub: "result" });
        default: return null;
    }
}

/**
 * The step and view a stored draft opens on: the stored ones, unless they are inconsistent
 * (a result without six readings, a fine view on thick card).
 */
export function resumeView(p: PrinterProfile): PrinterProfile {
    let step = stepOf(p);
    const a = answersOf(p);
    const complete = readingsCheck(p).complete;
    if (step >= 6 && !complete) step = 5;
    let sub: Sub = a.sub;
    const ok =
        sub === "main" ||
        (step === 3 && sub === "reinsert" && p.duplex.mode === "manual") ||
        (step === 5 && sub === "result" && complete) ||
        (step === 6 && sub === "fine" && !usesPins(p)) ||
        (step === 6 && sub === "pin" && usesPins(p)) ||
        (step === 6 && sub === "stuck");
    if (!ok) sub = "main";
    if (step === stepOf(p) && sub === a.sub) return p;
    return go(p, step, { sub });
}
