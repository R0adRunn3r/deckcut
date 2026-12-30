import { describe, it, expect } from "vitest";
import { createDraftProfile, finishSetup, recalibrationDraft, withReadings } from "@/helpers/duplex/profile";
import type { PrinterProfile, SiteReadings } from "@/helpers/duplex/types";
import { adjustedPositions, panelState, pendingDraft, pickerOptions, remedyFor, setupStep, type PanelInput } from "./panelState";

const READ: SiteReadings = { A: [1.5, -1.0], B: [2.0, -0.5], C: [1.0, -1.5] };
const A4 = { widthMm: 210, heightMm: 297 };
const LETTER = { widthMm: 215.9, heightMm: 279.4 };

function measured(name: string, page = A4, extra: Partial<PrinterProfile> = {}): PrinterProfile {
    return { ...finishSetup(withReadings(createDraftProfile({ ...page }), READ), name), ...extra };
}

const input = (over: Partial<PanelInput> = {}): PanelInput => ({
    on: true, loaded: true, profiles: [], chosenId: null, copy: null, page: A4, skipped: false, acknowledged: false, ...over,
});

describe("Two-Sided Printing panel state", () => {
    it("off shows only the switch; nothing shows until the profiles are read", () => {
        expect(panelState(input({ on: false })).view.kind).toBe("off");
        expect(panelState(input({ on: false })).showBackOptions).toBe(false);
        expect(panelState(input({ loaded: false })).view.kind).toBe("loading");
    });

    it("on, nothing set up: the setup card, without back options", () => {
        const s = panelState(input());
        expect(s.view.kind).toBe("setup");
        expect(s.showBackOptions).toBe(false);
    });

    it("'Print without setting up' shows the back options with 'Not set up'", () => {
        const s = panelState(input({ skipped: true }));
        expect(s.view.kind).toBe("unset");
        expect(s.showBackOptions).toBe(true);
    });

    it("a setup closed half way shows where it stopped", () => {
        const draft = { ...createDraftProfile({ ...A4, step: 5 }) };
        const s = panelState(input({ profiles: [draft] }));
        expect(s.view).toEqual({ kind: "progress", draft });
        expect(setupStep(draft)).toBe(5);
        expect(s.showBackOptions).toBe(false);
        // Even after "Print without setting up": the setup in progress is the way forward
        expect(panelState(input({ profiles: [draft], skipped: true })).view.kind).toBe("progress");
    });

    it("ready with the default profile of the project's paper, or the one chosen", () => {
        const a = measured("Office", A4, { defaultFor: ["A4"] });
        const b = measured("Home");
        const byDefault = panelState(input({ profiles: [a, b] }));
        expect(byDefault.view).toMatchObject({ kind: "ready", profile: { id: a.id } });
        expect(byDefault.selectedId).toBe(a.id);
        const chosen = panelState(input({ profiles: [a, b], chosenId: b.id }));
        expect(chosen.view).toMatchObject({ kind: "ready", profile: { id: b.id } });
    });

    it("a profile being calibrated again is shown on the ready panel", () => {
        const a = measured("Office", A4, { defaultFor: ["A4"] });
        const again = recalibrationDraft(a);
        const s = panelState(input({ profiles: [a, again] }));
        expect(s.view).toMatchObject({ kind: "ready", recalibration: { id: again.id } });
        // A recalibration is not "a setup in progress" for new projects
        expect(pendingDraft([a, again])).toBeNull();
    });

    it("profiles for this paper but none chosen or default: choose one", () => {
        const s = panelState(input({ profiles: [measured("Office")] }));
        expect(s.view.kind).toBe("choose");
        expect(s.selectedId).toBe("");
    });

    it("the chosen profile was measured on another paper: say it, with the remedy", () => {
        const a = measured("Office", A4);
        const s = panelState(input({ profiles: [a], chosenId: a.id, page: LETTER }));
        expect(s.view).toMatchObject({ kind: "mismatch", profile: { id: a.id } });
        expect(s.selectedId).toBe(a.id);
        expect(panelState(input({ profiles: [a], chosenId: a.id, page: LETTER, acknowledged: true })).acknowledged).toBe(true);
    });

    it("only profiles of other papers: no profile for this one", () => {
        const s = panelState(input({ profiles: [measured("Office", A4)], page: LETTER }));
        expect(s.view).toMatchObject({ kind: "otherPaper", papers: ["A4"] });
        // A setup in progress for this paper continues instead
        const draft = createDraftProfile({ ...LETTER, step: 3 });
        expect(panelState(input({ profiles: [measured("Office", A4), draft], page: LETTER })).view.kind).toBe("progress");
        // A setup for another paper does not
        const other = createDraftProfile({ ...A4, step: 3 });
        expect(panelState(input({ profiles: [measured("Office", A4), other], page: LETTER })).view.kind).toBe("otherPaper");
    });

    it("the project's profile is on another device: offer its copy", () => {
        const copy = measured("Club printer");
        const s = panelState(input({ chosenId: copy.id, copy }));
        expect(s.view).toEqual({ kind: "elsewhere", copy });
        // A copy of another profile does not count
        expect(panelState(input({ chosenId: "gone", copy })).view.kind).toBe("deleted");
    });

    it("the project's profile was deleted: no default takes its place", () => {
        const a = measured("Office", A4, { defaultFor: ["A4"] });
        expect(panelState(input({ profiles: [a], chosenId: "gone" })).view.kind).toBe("deleted");
    });

    it("the picker offers finished profiles, this paper first", () => {
        const letter = measured("A letter one", LETTER);
        const a4 = measured("Z office", A4);
        const draft = createDraftProfile({ ...A4 });
        expect(pickerOptions([letter, draft, a4], A4).map((p) => p.name)).toEqual(["Z office", "A letter one"]);
    });

    it("counts the positions that have their own back offset", () => {
        expect(adjustedPositions({ 0: { x: 0, y: 0, rotation: 0 }, 1: { x: 0.5, y: 0, rotation: 0 }, 4: { x: 0, y: 0, rotation: 1 } })).toBe(2);
    });

    describe("the remedy follows what the device has", () => {
        const checkedOn = (name: string, at: string, page = A4, extra: Partial<PrinterProfile> = {}) =>
            measured(name, page, { status: "checked", checkedAt: at, ...extra });

        it("a profile measured on this page first: the default for the paper, else the one checked last", () => {
            const older = checkedOn("Older A4", "2026-12-01T10:00:00Z");
            const newer = checkedOn("Newer A4", "2026-12-05T10:00:00Z");
            const draft = createDraftProfile({ ...A4, step: 4 });
            expect(remedyFor([older, newer, draft], A4)).toMatchObject({ kind: "use", profile: { id: newer.id }, others: 1 });
            const byDefault = { ...older, defaultFor: ["A4"] };
            expect(remedyFor([byDefault, newer, draft], A4)).toMatchObject({ kind: "use", profile: { id: older.id }, others: 1 });
            // Only measured, never checked, still beats starting again
            const measuredOnly = measured("Measured A4");
            expect(remedyFor([measuredOnly, draft], A4)).toMatchObject({ kind: "use", profile: { id: measuredOnly.id }, others: 0 });
        });

        it("then a setup in progress for this page, with where it stopped; then a new setup", () => {
            const draft = createDraftProfile({ ...A4, step: 4 });
            const otherPaperDraft = createDraftProfile({ ...LETTER, step: 6 });
            expect(remedyFor([draft, otherPaperDraft, checkedOn("Letter one", "2026-12-05T10:00:00Z", LETTER)], A4))
                .toEqual({ kind: "continue", draft, step: 4 });
            expect(remedyFor([otherPaperDraft], A4)).toEqual({ kind: "setup" });
            // A recalibration in progress is not a setup for new projects
            expect(remedyFor([recalibrationDraft(checkedOn("Letter one", "2026-12-05T10:00:00Z", LETTER))], A4)).toEqual({ kind: "setup" });
        });

        it("A4 project, Letter profile chosen, two checked A4 profiles and an unfinished A4 setup: use the A4 profile", () => {
            const letter = checkedOn("Letter laser", "2026-12-02T10:00:00Z", LETTER);
            const a4First = checkedOn("A4 office", "2026-12-03T10:00:00Z");
            const a4Last = checkedOn("A4 home", "2026-12-06T10:00:00Z");
            const draft = createDraftProfile({ ...A4, step: 4 });
            const s = panelState(input({ profiles: [letter, a4First, a4Last, draft], chosenId: letter.id }));
            expect(s.view.kind).toBe("mismatch");
            expect(s.remedy).toMatchObject({ kind: "use", profile: { id: a4Last.id }, others: 1 });
        });

        it("deleted and not chosen offer the same remedy", () => {
            const a4 = checkedOn("A4 office", "2026-12-03T10:00:00Z");
            expect(panelState(input({ profiles: [a4], chosenId: "gone" })).remedy).toMatchObject({ kind: "use", profile: { id: a4.id } });
            expect(panelState(input({ profiles: [a4] }))).toMatchObject({ view: { kind: "choose" }, remedy: { kind: "use", profile: { id: a4.id } } });
        });
    });
});
