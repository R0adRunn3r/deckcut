/**
 * Printer profiles: updates during the setup, the profile file (`name.deckcut-printer.json`), and
 * which profile an export uses. Pure: callers store the results (store/printerProfiles.ts).
 */
import {
    NO_CORRECTION, correctionMatrix, finePassed, fitTestReadings, refineCorrection, sheetsFitPage, summarizeAttempts,
    type PageSize,
} from "./model";
import {
    PROFILE_FILE_SUFFIX, PROFILE_FORMAT, PROFILE_VERSION, SITES,
    type BackOrder, type Correction, type FineAttempt, type PrinterProfile, type ProfileDuplex, type ProfilePaper,
    type ReadingMethod, type SiteReadings,
} from "./types";

/** Named page sizes, portrait, in millimetres: the app's presets plus A5. */
export const PAPER_SIZES: ReadonlyArray<{ name: string; widthMm: number; heightMm: number; inch: boolean }> = [
    { name: "A4", widthMm: 210, heightMm: 297, inch: false },
    { name: "Letter", widthMm: 215.9, heightMm: 279.4, inch: true },
    { name: "Legal", widthMm: 215.9, heightMm: 355.6, inch: true },
    { name: "A3", widthMm: 297, heightMm: 420, inch: false },
    { name: "Tabloid", widthMm: 279.4, heightMm: 431.8, inch: true },
    { name: "A5", widthMm: 148, heightMm: 210, inch: false },
    { name: "A2", widthMm: 420, heightMm: 594, inch: false },
    { name: "A1", widthMm: 594, heightMm: 841, inch: false },
    { name: "ArchA", widthMm: 228.6, heightMm: 304.8, inch: true },
    { name: "ArchB", widthMm: 304.8, heightMm: 457.2, inch: true },
    { name: "SuperB", widthMm: 330.2, heightMm: 482.6, inch: true },
];

/** Two pages count as the same paper within this distance (mm). */
export const PAPER_TOLERANCE_MM = 0.5;

export interface PaperInfo {
    /** "A4", "Letter", ... or "Custom" */
    name: string;
    landscape: boolean;
    /** An inch size: the test sheet's bar is then 4 in */
    inch: boolean;
    /** Key used by defaultFor: "A4", "A4 landscape", "custom 200.0x250.0" */
    key: string;
}

export function paperInfo(widthMm: number, heightMm: number): PaperInfo {
    const near = (a: number, b: number) => Math.abs(a - b) <= PAPER_TOLERANCE_MM;
    for (const p of PAPER_SIZES) {
        if (near(widthMm, p.widthMm) && near(heightMm, p.heightMm)) return { name: p.name, landscape: false, inch: p.inch, key: p.name };
        if (near(widthMm, p.heightMm) && near(heightMm, p.widthMm)) return { name: p.name, landscape: true, inch: p.inch, key: `${p.name} landscape` };
    }
    return {
        name: "Custom",
        landscape: widthMm > heightMm,
        inch: false,
        key: `custom ${widthMm.toFixed(1)}x${heightMm.toFixed(1)}`,
    };
}

export function paperKey(widthMm: number, heightMm: number): string {
    return paperInfo(widthMm, heightMm).key;
}

/** Whether a profile was measured on this exact page, orientation included. */
export function profileMatchesPage(profile: Pick<PrinterProfile, "paper">, page: PageSize): boolean {
    return Math.abs(profile.paper.widthMm - page.widthMm) <= PAPER_TOLERANCE_MM &&
        Math.abs(profile.paper.heightMm - page.heightMm) <= PAPER_TOLERANCE_MM;
}

export function profilePage(profile: Pick<PrinterProfile, "paper">): PageSize {
    return { widthMm: profile.paper.widthMm, heightMm: profile.paper.heightMm };
}

export function emptyReadings(): SiteReadings {
    return { A: [null, null], B: [null, null], C: [null, null] };
}

function nowIso(): string {
    return new Date().toISOString();
}

function newId(): string {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
        const r = Math.floor(Math.random() * 16);
        return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
    });
}

export interface DraftInit {
    id?: string;
    name?: string;
    widthMm: number;
    heightMm: number;
    reading?: ReadingMethod;
    duplex?: Partial<ProfileDuplex>;
    step?: number;
    answers?: Record<string, unknown>;
}

