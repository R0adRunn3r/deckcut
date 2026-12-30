/**
 * Data model of guided two-sided printing. Lengths are in millimetres; readings are seen from the
 * FRONT of the sheet: x to the right, y down, rotation positive clockwise.
 */
import type { FlipEdge } from "./geometry";

export type { FlipEdge, MirrorAxis } from "./geometry";

/** The three reading places: A top left, B top right, C bottom left. */
export type Site = "A" | "B" | "C";
export const SITES: readonly Site[] = ["A", "B", "C"];

/** across: read left/right on a horizontal scale; updown: read up/down on a vertical one. */
export type ReadingAxis = "across" | "updown";

/**
 * [across, updown] in millimetres: positive is right and down, null not read yet.
 * A line past the end of a scale is stored as ±PAST_END_MM.
 */
export type ReadingPair = [number | null, number | null];
export type SiteReadings = Record<Site, ReadingPair>;

/** Fine readings on the check sheet: the pair that lines up, -5..5 (0.25 mm each), [across, updown]. */
export type FinePair = [number | null, number | null];

/** One printed check sheet and what was read on it. */
export interface FineAttempt {
    A: FinePair;
    B: FinePair;
    C: FinePair;
    /** The correction this check sheet was printed with; lets the fit be redone */
    correction?: Correction;
    /** ISO time the readings were entered */
    at?: string;
}

/**
 * Applied to every back page, in the front view: positive shift moves the back right and down,
 * positive turn is clockwise, positive size enlarges. The map drawn is the exact inverse of the
 * printer model with the opposite parameters (model.ts).
 */
export interface Correction {
    shiftXmm: number;
    shiftYmm: number;
    turnDeg: number;
    sizeXpct: number;
    sizeYpct: number;
}

export type ProfileStatus = "incomplete" | "measured" | "checked" | "checked-best";
export type DuplexMode = "automatic" | "manual";
export type ManualFeed = "front" | "rear";
/** Order of the backs file in manual two-sided printing. */
export type BackOrder = "same" | "reverse";
/** light: read against a lamp; pin: thick card, read through pin holes. */
export type ReadingMethod = "light" | "pin";

export interface ProfilePaper {
    /** "A4", "Letter", ... or "Custom" */
    size: string;
    /** Exact page the sheets were printed on, orientation included */
    widthMm: number;
    heightMm: number;
    reading: ReadingMethod;
}

export interface ProfileDuplex {
    mode: DuplexMode;
    /** The print-dialog flip; manual two-sided always uses "long" */
    flip: FlipEdge;
    manual: { feed: ManualFeed; backOrder: BackOrder } | null;
}

export interface ProfileMeasurement {
    /** Which test sheet design the readings come from */
    sheet: "test-v1";
    /** Raw readings of the test sheet, kept to redo the fit if the model changes */
    readings: SiteReadings;
    /** Deliberate front-view shift of the test sheet's back, to bring a line back onto its scale */
    preShift?: { xMm: number; yMm: number };
    /** One entry per printed check sheet */
    fine: FineAttempt[];
    rmsMm: number | null;
}

/** Where an interrupted setup stopped, so it can continue after a reload. */
export interface ProfileSetup {
    /** Wizard step, 0 (welcome) to 7 (save) */
    step: number;
    /** The status the profile gets when the setup is saved */
    result?: "measured" | "checked" | "checked-best";
    /** Id of the profile this draft replaces when saved (recalibration) */
    replaces?: string;
    /** Wizard state owned by the interface (JSON only) */
    answers?: Record<string, unknown>;
}

export interface PrinterProfile {
    format: "deckcut-printer-profile";
    version: 1;
    id: string;
    name: string;
    paper: ProfilePaper;
    duplex: ProfileDuplex;
    correction: Correction;
    measurement: ProfileMeasurement;
    status: ProfileStatus;
    /** Only while status is "incomplete" */
    setup?: ProfileSetup;
    createdAt: string;
    checkedAt: string | null;
    /** The five values were changed by hand after the last check */
    editedByHand: boolean;
    /** Only while editedByHand: the measured correction, so hand edits can be undone */
    measuredCorrection?: Correction;
    /** Paper keys (see paperKey) this profile is the default for */
    defaultFor: string[];
    notes: string;
    /** Last change on this device, for sorting; not written to the profile file */
    updatedAt?: string;
}

export const PROFILE_FORMAT = "deckcut-printer-profile";
export const PROFILE_VERSION = 1;
export const PROFILE_FILE_SUFFIX = ".deckcut-printer.json";
