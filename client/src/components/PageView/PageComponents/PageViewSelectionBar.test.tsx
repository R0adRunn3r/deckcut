import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { PageViewSelectionBar } from "./PageViewSelectionBar";
import { selectionBarLayout } from "./selectionBarLayout";
import { useSelectionStore } from "@/store/selection";

const pages = [
    ["a", "b", "c"],
    ["d", "e", "f"],
];

const select = (...uuids: string[]) => act(() => { useSelectionStore.setState({ selectedCards: new Set(uuids) }); });

describe("PageViewSelectionBar", () => {
    beforeEach(() => {
        useSelectionStore.setState({ selectedCards: new Set(), lastClickedIndex: null });
    });

    it("stays hidden without a selection", () => {
        render(<PageViewSelectionBar pages={pages} />);
        expect(screen.queryByRole("toolbar")).toBeNull();
    });

    it("selects the rest of the page of the selected card", () => {
        select("e");
        render(<PageViewSelectionBar pages={pages} />);
        const button = screen.getByRole("button", { name: "Select Page" });
        fireEvent.click(button);
        expect([...useSelectionStore.getState().selectedCards].sort()).toEqual(["d", "e", "f"]);
        expect(screen.getByText("3 selected")).toBeDefined();
        // The page is complete now
        expect(button.hasAttribute("disabled")).toBe(true);
    });

    it("covers every page that holds a selected card", () => {
        select("a", "f");
        render(<PageViewSelectionBar pages={pages} />);
        fireEvent.click(screen.getByRole("button", { name: "Select 2 Pages" }));
        expect(useSelectionStore.getState().selectedCards.size).toBe(6);
    });

    it("selects all front cards, not back faces", () => {
        select("a");
        render(<PageViewSelectionBar pages={pages} />);
        fireEvent.click(screen.getByRole("button", { name: "Select All" }));
        expect([...useSelectionStore.getState().selectedCards]).toEqual(["a", "b", "c", "d", "e", "f"]);
    });

    it("keeps labels for screen readers when the buttons show icons only", () => {
        select("a");
        render(<PageViewSelectionBar pages={pages} mobile />);
        expect(screen.getByRole("button", { name: "Select Page" })).toBeDefined();
        expect(screen.getByRole("button", { name: "Deselect" })).toBeDefined();
    });
});

describe("selectionBarLayout", () => {
    it("shows labels and sits beside the floating controls when there is room", () => {
        expect(selectionBarLayout(1100)).toEqual({ compact: false, raised: false });
    });

    it("drops the labels first, then moves above the controls", () => {
        expect(selectionBarLayout(700)).toEqual({ compact: true, raised: false });
        expect(selectionBarLayout(384)).toEqual({ compact: true, raised: true });
    });
});
