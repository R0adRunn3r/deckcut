import { describe, it, expect } from "vitest";
import {
    createDraftProfile, findImportClash, finishSetup, paperInfo, paperKey, parseProfileFile, profileFileName,
    profileMatchesPage, recalibrationDraft, resolveProfile, serializeProfile, uniqueProfileName, withBackOrder,
    withBestAttempt, withFineAttempt, withHandCheck, withHandCorrection, withMeasuredCorrection, withPinCheck, withReadings,
} from "./profile";
import { exactFineReadings, fitTestReadings } from "./model";
import type { PrinterProfile, SiteReadings } from "./types";

const A4 = { widthMm: 210, heightMm: 297 };
const READ: SiteReadings = { A: [1.5, -1.0], B: [2.0, -0.5], C: [1.0, -1.5] };

/** The profile of spec section 5, as a file. */
const SPEC_FILE = `{
  "format": "deckcut-printer-profile",
  "version": 1,
  "id": "6f1c2b0e-9a1d-4a37-8a43-2f4d1c9b7e10",
  "name": "Brother HL-L2350, plain A4",
  "paper": { "size": "A4", "widthMm": 210, "heightMm": 297, "reading": "light" },
  "duplex": { "mode": "automatic", "flip": "long", "manual": null },
  "correction": { "shiftXmm": -1.25, "shiftYmm": 0.75, "turnDeg": -0.15, "sizeXpct": 0.0, "sizeYpct": 0.0 },
  "measurement": {
    "sheet": "test-v1",
    "readings": { "A": [1.5, -1.0], "B": [1.5, -0.5], "C": [1.0, -1.0] },
    "fine": [{ "A": [0, 0], "B": [0, 0], "C": [0, 0] }],
    "rmsMm": 0.06
  },
  "status": "checked",
  "createdAt": "2026-12-03T21:14:00Z",
  "checkedAt": "2026-12-03T21:31:00Z",
  "editedByHand": false,
  "defaultFor": ["A4"],
  "notes": ""
}`;

function saved(overrides: Partial<PrinterProfile> = {}): PrinterProfile {
    const parsed = parseProfileFile(SPEC_FILE);
    if (!parsed.ok) throw new Error("spec file should parse");
    return { ...parsed.profile, ...overrides };
}

describe("paper", () => {
    it("names sizes and orientation; custom sizes get their own key", () => {
        expect(paperInfo(210, 297)).toEqual({ name: "A4", landscape: false, inch: false, key: "A4" });
        expect(paperInfo(279.4, 215.9)).toEqual({ name: "Letter", landscape: true, inch: true, key: "Letter landscape" });
        expect(paperKey(200, 250)).toBe("custom 200.0x250.0");
        expect(paperKey(210.3, 296.8)).toBe("A4");
    });
    it("a profile matches only its own page, orientation included", () => {
        const p = saved();
        expect(profileMatchesPage(p, A4)).toBe(true);
        expect(profileMatchesPage(p, { widthMm: 297, heightMm: 210 })).toBe(false);
        expect(profileMatchesPage(p, { widthMm: 215.9, heightMm: 279.4 })).toBe(false);
    });
});

