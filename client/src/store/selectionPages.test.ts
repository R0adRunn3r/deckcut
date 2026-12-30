import { describe, it, expect } from "vitest";
import { pageOfCard, pageSelectionExpansion, pagesWithSelection, uuidsOnPages } from "./selectionPages";

const pages = [
    ["a", "b", "c"],
    ["d", "e", "f"],
    ["g"],
];

describe("pageOfCard", () => {
    it("finds the page holding a card", () => {
        expect(pageOfCard(pages, "a")).toBe(0);
        expect(pageOfCard(pages, "e")).toBe(1);
        expect(pageOfCard(pages, "g")).toBe(2);
        expect(pageOfCard(pages, "zzz")).toBe(-1);
    });
});

describe("pagesWithSelection", () => {
    it("lists pages that hold a selected card, in page order", () => {
        expect(pagesWithSelection(pages, new Set(["g", "b"]))).toEqual([0, 2]);
        expect(pagesWithSelection(pages, new Set())).toEqual([]);
    });
});

describe("uuidsOnPages", () => {
    it("returns every card on the given pages", () => {
        expect(uuidsOnPages(pages, [0, 2])).toEqual(["a", "b", "c", "g"]);
        expect(uuidsOnPages(pages, [7])).toEqual([]);
    });
});

describe("pageSelectionExpansion", () => {
    it("adds the rest of the page of a selected card", () => {
        expect(pageSelectionExpansion(pages, new Set(["e"]))).toEqual({ pageCount: 1, uuids: ["d", "f"] });
    });

    it("covers every page that holds a selected card", () => {
        expect(pageSelectionExpansion(pages, new Set(["a", "f"]))).toEqual({ pageCount: 2, uuids: ["b", "c", "d", "e"] });
    });

    it("has nothing to add when those pages are already fully selected", () => {
        expect(pageSelectionExpansion(pages, new Set(["d", "e", "f"]))).toEqual({ pageCount: 1, uuids: [] });
    });

    it("has nothing to add without a selection", () => {
        expect(pageSelectionExpansion(pages, new Set())).toEqual({ pageCount: 0, uuids: [] });
    });
});
