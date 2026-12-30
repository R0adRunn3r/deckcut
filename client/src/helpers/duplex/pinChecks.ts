/**
 * Thick card (pin method): the check is the test sheet printed again with the correction and read
 * with pins. Compares those sheets the way summarizeAttempts compares check sheets.
 */
import { RULES, fitTestReadings, landing, testReadingSites, type PageSize, type PrinterModel } from "./model";
import { SITES, type Correction, type SiteReadings } from "./types";

/** One corrected test sheet read with pins. */
export interface PinTry {
    /** The correction the sheet was printed with */
    correction: Correction;
    readings: SiteReadings;
}

export interface PinTriesSummary {
    /** Largest change in the printer's own placement between any two sheets (mm) */
    spreadMm: number;
    /** Index of the sheet whose holes landed closest to 0 */
    best: number;
    /** Mean distance of the best sheet's holes from 0 (mm) */
    bestMeanMm: number;
    /** Two consecutive sheets differ by more than 0.5 mm */
    varies: boolean;
    /** RULES.maxAttempts reached, or `varies`: offer the best sheet */
    stuck: boolean;
}

function values(r: SiteReadings): number[] | null {
    const out: number[] = [];
    for (const s of SITES) {
        for (const v of r[s]) {
            if (v === null || !Number.isFinite(v)) return null;
            out.push(v);
        }
    }
    return out;
}

/** Null when no sheet is fully read. */
export function summarizePinTries(tries: PinTry[], page: PageSize): PinTriesSummary | null {
    const read = tries
        .map((t, i) => ({ t, i, v: values(t.readings) }))
        .filter((x): x is { t: PinTry; i: number; v: number[] } => x.v !== null);
    if (read.length === 0) return null;
    const sites = testReadingSites(page);
    const placed: Array<PrinterModel | null> = read.map(({ t }) => fitTestReadings(t.readings, page, { correction: t.correction })?.model ?? null);
    const spots = placed.map((m) => sites.map((s) => (m ? landing(m, page, s.x, s.y) : null)));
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
    let bestMean = Infinity;
    read.forEach(({ v }, k) => {
        const mean = v.reduce((s, x) => s + Math.abs(x), 0) / v.length;
        if (mean < bestMean - 1e-12) {
            bestMean = mean;
            best = k;
        }
    });
    return { spreadMm, best: read[best].i, bestMeanMm: bestMean, varies, stuck: varies || tries.length >= RULES.maxAttempts };
}
