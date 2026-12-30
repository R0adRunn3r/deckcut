import { describe, it, expect } from "vitest";
import { createDraftProfile } from "@/helpers/duplex/profile";
import { formatDate, inches, isInchPaper, modeName, paperName, profileStatus, projectPage, trim } from "./format";

describe("two-sided words and numbers", () => {
    it("names papers, landscape and custom sizes", () => {
        expect(paperName({ widthMm: 210, heightMm: 297 })).toBe("A4");
        expect(paperName({ widthMm: 279.4, heightMm: 215.9 })).toBe("Letter landscape");
        expect(paperName({ widthMm: 200, heightMm: 250.25 })).toBe("200 x 250.3 mm");
        expect(isInchPaper({ widthMm: 215.9, heightMm: 279.4 })).toBe(true);
        expect(isInchPaper({ widthMm: 210, heightMm: 297 })).toBe(false);
        const letter = projectPage({ pageWidth: 8.5, pageHeight: 11, pageSizeUnit: "in" });
        expect(letter.widthMm).toBeCloseTo(215.9, 6);
        expect(letter.heightMm).toBeCloseTo(279.4, 6);
    });

    it("names the four ways of printing both sides", () => {
        expect(modeName({ mode: "automatic", flip: "long", manual: null })).toBe("Automatic, long edge");
        expect(modeName({ mode: "automatic", flip: "short", manual: null })).toBe("Automatic, short edge");
        expect(modeName({ mode: "manual", flip: "long", manual: { feed: "front", backOrder: "same" } })).toBe("Manual, front tray");
        expect(modeName({ mode: "manual", flip: "long", manual: { feed: "rear", backOrder: "same" } })).toBe("Manual, rear slot");
    });

    it("dates like 3 Dec 2026, decimals with a dot, inches with two decimals", () => {
        expect(formatDate("2026-12-03T12:00:00Z")).toBe("3 Dec 2026");
        expect(formatDate(null)).toBe("");
        expect(trim(-1.5256)).toBe("-1.53");
        expect(trim(0.5)).toBe("0.5");
        expect(trim(-0.001)).toBe("0");
        expect(inches(1.5)).toBe("0.06 in");
    });

    it("status: checked, measured, changed by hand, stopped", () => {
        const p = createDraftProfile({ widthMm: 210, heightMm: 297, step: 4 });
        expect(profileStatus(p)).toMatchObject({ tone: "warn", text: "Setup stopped at step 4", short: "Not set up" });
        expect(profileStatus({ ...p, status: "measured" })).toMatchObject({ tone: "neutral", text: "Measured, not checked" });
        expect(profileStatus({ ...p, status: "checked", checkedAt: "2026-12-03T12:00:00Z" })).toMatchObject({ tone: "ok", text: "Checked 3 Dec 2026", short: "Checked" });
        expect(profileStatus({ ...p, status: "checked", editedByHand: true })).toMatchObject({ tone: "warn", text: "Changed by hand, not checked" });
        expect(profileStatus({ ...p, status: "checked-best", checkedAt: "2026-12-03T12:00:00Z" }).text).toBe("Best of three checks, 3 Dec 2026");
    });
});
