import { describe, it, expect } from "vitest";
import { CARD_SIZE_PRESETS, cardSizePreset, type CardSize } from "@/helpers/cardSize";
import {
    convertTexts, evaluateTexts, lengthText, limitText, limitsText, minSideText, pageName, parseLength, presetLabel,
    problemField, problemText, sizeText, sizeTexts, sizeUnit, textsToSize,
} from "./format";

const STANDARD: CardSize = { widthMm: 63, heightMm: 88, cornerRadiusMm: 2.5 };
const POKER: CardSize = { widthMm: 63.5, heightMm: 88.9, cornerRadiusMm: 3.175 };
const LETTER = { widthMm: 215.9, heightMm: 279.4 };

describe("card size text", () => {
    it("lists each preset with its size in the unit it is defined in", () => {
        expect(CARD_SIZE_PRESETS.map(presetLabel)).toEqual([
            "Standard (63 × 88 mm)",
            "Poker (2.5 × 3.5 in)",
            "Japanese (59 × 86 mm)",
            "Bridge (2.25 × 3.5 in)",
            "American (56 × 87 mm)",
            "European (59 × 91 mm)",
            "Mini American (41 × 63 mm)",
            "Mini European (44 × 68 mm)",
            "Mini (1.75 × 2.5 in)",
            "Tarot (70 × 120 mm)",
            "Square (70 × 70 mm)",
            "Large square (3.5 × 3.5 in)",
        ]);
    });

    it("writes lengths with a dot and thousandths at most", () => {
        expect(lengthText(63, "mm")).toBe("63");
        expect(lengthText(3.175, "mm")).toBe("3.175");
        expect(lengthText(63.5, "in")).toBe("2.5");
        expect(lengthText(3.175, "in")).toBe("0.125");
        expect(lengthText(63, "in")).toBe("2.48");
        expect(lengthText(88, "in")).toBe("3.465");
        expect(lengthText(0, "mm")).toBe("0");
        expect(sizeText(STANDARD, "mm")).toBe("63 × 88 mm");
        expect(sizeText(POKER, "in")).toBe("2.5 × 3.5 in");
    });

    it("writes limits so they can be typed back", () => {
        expect(limitText(213.9, "mm")).toBe("213.9");
        expect(limitText(31.5, "mm")).toBe("31.5");
        // 8.4213 in: rounded down
        expect(limitText(213.9, "in")).toBe("8.42");
        expect(limitText(277.4, "in")).toBe("10.92");
        // 1.125 in is exact: kept
        expect(limitText(28.575, "in")).toBe("1.125");
        expect(minSideText("mm")).toBe("10 mm");
        expect(minSideText("in")).toBe("0.4 in");
    });

    it("says the limits for the page and the bleed, in the unit of the fields", () => {
        expect(limitsText(LETTER, 1, "mm", "Letter")).toBe("From 10 mm up to 213.9 × 277.4 mm on Letter with this bleed.");
        expect(limitsText(LETTER, 1, "in", "Letter")).toBe("From 0.4 in up to 8.42 × 10.92 in on Letter with this bleed.");
        expect(limitsText({ widthMm: 100, heightMm: 150 }, 0, "mm", pageName("Custom"))).toBe("From 10 mm up to 100 × 150 mm on this page.");
        expect(pageName("A4")).toBe("A4");
    });

    it("words each problem, in the unit of the fields", () => {
        expect(problemText({ reason: "not-a-number", field: "width" }, "mm", { page: "Letter", bleedMm: 1 })).toBe("Enter a number, like 63 or 63.5.");
        expect(problemText({ reason: "not-a-number", field: "height" }, "in", { page: "Letter", bleedMm: 1 })).toBe("Enter a number, like 2.5 or 3.5.");
        expect(problemText({ reason: "too-small", field: "width", minMm: 10 }, "mm", { page: "Letter", bleedMm: 1 })).toBe("At least 10 mm.");
        expect(problemText({ reason: "too-small", field: "height", minMm: 10 }, "in", { page: "Letter", bleedMm: 1 })).toBe("At least 0.4 in.");
        expect(problemText({ reason: "too-tall", maxMm: 277.4 }, "mm", { page: "Letter", bleedMm: 1 }))
            .toBe("Too tall for Letter: at most 277.4 mm with this bleed. The cards keep their last size until this is fixed.");
        expect(problemText({ reason: "too-wide", maxMm: 213.9 }, "in", { page: "Letter", bleedMm: 1 }))
            .toBe("Too wide for Letter: at most 8.42 in with this bleed. The cards keep their last size until this is fixed.");
        expect(problemText({ reason: "corners-too-large", maxMm: 31.5 }, "mm", { page: "A4", bleedMm: 1 })).toBe("Corners can be at most 31.5 mm, half the shorter side.");
    });

    it("leaves out the bleed when there is none", () => {
        expect(problemText({ reason: "too-tall", maxMm: 279.4 }, "mm", { page: "Letter", bleedMm: 0 }))
            .toBe("Too tall for Letter: at most 279.4 mm. The cards keep their last size until this is fixed.");
        expect(problemText({ reason: "too-wide", maxMm: 215.9 }, "mm", { page: "Letter", bleedMm: 0 }))
            .toBe("Too wide for Letter: at most 215.9 mm. The cards keep their last size until this is fixed.");
        expect(limitsText(LETTER, 0, "mm", "Letter")).toBe("From 10 mm up to 215.9 × 279.4 mm on Letter.");
    });

    it("says a size in use no longer fits, rather than that the cards keep it", () => {
        expect(problemText({ reason: "too-tall", maxMm: 208 }, "mm", { page: "A4", bleedMm: 1, inUse: true }))
            .toBe("Too tall for A4: at most 208 mm with this bleed. These cards do not fit on the page: choose a smaller size or a larger page.");
        expect(problemText({ reason: "too-wide", maxMm: 98 }, "mm", { page: "this page", bleedMm: 0, inUse: true }))
            .toBe("Too wide for this page: at most 98 mm. These cards do not fit on the page: choose a smaller size or a larger page.");
    });

    it("ties each problem to its field", () => {
        expect(problemField({ reason: "not-a-number", field: "cornerRadius" })).toBe("cornerRadius");
        expect(problemField({ reason: "too-small", field: "height", minMm: 10 })).toBe("height");
        expect(problemField({ reason: "too-wide", maxMm: 1 })).toBe("width");
        expect(problemField({ reason: "too-tall", maxMm: 1 })).toBe("height");
        expect(problemField({ reason: "corners-too-large", maxMm: 1 })).toBe("cornerRadius");
    });
});

