import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { ArtworkModalCardNav, ArtworkModalNavigationArrows } from "./ArtworkModalHeader";

describe("card navigation in the card window", () => {
    it("in the header: previous, the place, next, as named 44 px buttons", () => {
        const onPrev = vi.fn();
        const onNext = vi.fn();
        render(<ArtworkModalCardNav modalIndex={1} allCardsLength={9} onPrev={onPrev} onNext={onNext} />);
        const group = screen.getByRole("group", { name: "Cards" });
        expect(group).toHaveTextContent("Card 2 of 9");
        const prev = within(group).getByRole("button", { name: "Previous card" });
        const next = within(group).getByRole("button", { name: "Next card" });
        expect(prev.className).toContain("size-11");
        expect(next.className).toContain("size-11");
        fireEvent.click(prev);
        fireEvent.click(next);
        expect(onPrev).toHaveBeenCalledTimes(1);
        expect(onNext).toHaveBeenCalledTimes(1);
    });

    it("says nothing for a single card", () => {
        const { container } = render(<ArtworkModalCardNav modalIndex={0} allCardsLength={1} onPrev={() => {}} onNext={() => {}} />);
        expect(container).toBeEmptyDOMElement();
    });

    it("the arrows at the sides are for wide screens only, where they lie outside the window", () => {
        render(<ArtworkModalNavigationArrows canGoPrev canGoNext onPrev={() => {}} onNext={() => {}} />);
        for (const name of ["Previous card", "Next card"]) {
            expect(screen.getByRole("button", { name }).className).toContain("max-lg:hidden");
        }
    });
});