export function createDraftProfile(init: DraftInit): PrinterProfile {
    const info = paperInfo(init.widthMm, init.heightMm);
    const mode = init.duplex?.mode ?? "automatic";
    const t = nowIso();
    return {
        format: PROFILE_FORMAT,
        version: PROFILE_VERSION,
        id: init.id ?? newId(),
        name: init.name ?? "",
        paper: { size: info.name, widthMm: init.widthMm, heightMm: init.heightMm, reading: init.reading ?? "light" },
        duplex: {
            mode,
            flip: mode === "manual" ? "long" : (init.duplex?.flip ?? "long"),
            manual: mode === "manual" ? (init.duplex?.manual ?? { feed: "front", backOrder: "same" }) : null,
        },
        correction: { ...NO_CORRECTION },
        measurement: { sheet: "test-v1", readings: emptyReadings(), fine: [], rmsMm: null },
        status: "incomplete",
        setup: { step: init.step ?? 0, ...(init.answers ? { answers: init.answers } : {}) },
        createdAt: t,
        checkedAt: null,
        editedByHand: false,
        defaultFor: [],
        notes: "",
        updatedAt: t,
    };
}

function touched(p: PrinterProfile): PrinterProfile {
    const out = { ...p, updatedAt: nowIso() };
    // The measured values are kept only while hand edits are in place
    if (!out.editedByHand) delete out.measuredCorrection;
    return out;
}

const sameCorrection = (a: Correction, b: Correction) =>
    a.shiftXmm === b.shiftXmm && a.shiftYmm === b.shiftYmm && a.turnDeg === b.turnDeg && a.sizeXpct === b.sizeXpct && a.sizeYpct === b.sizeYpct;

type Reached = NonNullable<NonNullable<PrinterProfile["setup"]>["result"]>;

/**
 * A profile in setup stays "incomplete", so exports do not use it, and keeps its future status in
 * setup.result; a saved profile takes the new status at once.
 */
function reach(profile: PrinterProfile, result: Reached | undefined): PrinterProfile {
    if (profile.status === "incomplete") {
        const setup = { ...(profile.setup ?? { step: 0 }) };
        if (result) setup.result = result;
        else delete setup.result;
        return { ...profile, setup };
    }
    return result ? { ...profile, status: result } : profile;
}

/**
 * Stores the test-sheet readings, complete or not. When all six are in range their fit becomes the
 * correction. Check sheets are dropped: they belong to the previous readings.
 */
export function withReadings(
    profile: PrinterProfile,
    readings: SiteReadings,
    opts: { preShift?: { xMm: number; yMm: number } | null } = {},
): PrinterProfile {
    const ps = opts.preShift && (opts.preShift.xMm || opts.preShift.yMm) ? { ...opts.preShift } : null;
    const measurement = { ...profile.measurement, readings, fine: [] as FineAttempt[] };
    if (ps) measurement.preShift = ps;
    else delete measurement.preShift;
    const fit = fitTestReadings(readings, profilePage(profile), { preShift: ps });
    if (!fit) return touched(reach({ ...profile, measurement: { ...measurement, rmsMm: null } }, undefined));
    return touched(reach({
        ...profile,
        correction: fit.correction,
        measurement: { ...measurement, rmsMm: fit.rmsMm },
        editedByHand: false,
        checkedAt: null,
    }, "measured"));
}

/**
 * Records the fine readings of a check sheet printed with the current correction, and refines the
 * correction when it does not pass. `correctAnyway` treats a pass that is not all zeros as a miss.
 */
export function withFineAttempt(
    profile: PrinterProfile,
    fine: Pick<FineAttempt, "A" | "B" | "C">,
    opts: { correctAnyway?: boolean } = {},
): { profile: PrinterProfile; passed: boolean } {
    const page = profilePage(profile);
    const attempt: FineAttempt = { A: [...fine.A], B: [...fine.B], C: [...fine.C], correction: { ...profile.correction }, at: nowIso() };
    const measurement = { ...profile.measurement, fine: [...profile.measurement.fine, attempt] };
    const offZero = (["A", "B", "C"] as const).some((s) => fine[s].some((k) => k !== null && k !== 0));
    if (finePassed(fine) && !(opts.correctAnyway && offZero)) {
        return {
            passed: true,
            profile: touched(reach({ ...profile, measurement, checkedAt: nowIso(), editedByHand: false }, "checked")),
        };
    }
    const refined = refineCorrection(profile.correction, fine, page);
    return {
        passed: false,
        profile: touched(reach({
            ...profile,
            measurement,
            correction: refined ? refined.correction : profile.correction,
            checkedAt: null,
        }, "measured")),
    };
}

