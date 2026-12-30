import { describe, it, expect } from "vitest";
import { exactFineReadings, exactTestReadings, roundReadings, testSheetMap, type PrinterModel } from "@/helpers/duplex/model";
import { createDraftProfile, withReadings } from "@/helpers/duplex/profile";
import type { PrinterProfile, SiteReadings } from "@/helpers/duplex/types";
import {
    answersOf, applySuggestion, attemptNumber, back, checkNext, checkPasses, choosePrinter, chooseFeed, clearPreShift, fineCorrectAnyway, fineNext, fineOffZero,
    finePasses, go, isDownloaded, keepReadings, markDownloaded, nextSite, outOfScale, paperNext, patch, pinNext, printAgain,
    printNext, printShifted, readFooter, readNext, readingsCheck, resultNext, resultView, resumeView, saveBest, setFine,
    setPinRead, setReading, sheetKey, shiftForOut, stepOf, suggestedName, tryOnceMore, verifyNext,
} from "./flow";

const A4 = { widthMm: 210, heightMm: 297 };
const LETTER = { widthMm: 215.9, heightMm: 279.4 };
/** Sample readings: 1.5 right / 1 up, 1.5 right / 0.5 up, 1 right / 1 up */
const READ: SiteReadings = { A: [1.5, -1], B: [1.5, -0.5], C: [1, -1] };

function draft(over: Partial<PrinterProfile> = {}, step = 1): PrinterProfile {
    return { ...createDraftProfile({ ...A4, step }), ...over };
}

function withAll(p: PrinterProfile, r: SiteReadings): PrinterProfile {
    let q = p;
    for (const s of ["A", "B", "C"] as const) {
        q = setReading(q, s, "across", r[s][0]);
        q = setReading(q, s, "updown", r[s][1]);
    }
    return q;
}

/** A draft that has read the test sheet and sits at the result. */
function measured(r: SiteReadings = READ, over: Partial<PrinterProfile> = {}): PrinterProfile {
    return go(withAll(draft(over, 5), r), 5, { sub: "result" });
}

describe("printer and paper", () => {
    it("Back from the first step returns to the welcome; the rest go one step back", () => {
        expect(back(draft({}, 1))).toBe("welcome");
        expect(stepOf(back(draft({}, 2)) as PrinterProfile)).toBe(1);
        expect(stepOf(back(draft({}, 3)) as PrinterProfile)).toBe(2);
    });

    it("changing the printer mode forgets what was printed and read", () => {
        const p = patch(withAll(draft({}, 5), READ), { size: "fits", flip: "upright" });
        expect(readingsCheck(p).complete).toBe(true);
        const m = choosePrinter(p, "manual");
        expect(m.duplex).toEqual({ mode: "manual", flip: "long", manual: { feed: "front", backOrder: "same" } });
        expect(readingsCheck(m).complete).toBe(false);
        expect(answersOf(m)).toMatchObject({ size: null, flip: null });
        expect(m.correction).toEqual({ shiftXmm: 0, shiftYmm: 0, turnDeg: 0, sizeXpct: 0, sizeYpct: 0 });
        // Choosing the same again changes nothing
        expect(choosePrinter(m, "manual")).toBe(m);
        expect(choosePrinter(m, "short").duplex).toEqual({ mode: "automatic", flip: "short", manual: null });
    });

    it("a new setup is measured on the project's page; calibrating again keeps the profile's", () => {
        const p = draft({}, 2);
        const q = paperNext(p, LETTER);
        expect(stepOf(q)).toBe(3);
        expect(q.paper).toMatchObject({ size: "Letter", widthMm: 215.9, heightMm: 279.4 });
        const recal = { ...p, setup: { step: 2, replaces: "old" } };
        expect(paperNext(recal, LETTER).paper).toMatchObject({ size: "A4", widthMm: 210 });
    });
});

