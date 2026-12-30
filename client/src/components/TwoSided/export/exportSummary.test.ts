import { describe, it, expect } from "vitest";
import { createDraftProfile, finishSetup, withHandCorrection, withReadings } from "@/helpers/duplex/profile";
import type { PrinterProfile, ProfileDuplex, SiteReadings } from "@/helpers/duplex/types";
import { twoSidedExportSummary } from "./exportSummary";

const READ: SiteReadings = { A: [1.5, -1.0], B: [2.0, -0.5], C: [1.0, -1.5] };
const A4 = { widthMm: 210, heightMm: 297 };
const LETTER = { widthMm: 215.9, heightMm: 279.4 };

function profile(duplex: Partial<ProfileDuplex>, extra: Partial<PrinterProfile> = {}, page = A4): PrinterProfile {
    const p = finishSetup(withReadings(createDraftProfile({ ...page, duplex }), READ), "Office laser");
    return { ...p, status: "checked", checkedAt: "2026-12-03T21:31:00Z", ...extra };
}

const run = (over: Partial<Parameters<typeof twoSidedExportSummary>[0]>) =>
    twoSidedExportSummary({ on: true, profiles: [], chosenId: null, copy: null, page: A4, ...over });

describe("two-sided export summary", () => {
    it("says nothing when two-sided printing is off", () => {
        expect(run({ on: false })).toBeNull();
    });

    it("automatic: one file, the profile, checked, and the flip to set", () => {
        const p = profile({ mode: "automatic", flip: "long" });
        const s = run({ profiles: [p], chosenId: p.id })!;
        expect(s.files).toBe(1);
        expect(s.sublabel).toBe("Fronts and backs, 1 file");
        expect(s.row).toMatchObject({ kind: "profile", reminder: "Print on both sides, flip on the long edge, at Actual size." });
        expect(s.row.kind === "profile" && s.row.status).toMatchObject({ tone: "ok", short: "Checked" });
        const short = profile({ mode: "automatic", flip: "short" });
        expect(run({ profiles: [short], chosenId: short.id })!.row.reminder).toBe("Print on both sides, flip on the short edge, at Actual size.");
    });

    it("manual: two files and the reminder of the pile", () => {
        const p = profile({ mode: "manual", manual: { feed: "rear", backOrder: "same" } });
        const s = run({ profiles: [p], chosenId: p.id })!;
        expect(s.files).toBe(2);
        expect(s.sublabel).toBe("Fronts and backs, 2 files");
        expect(s.row.reminder).toBe("Two files: print the fronts, put the pile back, print the backs.");
    });

    it("a profile changed by hand is said to be not checked", () => {
        const p = withHandCorrection(profile({}), { shiftXmm: 1, shiftYmm: 0, turnDeg: 0, sizeXpct: 0, sizeYpct: 0 });
        const s = run({ profiles: [p], chosenId: p.id })!;
        expect(s.row.kind === "profile" && s.row.status).toMatchObject({ tone: "warn", short: "Changed by hand" });
    });

    it("not set up: a calm note, automatic long edge, still one file", () => {
        const s = run({})!;
        expect(s.row).toEqual({ kind: "notSetUp", reminder: "Print on both sides, flip on the long edge, at Actual size." });
        expect(s.files).toBe(1);
    });

    it("another paper, another device, deleted, setup unfinished", () => {
        const a4 = profile({});
        expect(run({ profiles: [a4], chosenId: a4.id, page: LETTER })!.row).toMatchObject({ kind: "mismatch", profilePaper: "A4" });
        expect(run({ chosenId: a4.id, copy: a4 })!.row).toMatchObject({ kind: "elsewhere", name: "Office laser" });
        expect(run({ chosenId: "gone" })!.row.kind).toBe("deleted");
        const draft = createDraftProfile({ ...A4, duplex: { mode: "manual" } });
        const s = run({ profiles: [draft], chosenId: draft.id, page: LETTER })!;
        expect(s.row.kind).toBe("inSetup");
        // The export still writes what the profile says: two files
        expect(s.files).toBe(2);
    });

    it("carries the same remedy as the panel", () => {
        const a4 = profile({});
        expect(run({ profiles: [a4] })!.remedy).toMatchObject({ kind: "use", profile: { id: a4.id }, others: 0 });
        expect(run({})!.remedy).toEqual({ kind: "setup" });
    });
});