/** Thick card: the corrected test sheet read with pins. Passes only when every reading is 0. */
export function withPinCheck(profile: PrinterProfile, readings: SiteReadings): { profile: PrinterProfile; passed: boolean } {
    const zero = SITES.every((s) => readings[s][0] === 0 && readings[s][1] === 0);
    if (zero) {
        return { passed: true, profile: touched(reach({ ...profile, checkedAt: nowIso(), editedByHand: false }, "checked")) };
    }
    const fit = fitTestReadings(readings, profilePage(profile), { correction: profile.correction });
    return { passed: false, profile: touched(reach({ ...profile, correction: fit ? fit.correction : profile.correction, checkedAt: null }, "measured")) };
}

/** Ends the checks with the correction of the best check sheet. */
export function withBestAttempt(profile: PrinterProfile): PrinterProfile {
    const page = profilePage(profile);
    const summary = summarizeAttempts(profile.measurement.fine, page, profile.correction);
    const best = summary ? profile.measurement.fine[summary.best] : undefined;
    return touched(reach({
        ...profile,
        correction: best?.correction ? { ...best.correction } : profile.correction,
        checkedAt: nowIso(),
        editedByHand: false,
    }, "checked-best"));
}

/** Hand edits keep the measured correction aside; typing the measured values back undoes the edit. */
export function withHandCorrection(profile: PrinterProfile, correction: Correction): PrinterProfile {
    if (sameCorrection(profile.correction, correction)) return profile;
    const measured = profile.editedByHand ? profile.measuredCorrection : profile.correction;
    if (measured && sameCorrection(measured, correction)) return withMeasuredCorrection(profile);
    return touched({
        ...profile,
        correction: { ...correction },
        editedByHand: true,
        ...(measured ? { measuredCorrection: { ...measured } } : {}),
    });
}

/** Undoes the hand edits; status and check date are unchanged. */
export function withMeasuredCorrection(profile: PrinterProfile): PrinterProfile {
    if (!profile.editedByHand || !profile.measuredCorrection) return profile;
    return touched({ ...profile, correction: { ...profile.measuredCorrection }, editedByHand: false });
}

/** The check sheet printed with the hand values lined up: they become the checked correction. */
export function withHandCheck(profile: PrinterProfile): PrinterProfile {
    if (profile.status === "incomplete") return profile;
    return touched({ ...profile, status: "checked", checkedAt: nowIso(), editedByHand: false });
}

export function withBackOrder(profile: PrinterProfile, backOrder: BackOrder): PrinterProfile {
    if (profile.duplex.mode !== "manual") return profile;
    const manual = profile.duplex.manual ?? { feed: "front" as const, backOrder: "same" as const };
    if (manual.backOrder === backOrder) return profile;
    return touched({ ...profile, duplex: { ...profile.duplex, manual: { ...manual, backOrder } } });
}

export function finishSetup(profile: PrinterProfile, name: string): PrinterProfile {
    const rest = { ...profile };
    const result = profile.setup?.result;
    delete rest.setup;
    const status = profile.status === "incomplete" ? (result ?? "incomplete") : profile.status;
    return touched({ ...rest, name: name.trim() || profile.name, status });
}

/** A fresh draft with the same printer and paper, which replaces `profile` when saved. */
export function recalibrationDraft(profile: PrinterProfile): PrinterProfile {
    const draft = createDraftProfile({
        name: profile.name,
        widthMm: profile.paper.widthMm,
        heightMm: profile.paper.heightMm,
        reading: profile.paper.reading,
        duplex: profile.duplex,
        step: 1,
    });
    return { ...draft, setup: { step: 1, replaces: profile.id } };
}

export function checkSheetCorrection(profile: PrinterProfile): Correction {
    return { ...profile.correction };
}

export function profileSheetsSupported(profile: Pick<PrinterProfile, "paper">): boolean {
    return sheetsFitPage(profilePage(profile));
}

/** Front view, for previews. */
export function profileCorrectionMatrix(profile: PrinterProfile) {
    return correctionMatrix(profile.correction, profilePage(profile));
}

export type CorrectionSkipped = "no-profile" | "missing-profile" | "paper-mismatch" | "not-measured";

export interface ResolvedProfile {
    profile: PrinterProfile | null;
    /** project: chosen in the project; default: marked default for this paper */
    source: "project" | "default" | "none";
    /** The project names a profile this device does not have */
    missing: boolean;
    matchesPage: boolean;
    correction: Correction | null;
    skipped: CorrectionSkipped | null;
}