describe("print and check", () => {
    it("automatic goes to the check; manual first puts the sheet back (3b)", () => {
        expect(stepOf(printNext(draft({}, 3)))).toBe(4);
        const m = choosePrinter(draft({}, 3), "manual");
        const b = printNext(m);
        expect([stepOf(b), answersOf(b).sub]).toEqual([3, "reinsert"]);
        const rear = chooseFeed(b, "rear");
        expect(rear.duplex.manual?.feed).toBe("rear");
        expect(answersOf(rear).feedChosen).toBe(true);
        // Back from the check returns to the right view
        expect(answersOf(back(go(rear, 4)) as PrinterProfile).sub).toBe("reinsert");
        expect(answersOf(back(go(draft(), 4)) as PrinterProfile).sub).toBe("main");
    });

    it("a downloaded sheet is remembered by its exact file", () => {
        const p = draft({}, 3);
        const key = sheetKey("test", p);
        const q = markDownloaded(p, key);
        expect(isDownloaded(q, key)).toBe(true);
        expect(isDownloaded(q, sheetKey("test", choosePrinter(q, "short")))).toBe(false);
        expect(isDownloaded(q, sheetKey("test", patch(q, { preShift: { xMm: -8, yMm: 0 } })))).toBe(false);
    });

    it("only a fitting size and an upright back lead on", () => {
        const p = draft({}, 4);
        expect(checkPasses(patch(p, { size: "fits", flip: "upright" }))).toBe(true);
        for (const flip of ["upside", "none", "same"] as const) expect(checkPasses(patch(p, { size: "fits", flip }))).toBe(false);
        expect(checkPasses(patch(p, { size: "no", flip: "upright" }))).toBe(false);
        expect(stepOf(checkNext(patch(p, { size: "fits", flip: "upright" })))).toBe(5);
    });

    it("printing again clears the old sheet's answers; 'Use the short edge' changes the flip", () => {
        const p = patch(withAll(draft({}, 4), READ), { size: "fits", flip: "upside" });
        const again = printAgain(p, "short");
        expect(stepOf(again)).toBe(3);
        expect(again.duplex.flip).toBe("short");
        expect(answersOf(again)).toMatchObject({ size: null, flip: null });
        expect(readingsCheck(again).complete).toBe(false);
        expect(printAgain(p).duplex.flip).toBe("long");
        // Manual two-sided keeps the long edge whatever is asked
        expect(printAgain(choosePrinter(p, "manual"), "short").duplex.flip).toBe("long");
    });
});

describe("reading the marks", () => {
    it("Next goes to the next place still to read, then to the result", () => {
        let p = go(draft({}, 5), 5);
        expect(readFooter(p)).toMatchObject({ label: "Next: B", enabled: false });
        p = setReading(p, "A", "across", 1.5);
        p = setReading(p, "A", "updown", -1);
        expect(readFooter(p)).toMatchObject({ label: "Next: B", enabled: true });
        p = readNext(p);
        expect(answersOf(p).site).toBe("B");
        p = setReading(setReading(p, "B", "across", 1.5), "B", "updown", -0.5);
        p = readNext(p);
        expect(answersOf(p).site).toBe("C");
        p = setReading(setReading(p, "C", "across", 1), "C", "updown", -1);
        expect(readFooter(p)).toMatchObject({ label: "See the result", enabled: true });
        p = readNext(p);
        expect([stepOf(p), answersOf(p).sub]).toEqual([5, "result"]);
        expect(nextSite(p.measurement.readings, "A")).toBeNull();
    });

    it("past the end of a scale: check the settings, or print a sheet shifted 8 mm the other way", () => {
        let p = go(draft({}, 5), 5);
        p = setReading(setReading(p, "A", "across", 8.5), "A", "updown", -1);
        expect(readFooter(p).enabled).toBe(false);
        expect(outOfScale(p)).toEqual([{ site: "A", axis: "across", side: "right" }]);
        expect(shiftForOut(p)).toEqual({ xMm: -8, yMm: 0 });
        const shifted = printShifted(p);
        expect(stepOf(shifted)).toBe(3);
        expect(answersOf(shifted).preShift).toEqual({ xMm: -8, yMm: 0 });
        expect(readingsCheck(shifted).complete).toBe(false);
        // The same side again: the sheet cannot be shifted further, only the settings help
        const again = setReading(go(shifted, 5), "A", "across", 8.5);
        expect(shiftForOut(again)).toBeNull();
        expect(printShifted(again)).toBe(again);
        // "Use the normal test sheet"
        expect(answersOf(clearPreShift(shifted)).preShift).toBeNull();
        // "Check the print settings" keeps the shift and starts the print again
        expect(answersOf(printAgain(again)).preShift).toEqual({ xMm: -8, yMm: 0 });
    });

    it("readings of a shifted sheet are fitted with the shift", () => {
        const truth: PrinterModel = { tx: 9.5, ty: -1, th: 0, ex: 0, ey: 0 };
        const preShift = { xMm: -8, yMm: 0 };
        const r = roundReadings(exactTestReadings(truth, A4, testSheetMap(A4, { preShift })));
        const p = withAll(patch(go(draft({}, 5), 5), { preShift }), r);
        const v = resultView(p);
        expect(v.canGoOn).toBe(true);
        expect(v.check.fit!.model.tx).toBeCloseTo(9.5, 1);
        expect(p.correction.shiftXmm).toBeCloseTo(-9.5, 1);
    });
});