describe("setup flow", () => {
    it("a draft stays incomplete, remembers its step and what it will become", () => {
        let p = createDraftProfile({ widthMm: 210, heightMm: 297, duplex: { mode: "manual" }, step: 3 });
        expect(p.status).toBe("incomplete");
        expect(p.setup).toEqual({ step: 3 });
        expect(p.duplex).toEqual({ mode: "manual", flip: "long", manual: { feed: "front", backOrder: "same" } });
        p = withReadings(p, { ...READ, C: [null, null] });
        expect(p.setup?.result).toBeUndefined();
        expect(p.measurement.rmsMm).toBeNull();
        p = withReadings(p, READ);
        expect(p.status).toBe("incomplete");
        expect(p.setup?.result).toBe("measured");
        expect(p.correction.shiftXmm).toBeCloseTo(-1.519, 3);
        expect(p.measurement.rmsMm).toBeCloseTo(0.0238, 4);
        // A check sheet that passes
        const fine = exactFineReadings({ tx: 1.5, ty: -0.9, th: 0.2 * Math.PI / 180, ex: 0.0015, ey: -0.002 }, p.correction, A4);
        const r = withFineAttempt(p, fine);
        expect(r.passed).toBe(true);
        expect(r.profile.setup?.result).toBe("checked");
        expect(r.profile.measurement.fine[0].correction).toEqual(p.correction);
        const done = finishSetup(r.profile, "  Office laser  ");
        expect(done.status).toBe("checked");
        expect(done.name).toBe("Office laser");
        expect(done.setup).toBeUndefined();
        expect(done.checkedAt).not.toBeNull();
    });

    it("a failed check sheet refines the correction; three of them keep the best", () => {
        let p = finishSetup(withReadings(createDraftProfile({ widthMm: 210, heightMm: 297 }), READ), "P");
        expect(p.status).toBe("measured");
        const first = p.correction;
        let r = withFineAttempt(p, { A: [3, 0], B: [0, 2], C: [0, 0] });
        expect(r.passed).toBe(false);
        expect(r.profile.correction).not.toEqual(first);
        p = r.profile;
        r = withFineAttempt(p, { A: [0, 0], B: [0, 2], C: [0, 0] });
        p = withFineAttempt(r.profile, { A: [2, 2], B: [2, 0], C: [0, 0] }).profile;
        expect(p.measurement.fine).toHaveLength(3);
        const best = withBestAttempt(p);
        expect(best.status).toBe("checked-best");
        expect(best.correction).toEqual(p.measurement.fine[1].correction);
    });

    it("new readings drop the old check sheets; hand edits are marked", () => {
        let p = saved();
        p = withReadings(p, READ);
        expect(p.status).toBe("measured");
        expect(p.measurement.fine).toEqual([]);
        expect(p.checkedAt).toBeNull();
        const edited = withHandCorrection(p, { ...p.correction, shiftXmm: 0.5 });
        expect(edited.editedByHand).toBe(true);
        expect(edited.correction.shiftXmm).toBe(0.5);
    });

    it("hand edits keep the measured values, and can go back to them", () => {
        const p = saved();
        const measured = p.correction;
        const once = withHandCorrection(p, { ...measured, shiftXmm: 0.5 });
        expect(once.measuredCorrection).toEqual(measured);
        // A second edit keeps the first measured values, not the hand ones
        const twice = withHandCorrection(once, { ...once.correction, turnDeg: 0.1 });
        expect(twice.measuredCorrection).toEqual(measured);
        expect(twice.correction).toMatchObject({ shiftXmm: 0.5, turnDeg: 0.1 });
        // Back to the measured values: not edited any more, status and check date untouched
        const back = withMeasuredCorrection(twice);
        expect(back.editedByHand).toBe(false);
        expect(back.correction).toEqual(measured);
        expect(back.measuredCorrection).toBeUndefined();
        expect(back.status).toBe("checked");
        expect(back.checkedAt).toBe(p.checkedAt);
        // Typing the measured values back is the same as going back
        const retyped = withHandCorrection(once, measured);
        expect(retyped.editedByHand).toBe(false);
        expect(retyped.measuredCorrection).toBeUndefined();
        // No change is no edit
        expect(withHandCorrection(p, { ...measured })).toBe(p);
    });

    it("a hand edit that lines up on the check sheet becomes the checked correction", () => {
        const edited = withHandCorrection(saved({ status: "measured", checkedAt: null }), { ...saved().correction, shiftYmm: 1 });
        const checked = withHandCheck(edited);
        expect(checked).toMatchObject({ status: "checked", editedByHand: false });
        expect(checked.correction.shiftYmm).toBe(1);
        expect(checked.checkedAt).not.toBeNull();
        expect(checked.measuredCorrection).toBeUndefined();
        // A setup still in progress is checked by the setup, not by hand
        const draft = createDraftProfile({ widthMm: 210, heightMm: 297 });
        expect(withHandCheck(draft)).toBe(draft);
    });

    it("new readings forget the hand edits", () => {
        const edited = withHandCorrection(saved(), { ...saved().correction, shiftXmm: 3 });
        const again = withReadings(edited, READ);
        expect(again.editedByHand).toBe(false);
        expect(again.measuredCorrection).toBeUndefined();
    });

    it("manual back order is stored in the profile, automatic profiles ignore it", () => {
        const manual = createDraftProfile({ widthMm: 210, heightMm: 297, duplex: { mode: "manual" } });
        expect(withBackOrder(manual, "reverse").duplex.manual).toEqual({ feed: "front", backOrder: "reverse" });
        expect(withBackOrder(manual, "same")).toBe(manual);
        const auto = saved();
        expect(withBackOrder(auto, "reverse")).toBe(auto);
    });

    it("pin check: all holes on 0 passes, otherwise refines", () => {
        const p = finishSetup(withReadings(createDraftProfile({ widthMm: 210, heightMm: 297, reading: "pin" }), READ), "Card");
        const ok = withPinCheck(p, { A: [0, 0], B: [0, 0], C: [0, 0] });
        expect(ok.passed).toBe(true);
        expect(ok.profile.status).toBe("checked");
        const again = withPinCheck(p, { A: [0.5, 0], B: [0.5, 0], C: [0.5, 0] });
        expect(again.passed).toBe(false);
        expect(again.profile.correction.shiftXmm).toBeCloseTo(p.correction.shiftXmm - 0.5, 1);
    });

    it("calibrate again: a new draft that will replace the old profile", () => {
        const d = recalibrationDraft(saved());
        expect(d.id).not.toBe(saved().id);
        expect(d.setup).toEqual({ step: 1, replaces: saved().id });
        expect(d.paper.widthMm).toBe(210);
    });
});