/**
 * The project's profile, else the default for the paper. A chosen profile that does not exist is
 * not replaced by the default: the delete dialog promises no correction until another is chosen.
 * The correction applies only when the profile was measured on this page.
 */
export function resolveProfile(args: { chosenId: string | null | undefined; profiles: PrinterProfile[]; page: PageSize }): ResolvedProfile {
    const { chosenId, profiles, page } = args;
    let profile: PrinterProfile | null = null;
    let source: ResolvedProfile["source"] = "none";
    let missing = false;
    if (chosenId) {
        profile = profiles.find((p) => p.id === chosenId) ?? null;
        if (profile) source = "project";
        else missing = true;
    } else {
        const key = paperKey(page.widthMm, page.heightMm);
        profile = profiles.find((p) => p.defaultFor.includes(key) && p.status !== "incomplete") ?? null;
        if (profile) source = "default";
    }
    if (!profile) {
        return { profile: null, source: "none", missing, matchesPage: false, correction: null, skipped: missing ? "missing-profile" : "no-profile" };
    }
    const matchesPage = profileMatchesPage(profile, page);
    if (!matchesPage) return { profile, source, missing, matchesPage, correction: null, skipped: "paper-mismatch" };
    if (profile.status === "incomplete") return { profile, source, missing, matchesPage, correction: null, skipped: "not-measured" };
    return { profile, source, missing, matchesPage, correction: { ...profile.correction }, skipped: null };
}

export function profileFileName(profile: Pick<PrinterProfile, "name">): string {
    // Control characters and those file systems refuse become spaces
    const safe = Array.from(profile.name || "printer-profile", (ch) => (ch.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(ch) ? " " : ch)).join("");
    const base = safe
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 80) || "printer-profile";
    return `${base}${PROFILE_FILE_SUFFIX}`;
}

/** The profile file's text, without device-only fields. */
export function serializeProfile(profile: PrinterProfile): string {
    const out: Record<string, unknown> = { ...profile };
    delete out.updatedAt;
    return `${JSON.stringify(out, null, 2)}\n`;
}

export type ProfileFileError =
    /** Not JSON, or JSON of something else */
    | "not-a-profile"
    | "newer-version"
    /** Missing or invalid fields */
    | "damaged";

export type ParsedProfile = { ok: true; profile: PrinterProfile } | { ok: false; error: ProfileFileError };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const numOrNull = (v: unknown) => v === null || num(v);

function readPair(v: unknown): [number | null, number | null] | null {
    if (!Array.isArray(v) || v.length !== 2 || !numOrNull(v[0]) || !numOrNull(v[1])) return null;
    return [v[0] as number | null, v[1] as number | null];
}

function readCorrection(v: unknown): Correction | null {
    if (!isObj(v)) return null;
    const keys = ["shiftXmm", "shiftYmm", "turnDeg", "sizeXpct", "sizeYpct"] as const;
    if (!keys.every((k) => num(v[k]))) return null;
    return { shiftXmm: v.shiftXmm as number, shiftYmm: v.shiftYmm as number, turnDeg: v.turnDeg as number, sizeXpct: v.sizeXpct as number, sizeYpct: v.sizeYpct as number };
}