describe("reading what is typed", () => {
    it("reads plain numbers with a dot (or a comma), nothing else", () => {
        expect(parseLength("63", "mm")).toBe(63);
        expect(parseLength(" 63.5 ", "mm")).toBe(63.5);
        expect(parseLength("63.", "mm")).toBe(63);
        expect(parseLength(".5", "mm")).toBe(0.5);
        expect(parseLength("63,5", "mm")).toBe(63.5);
        expect(parseLength("", "mm")).toBeNull();
        expect(parseLength("abc", "mm")).toBeNull();
        expect(parseLength("1e3", "mm")).toBeNull();
        expect(parseLength("0x10", "mm")).toBeNull();
        expect(parseLength("6 3", "mm")).toBeNull();
    });

    it("turns inches into exact millimetres", () => {
        expect(parseLength("2.5", "in")).toBe(63.5);
        expect(parseLength("3.5", "in")).toBe(88.9);
        expect(parseLength("0.125", "in")).toBe(3.175);
        expect(parseLength("2.25", "in")).toBe(57.15);
    });

    it("keeps the exact stored length of a field that was not changed", () => {
        // Standard shown in inches reads 2.48 × 3.465 × 0.098: only the height was typed
        const texts = { ...sizeTexts(STANDARD, "in"), height: "3.5" };
        expect(texts.width).toBe("2.48");
        expect(textsToSize(texts, "in", STANDARD)).toEqual({ widthMm: 63, heightMm: 88.9, cornerRadiusMm: 2.5 });
    });

    it("finds why a typed size cannot be used, field by field", () => {
        const at = (t: Partial<Record<"width" | "height" | "cornerRadius", string>>) =>
            evaluateTexts({ ...sizeTexts(STANDARD, "mm"), ...t }, "mm", STANDARD, LETTER, 1);
        expect(at({}).problem).toBeNull();
        expect(at({ width: "" }).problem).toEqual({ reason: "not-a-number", field: "width" });
        expect(at({ height: "x" }).problem).toEqual({ reason: "not-a-number", field: "height" });
        expect(at({ cornerRadius: "-1" }).problem).toEqual({ reason: "not-a-number", field: "cornerRadius" });
        expect(at({ height: "5" }).problem).toEqual({ reason: "too-small", field: "height", minMm: 10 });
        expect(at({ width: "300" }).problem).toEqual({ reason: "too-wide", maxMm: 213.9 });
        expect(at({ height: "300" }).problem).toEqual({ reason: "too-tall", maxMm: 277.4 });
        expect(at({ cornerRadius: "40" }).problem).toEqual({ reason: "corners-too-large", maxMm: 31.5 });
        expect(at({ width: "70", height: "120" }).size).toEqual({ widthMm: 70, heightMm: 120, cornerRadiusMm: 2.5 });
    });
});

describe("switching the unit", () => {
    it("converts the stored size from its exact millimetres, back and forth without drift", () => {
        const inches = convertTexts(sizeTexts(STANDARD, "mm"), "mm", "in", STANDARD);
        expect(inches).toEqual({ width: "2.48", height: "3.465", cornerRadius: "0.098" });
        expect(convertTexts(inches, "in", "mm", STANDARD)).toEqual({ width: "63", height: "88", cornerRadius: "2.5" });
    });

    it("converts typed numbers and leaves anything else as typed", () => {
        const typed = { width: "2.5", height: "abc", cornerRadius: "" };
        expect(convertTexts(typed, "in", "mm", STANDARD)).toEqual({ width: "63.5", height: "abc", cornerRadius: "" });
    });

    it("states a preset's size in its own unit, a size of its own in the fields' unit", () => {
        expect(sizeUnit(POKER, "mm")).toBe("in");
        expect(sizeUnit(STANDARD, "in")).toBe("mm");
        expect(sizeUnit({ widthMm: 50, heightMm: 70, cornerRadiusMm: 2 }, "in")).toBe("in");
        expect(sizeUnit(cardSizePreset("tarot")!, "in")).toBe("mm");
    });
});