describe("the result", () => {
    it("plausible readings lead to the check sheet", () => {
        const p = measured();
        const v = resultView(p);
        expect(v.problem).toBeNull();
        expect(v.canGoOn).toBe(true);
        const q = resultNext(p);
        expect([stepOf(q), answersOf(q).sub, answersOf(q).verify]).toEqual([6, "main", null]);
    });

    it("a reading on the wrong side is found and fixed with one click", () => {
        const p = measured({ A: [1.5, -1], B: [-1.5, -0.5], C: [1, -1] });
        const v = resultView(p);
        expect(v.problem).toMatchObject({ code: "single-flip", site: "B", axis: "across", value: -1.5, suggested: 1.5 });
        expect(v.canGoOn).toBe(false);
        expect(resultNext(p)).toBe(p);
        const fixed = applySuggestion(p);
        expect(fixed.measurement.readings.B).toEqual([1.5, -0.5]);
        expect(resultView(fixed).canGoOn).toBe(true);
        // Or "It is correct": the user keeps the readings and goes on
        const kept = keepReadings(p);
        expect(resultView(kept)).toMatchObject({ problem: null, canGoOn: true });
        // ...until a reading changes again
        expect(resultView(setReading(kept, "A", "across", 2)).problem).not.toBeNull();
    });

    it("'Read again' returns to the first place; Back from the result too", () => {
        const p = measured();
        const b = back(p) as PrinterProfile;
        expect([stepOf(b), answersOf(b).sub, answersOf(b).site]).toEqual([5, "main", "A"]);
    });
});