export function parseProfileFile(text: string): ParsedProfile {
    let data: unknown;
    try {
        data = JSON.parse(text);
    } catch {
        return { ok: false, error: "not-a-profile" };
    }
    if (!isObj(data) || data.format !== PROFILE_FORMAT) return { ok: false, error: "not-a-profile" };
    if (!num(data.version) || !Number.isInteger(data.version) || data.version < 1) return { ok: false, error: "damaged" };
    if (data.version > PROFILE_VERSION) return { ok: false, error: "newer-version" };

    const damaged: ParsedProfile = { ok: false, error: "damaged" };
    if (typeof data.id !== "string" || !data.id || typeof data.name !== "string") return damaged;
    const paper = data.paper;
    if (!isObj(paper) || !num(paper.widthMm) || !num(paper.heightMm) || paper.widthMm <= 0 || paper.heightMm <= 0) return damaged;
    const reading: ReadingMethod = paper.reading === "pin" ? "pin" : "light";
    const duplex = data.duplex;
    if (!isObj(duplex) || (duplex.mode !== "automatic" && duplex.mode !== "manual") || (duplex.flip !== "long" && duplex.flip !== "short")) return damaged;
    let manual: ProfileDuplex["manual"] = null;
    if (duplex.mode === "manual") {
        const m = duplex.manual;
        manual = {
            feed: isObj(m) && m.feed === "rear" ? "rear" : "front",
            backOrder: isObj(m) && m.backOrder === "reverse" ? "reverse" : "same",
        };
    }
    const correction = readCorrection(data.correction);
    if (!correction) return damaged;
    const ms = data.measurement;
    if (!isObj(ms) || !isObj(ms.readings)) return damaged;
    const readings = emptyReadings();
    for (const s of SITES) {
        const pair = readPair((ms.readings as Record<string, unknown>)[s]);
        if (!pair) return damaged;
        readings[s] = pair;
    }
    const fine: FineAttempt[] = [];
    if (ms.fine !== undefined) {
        if (!Array.isArray(ms.fine)) return damaged;
        for (const f of ms.fine) {
            if (!isObj(f)) return damaged;
            const a = readPair(f.A);
            const b = readPair(f.B);
            const c = readPair(f.C);
            if (!a || !b || !c) return damaged;
            const attempt: FineAttempt = { A: a, B: b, C: c };
            if (f.correction !== undefined) {
                const fc = readCorrection(f.correction);
                if (!fc) return damaged;
                attempt.correction = fc;
            }
            if (typeof f.at === "string") attempt.at = f.at;
            fine.push(attempt);
        }
    }
    const status = data.status;
    if (status !== "incomplete" && status !== "measured" && status !== "checked" && status !== "checked-best") return damaged;
    const preShift = isObj(ms.preShift) && num(ms.preShift.xMm) && num(ms.preShift.yMm)
        ? { xMm: ms.preShift.xMm, yMm: ms.preShift.yMm } : undefined;
    let setup: PrinterProfile["setup"];
    if (isObj(data.setup) && num(data.setup.step)) {
        const r = data.setup.result;
        setup = {
            step: data.setup.step,
            ...(r === "measured" || r === "checked" || r === "checked-best" ? { result: r } : {}),
            ...(typeof data.setup.replaces === "string" ? { replaces: data.setup.replaces } : {}),
            ...(isObj(data.setup.answers) ? { answers: data.setup.answers } : {}),
        };
    }

    const editedByHand = data.editedByHand === true;
    const measuredCorrection = editedByHand && data.measuredCorrection !== undefined ? readCorrection(data.measuredCorrection) : null;

    const info = paperInfo(paper.widthMm, paper.heightMm);
    const profile: PrinterProfile = {
        format: PROFILE_FORMAT,
        version: PROFILE_VERSION,
        id: data.id,
        name: data.name,
        paper: { size: typeof paper.size === "string" && paper.size ? paper.size : info.name, widthMm: paper.widthMm, heightMm: paper.heightMm, reading } as ProfilePaper,
        duplex: { mode: duplex.mode, flip: duplex.mode === "manual" ? "long" : duplex.flip, manual },
        correction,
        measurement: {
            sheet: "test-v1",
            readings,
            ...(preShift ? { preShift } : {}),
            fine,
            rmsMm: num(ms.rmsMm) ? ms.rmsMm : null,
        },
        status,
        ...(status === "incomplete" && setup ? { setup } : {}),
        createdAt: typeof data.createdAt === "string" ? data.createdAt : nowIso(),
        checkedAt: typeof data.checkedAt === "string" ? data.checkedAt : null,
        editedByHand,
        ...(measuredCorrection ? { measuredCorrection } : {}),
        defaultFor: Array.isArray(data.defaultFor) ? data.defaultFor.filter((k): k is string => typeof k === "string") : [],
        notes: typeof data.notes === "string" ? data.notes : "",
    };
    return { ok: true, profile };
}

/** An existing profile with the same id, or the same name ignoring case and outer spaces. */
export function findImportClash(existing: PrinterProfile[], incoming: PrinterProfile): PrinterProfile | null {
    const norm = (s: string) => s.trim().toLowerCase();
    return existing.find((p) => p.id === incoming.id) ?? existing.find((p) => norm(p.name) === norm(incoming.name) && incoming.name.trim() !== "") ?? null;
}

/** `name` if free, else "Name (2)", "Name (3)"... */
export function uniqueProfileName(existing: PrinterProfile[], name: string): string {
    const taken = new Set(existing.map((p) => p.name.trim().toLowerCase()));
    if (!taken.has(name.trim().toLowerCase())) return name;
    const base = name.replace(/\s*\(\d+\)$/, "");
    for (let n = 2; ; n++) {
        const candidate = `${base} (${n})`;
        if (!taken.has(candidate.toLowerCase())) return candidate;
    }
}

export function newProfileId(): string {
    return newId();
}
