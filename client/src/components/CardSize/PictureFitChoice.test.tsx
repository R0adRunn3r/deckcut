import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { useSettingsStore } from "@/store/settings";
import { PictureFitChoice, PICTURE_FIT_FOCUS_SELECTOR } from "./PictureFitChoice";

const otherShape = vi.hoisted(() => ({ count: 0 }));
vi.mock("./useOtherShapeCount", () => ({ useOtherShapeCount: () => otherShape.count }));

const store = () => useSettingsStore.getState();

describe("PictureFitChoice", () => {
    beforeEach(() => {
        store().resetSettings();
        otherShape.count = 2;
    });

    it("is not there while every printed picture is the card's shape", () => {
        otherShape.count = 0;
        const { container } = render(<PictureFitChoice />);
        expect(container.firstChild).toBeNull();
    });

    it("says how many pictures have another shape than the card, naming the card in its own unit, in both units", () => {
        store().setCardSizePreset("tarot");
        const { rerender } = render(<PictureFitChoice />);
        expect(screen.getByText("Pictures of another shape")).toBeDefined();
        expect(screen.getByText("2 pictures have a different shape from this card (70 × 120 mm).")).toBeDefined();
        act(() => { store().setCardSizePreset("poker"); });
        otherShape.count = 1;
        rerender(<PictureFitChoice />);
        expect(screen.getByText("1 picture has a different shape from this card (2.5 × 3.5 in).")).toBeDefined();
    });

    it("offers the two fits as a labelled radio group described by the count", () => {
        render(<PictureFitChoice />);
        const group = screen.getByRole("radiogroup", { name: "Pictures of another shape" });
        expect(document.getElementById(group.getAttribute("aria-describedby")!)?.textContent).toBe("2 pictures have a different shape from this card (63 × 88 mm).");
        const fill = screen.getByRole("radio", { name: /Fill the card/ });
        const whole = screen.getByRole("radio", { name: /Show the whole picture/ });
        expect(fill).toBeChecked();
        expect(screen.getByText("Trims the edges that do not fit.")).toBeDefined();
        expect(screen.getByText("Fills the gap the way the bleed does: Extend the edge.")).toBeDefined();
        fireEvent.click(whole);
        expect(store().pictureFit).toBe("whole");
        expect(whole).toBeChecked();
        // The link from the card size lands on the chosen fit
        expect(document.querySelector(PICTURE_FIT_FOCUS_SELECTOR)).toBe(whole);
    });

    it("names the project's bleed type", () => {
        useSettingsStore.setState({ bleedFill: "mirror" });
        render(<PictureFitChoice />);
        expect(screen.getByText("Fills the gap the way the bleed does: Mirror.")).toBeDefined();
    });

    it("says the gap stays blank while bleed is off", () => {
        useSettingsStore.setState({ bleedEdge: false });
        render(<PictureFitChoice />);
        expect(screen.getByText("Leaves the gap blank. Turn bleed on to fill it.")).toBeDefined();
        expect(screen.queryByText(/the way the bleed does/)).toBeNull();
    });
});