describe("verify: check sheet", () => {
    const truth: PrinterModel = { tx: 1.5, ty: -1, th: 0.0015, ex: 0, ey: 0 };
    const first = () => resultNext(measured(roundReadings(exactTestReadings(truth, A4))));

    it("'Everything lines up' records a passing check sheet and goes to save", () => {
        const p = verifyNext(patch(first(), { verify: "ok" }));
        expect(stepOf(p)).toBe(7);
        expect(p.setup?.result).toBe("checked");
        expect(p.status).toBe("incomplete");
        expect(p.measurement.fine).toHaveLength(1);
    });

    it("'Close' opens the fine scales; a pass within one pair saves, a miss prints again", () => {
        const fine = verifyNext(patch(first(), { verify: "close" }));
        expect([stepOf(fine), answersOf(fine).sub]).toEqual([6, "fine"]);
        // Every pair within one step: passes
        let q = fine;
        for (const s of ["A", "B", "C"] as const) q = setFine(setFine(q, s, "across", 1), s, "updown", 0);
        expect(finePasses(q)).toBe(true);
        expect(stepOf(fineNext(q))).toBe(7);
        // Passing, yet one step off: "Correct this too" refines and prints a second sheet instead of saving
        expect(fineOffZero(q)).toBe(true);
        const more = fineCorrectAnyway(q);
        expect([stepOf(more), answersOf(more).sub, answersOf(more).verify]).toEqual([6, "main", null]);
        expect(attemptNumber(more)).toBe(2);
        expect(more.correction.shiftXmm).not.toBeCloseTo(q.correction.shiftXmm, 3);
        expect(more.status).toBe("incomplete");
        // Everything on 0: nothing to correct, so it saves like Next
        let z = fine;
        for (const s of ["A", "B", "C"] as const) z = setFine(setFine(z, s, "across", 0), s, "updown", 0);
        expect(fineOffZero(z)).toBe(false);
        expect(stepOf(fineCorrectAnyway(z))).toBe(7);
        // A real residual: the correction is refined and a second sheet comes
        const p0 = first();
        const r = exactFineReadings({ ...truth, tx: truth.tx + 0.6 }, p0.correction, A4);
        let m = fine;
        for (const s of ["A", "B", "C"] as const) m = setFine(setFine(m, s, "across", r[s][0]), s, "updown", r[s][1]);
        expect(finePasses(m)).toBe(false);
        const next = fineNext(m);
        expect([stepOf(next), answersOf(next).sub, answersOf(next).verify]).toEqual([6, "main", null]);
        expect(attemptNumber(next)).toBe(2);
        expect(next.correction.shiftXmm).not.toBeCloseTo(p0.correction.shiftXmm, 2);
        expect(sheetKey("check", next)).not.toBe(sheetKey("check", p0));
    });

    it("three misses (or a printer that varies) stop; the best one is saved", () => {
        let p = first();
        const shifts = [0.6, -0.6, 0.6];
        for (let i = 0; i < shifts.length; i++) {
            p = verifyNext(patch(p, { verify: "close" }));
            const r = exactFineReadings({ ...truth, tx: truth.tx + shifts[i] }, p.correction, A4);
            for (const s of ["A", "B", "C"] as const) p = setFine(setFine(p, s, "across", r[s][0]), s, "updown", r[s][1]);
            p = fineNext(p);
            if (answersOf(p).sub === "stuck") break;
        }
        expect(answersOf(p).sub).toBe("stuck");
        expect(back(p)).toBeNull();
        const again = tryOnceMore(p);
        expect([stepOf(again), answersOf(again).sub]).toEqual([6, "main"]);
        const best = saveBest(p);
        expect(stepOf(best)).toBe(7);
        expect(best.setup?.result).toBe("checked-best");
    });

    it("'Worse than before' goes back to the readings with their own correction", () => {
        let p = verifyNext(patch(first(), { verify: "close" }));
        const r = exactFineReadings({ ...truth, tx: truth.tx + 0.6 }, p.correction, A4);
        for (const s of ["A", "B", "C"] as const) p = setFine(setFine(p, s, "across", r[s][0]), s, "updown", r[s][1]);
        p = fineNext(p);
        expect(p.measurement.fine).toHaveLength(1);
        const worse = verifyNext(patch(p, { verify: "worse" }));
        expect([stepOf(worse), answersOf(worse).sub, answersOf(worse).site]).toEqual([5, "main", "A"]);
        expect(worse.measurement.fine).toHaveLength(0);
        expect(worse.correction).toEqual(first().correction);
    });
});

