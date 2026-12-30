import { describe, it, expect } from "vitest";
import {
    computeRevealScroll,
    findMatches,
    matchCountLabel,
    normalizeForFind,
    resolveActiveMatch,
    stepMatch,
    type FindableCard,
} from "./cardFind";

const card = (name: string, backName?: string): FindableCard => ({ uuid: name, name, backName });

const deck = [
    card("Sol Ring"),
    card("Swamp"),
    card("Lightning Bolt"),
    card("Swamp"),
    card("Urza's Saga"),
    card("Lim-Dûl's Vault"),
    card("Delver of Secrets", "Insectile Aberration"),
];

describe("normalizeForFind", () => {
    it("ignores case, accents and punctuation", () => {
        expect(normalizeForFind("Lim-Dûl's Vault")).toBe("lim duls vault");
        expect(normalizeForFind("  URZA’S   saga ")).toBe("urzas saga");
    });
});

describe("findMatches", () => {
    it("returns nothing for an empty or blank query", () => {
        expect(findMatches(deck, "")).toEqual([]);
        expect(findMatches(deck, "   ")).toEqual([]);
    });

    it("matches part of a name, in page order", () => {
        expect(findMatches(deck, "sw")).toEqual([1, 3]);
        expect(findMatches(deck, "bolt")).toEqual([2]);
    });

    it("is case and accent insensitive and ignores apostrophes", () => {
        expect(findMatches(deck, "SOL")).toEqual([0]);
        expect(findMatches(deck, "lim dul")).toEqual([5]);
        expect(findMatches(deck, "urzas")).toEqual([4]);
    });

    it("also searches a custom back face", () => {
        expect(findMatches(deck, "insectile")).toEqual([6]);
    });

    it("returns nothing when no card matches", () => {
        expect(findMatches(deck, "forest")).toEqual([]);
    });
});

describe("resolveActiveMatch", () => {
    it("starts at the first match without an anchor", () => {
        expect(resolveActiveMatch([1, 3], null)).toBe(0);
    });

    it("stays at or after the card that was showing", () => {
        expect(resolveActiveMatch([1, 3, 5], 2)).toBe(1);
        expect(resolveActiveMatch([1, 3, 5], 3)).toBe(1);
    });

    it("wraps to the first match when none is after the anchor", () => {
        expect(resolveActiveMatch([1, 3], 6)).toBe(0);
    });

    it("returns -1 without matches", () => {
        expect(resolveActiveMatch([], 2)).toBe(-1);
    });
});

describe("stepMatch", () => {
    it("moves forward and back, wrapping at both ends", () => {
        expect(stepMatch(0, 3, 1)).toBe(1);
        expect(stepMatch(2, 3, 1)).toBe(0);
        expect(stepMatch(0, 3, -1)).toBe(2);
        expect(stepMatch(1, 3, -1)).toBe(0);
    });

    it("starts from an end when nothing is active", () => {
        expect(stepMatch(-1, 3, 1)).toBe(0);
        expect(stepMatch(-1, 3, -1)).toBe(2);
    });

    it("stays on the only match", () => {
        expect(stepMatch(0, 1, 1)).toBe(0);
        expect(stepMatch(0, 1, -1)).toBe(0);
    });

    it("returns -1 without matches", () => {
        expect(stepMatch(0, 0, 1)).toBe(-1);
    });
});

describe("matchCountLabel", () => {
    it("reads as n of m", () => {
        expect(matchCountLabel(0, 4)).toBe("1 of 4");
        expect(matchCountLabel(3, 4)).toBe("4 of 4");
        expect(matchCountLabel(-1, 2)).toBe("1 of 2");
    });

    it("says when nothing matches", () => {
        expect(matchCountLabel(-1, 0)).toBe("No matches");
    });
});

describe("computeRevealScroll", () => {
    const view = { scrollTop: 1000, scrollLeft: 0, clientWidth: 800, clientHeight: 600 };

    it("does not scroll when the card is already fully visible", () => {
        expect(computeRevealScroll({ top: 1100, left: 100, width: 200, height: 280 }, view)).toBeNull();
    });

    it("centres a card that is below the view", () => {
        expect(computeRevealScroll({ top: 2000, left: 100, width: 200, height: 280 }, view)).toEqual({ top: 1840, left: 0 });
    });

    it("centres a card that is cut off at the top", () => {
        expect(computeRevealScroll({ top: 990, left: 100, width: 200, height: 280 }, view)).toEqual({ top: 830, left: 0 });
    });

    it("never scrolls above the top", () => {
        expect(computeRevealScroll({ top: 10, left: 100, width: 200, height: 280 }, view)).toEqual({ top: 0, left: 0 });
    });

    it("treats the strip under the floating controls as hidden", () => {
        const nearBottom = { top: 1300, left: 100, width: 200, height: 260 };
        expect(computeRevealScroll(nearBottom, view)).toBeNull();
        expect(computeRevealScroll(nearBottom, view, { bottomInset: 100 })).toEqual({ top: 1130, left: 0 });
    });

    it("scrolls sideways only when the card is outside horizontally", () => {
        expect(computeRevealScroll({ top: 1100, left: 900, width: 200, height: 280 }, view)).toEqual({ top: 1000, left: 600 });
    });
});