describe("which profile an export uses", () => {
    const a4 = saved();
    const letter = saved({ id: "L", name: "Letter one", paper: { size: "Letter", widthMm: 215.9, heightMm: 279.4, reading: "light" }, defaultFor: ["Letter"] });

    it("the project's choice first", () => {
        const r = resolveProfile({ chosenId: a4.id, profiles: [a4, letter], page: A4 });
        expect(r).toMatchObject({ source: "project", matchesPage: true, skipped: null, missing: false });
        expect(r.correction).toEqual(a4.correction);
    });
    it("then the default for the project's paper", () => {
        const r = resolveProfile({ chosenId: null, profiles: [letter, a4], page: { widthMm: 215.9, heightMm: 279.4 } });
        expect(r.profile?.id).toBe("L");
        expect(r.source).toBe("default");
    });
    it("otherwise none", () => {
        expect(resolveProfile({ chosenId: null, profiles: [a4], page: { widthMm: 297, heightMm: 210 } }))
            .toMatchObject({ profile: null, source: "none", skipped: "no-profile" });
    });
    it("a deleted profile is not replaced by the default", () => {
        expect(resolveProfile({ chosenId: "gone", profiles: [a4], page: A4 }))
            .toMatchObject({ profile: null, missing: true, skipped: "missing-profile", correction: null });
    });
    it("a different paper (or orientation) prints without correction", () => {
        expect(resolveProfile({ chosenId: a4.id, profiles: [a4], page: { widthMm: 297, heightMm: 210 } }))
            .toMatchObject({ matchesPage: false, correction: null, skipped: "paper-mismatch" });
    });
    it("a profile still in setup gives no correction", () => {
        const draft = withReadings(createDraftProfile({ widthMm: 210, heightMm: 297 }), READ);
        expect(resolveProfile({ chosenId: draft.id, profiles: [draft], page: A4 }).skipped).toBe("not-measured");
    });
});

describe("profile file", () => {
    it("reads the spec's example and writes it back", () => {
        const p = saved();
        expect(p.name).toBe("Brother HL-L2350, plain A4");
        expect(p.correction.shiftXmm).toBe(-1.25);
        const again = parseProfileFile(serializeProfile(p));
        expect(again).toEqual({ ok: true, profile: p });
        expect(profileFileName(p)).toBe("Brother HL-L2350, plain A4.deckcut-printer.json");
        expect(profileFileName({ name: 'a/b:c*?"<>|' })).toBe("a b c .deckcut-printer.json".replace("c .", "c."));
    });
    it("a hand-edited profile keeps its measured values through the file", () => {
        const edited = withHandCorrection(saved(), { ...saved().correction, shiftXmm: 0.25 });
        const again = parseProfileFile(serializeProfile(edited));
        expect(again.ok && again.profile.measuredCorrection).toEqual(saved().correction);
        expect(again.ok && again.profile.editedByHand).toBe(true);
    });
    it("refuses other files with clear codes", () => {
        expect(parseProfileFile("not json")).toEqual({ ok: false, error: "not-a-profile" });
        expect(parseProfileFile('{"format":"something-else","version":1}')).toEqual({ ok: false, error: "not-a-profile" });
        expect(parseProfileFile(SPEC_FILE.replace('"version": 1', '"version": 2'))).toEqual({ ok: false, error: "newer-version" });
        expect(parseProfileFile(SPEC_FILE.replace('"shiftXmm": -1.25', '"shiftXmm": "x"'))).toEqual({ ok: false, error: "damaged" });
        expect(parseProfileFile(SPEC_FILE.replace('"status": "checked"', '"status": "great"'))).toEqual({ ok: false, error: "damaged" });
    });
    it("finds name and id clashes, and makes names unique", () => {
        const p = saved();
        expect(findImportClash([p], { ...p, id: "other" })?.id).toBe(p.id);
        expect(findImportClash([p], { ...p, name: "Other" })?.id).toBe(p.id);
        expect(findImportClash([p], { ...p, id: "x", name: "Other" })).toBeNull();
        expect(uniqueProfileName([p], p.name)).toBe(`${p.name} (2)`);
        expect(uniqueProfileName([p, { ...p, name: `${p.name} (2)` }], p.name)).toBe(`${p.name} (3)`);
    });
    it("readings stored in the file give the stored correction back", () => {
        const fit = fitTestReadings(READ, A4)!;
        const p = withReadings(saved(), READ);
        expect(p.correction).toEqual(fit.correction);
    });
});