describe("verify: thick card", () => {
    const pinDraft = () => resultNext(measured(READ, { paper: { size: "A4", widthMm: 210, heightMm: 297, reading: "pin" } }));

    it("every hole on 0 passes at once", () => {
        const p = verifyNext(patch(pinDraft(), { verify: "ok" }));
        expect(stepOf(p)).toBe(7);
        expect(p.setup?.result).toBe("checked");
    });

    it("holes off 0 are read again on the same view, corrected, and tried again", () => {
        const open = verifyNext(patch(pinDraft(), { verify: "close" }));
        expect([stepOf(open), answersOf(open).sub]).toEqual([6, "pin"]);
        let p = open;
        for (const s of ["A", "B", "C"] as const) p = setPinRead(setPinRead(p, s, "across", 0.5), s, "updown", 0);
        const next = pinNext(p);
        expect([stepOf(next), answersOf(next).sub]).toEqual([6, "main"]);
        expect(answersOf(next).pinTries).toHaveLength(1);
        expect(attemptNumber(next)).toBe(2);
        expect(next.correction.shiftXmm).toBeCloseTo(open.correction.shiftXmm - 0.5, 1);
        // All on 0 on the second sheet: saved
        let z = verifyNext(patch(next, { verify: "close" }));
        for (const s of ["A", "B", "C"] as const) z = setPinRead(setPinRead(z, s, "across", 0), s, "updown", 0);
        expect(stepOf(pinNext(z))).toBe(7);
    });

    it("after three corrected sheets the best one is kept", () => {
        let p = pinDraft();
        const offs = [0.5, -0.5, 0.5];
        for (const o of offs) {
            p = verifyNext(patch(p, { verify: "close" }));
            for (const s of ["A", "B", "C"] as const) p = setPinRead(setPinRead(p, s, "across", o), s, "updown", 0);
            p = pinNext(p);
            if (answersOf(p).sub === "stuck") break;
        }
        expect(answersOf(p).sub).toBe("stuck");
        const best = saveBest(p);
        expect(best.setup?.result).toBe("checked-best");
        expect(best.correction).toEqual(answersOf(p).pinTries[0].correction);
    });
});

describe("resume and names", () => {
    it("a stored draft opens where it stopped, unless that view no longer makes sense", () => {
        const p = go(withAll(draft({}, 5), READ), 5, { sub: "result", site: "C" });
        expect(resumeView(p)).toBe(p);
        // A result without six readings falls back to the readings
        expect(answersOf(resumeView(go(draft({}, 5), 5, { sub: "result" }))).sub).toBe("main");
        // The check sheet needs readings: back to step 5
        expect(stepOf(resumeView(go(draft({}, 6), 6)))).toBe(5);
        // 3b only exists in manual two-sided
        expect(answersOf(resumeView(go(draft({}, 3), 3, { sub: "reinsert" }))).sub).toBe("main");
    });

    it("answers survive a round trip through JSON and ignore junk", () => {
        const p = patch(go(draft({}, 4), 4), { size: "fits", flip: "upside", downloaded: ["k"], preShift: { xMm: 8, yMm: 0 } });
        const back = JSON.parse(JSON.stringify(p)) as PrinterProfile;
        expect(answersOf(back)).toMatchObject({ size: "fits", flip: "upside", downloaded: ["k"], preShift: { xMm: 8, yMm: 0 } });
        const junk = { ...p, setup: { step: 4, answers: { size: "maybe", site: "D", fine: "x", pinTries: [1, {}] } } };
        expect(answersOf(junk)).toMatchObject({ size: null, site: "A", pinTries: [] });
    });

    it("suggests a name that tells profiles apart, and keeps the name when calibrating again", () => {
        const p = draft();
        expect(suggestedName(p, [])).toBe("My printer, A4");
        const taken = { ...draft(), name: "My printer, A4" };
        expect(suggestedName(p, [taken])).toBe("My printer, A4 (2)");
        expect(suggestedName({ ...p, paper: { ...p.paper, reading: "pin" } }, [])).toBe("My printer, thick card A4");
        expect(suggestedName({ ...p, name: "Brother, plain A4" }, [])).toBe("Brother, plain A4");
        expect(suggestedName(withReadings(p, READ), [])).toBe("My printer, A4");
    });
});
