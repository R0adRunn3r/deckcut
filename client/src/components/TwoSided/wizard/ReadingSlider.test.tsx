import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { FineComb } from "./FineComb";
import { ReadingSlider } from "./ReadingSlider";
import { keyToValue, stepValue } from "./sliderKeys";
import type { Side } from "./format";

function Controlled({ axis, start = null, past, inch }: { axis: "across" | "updown"; start?: number | null; past?: boolean; inch?: boolean }) {
    const [v, setV] = useState<number | null>(start);
    const [ud, setUd] = useState<number | null>(null);
    return (
        <>
            <ReadingSlider
                axis={axis}
                site="A"
                value={v}
                onChange={(n) => setV((prev) => (typeof n === "function" ? n(prev) : n))}
                inch={inch}
                past={past ? { sides: ["left", "right", "up", "down"] as Side[], onPick: (s) => (s === "left" || s === "right" ? setV(s === "left" ? -8.5 : 8.5) : setUd(s === "up" ? -8.5 : 8.5)) } : null}
            />
            <output data-testid="ud">{String(ud)}</output>
        </>
    );
}

describe("sliderKeys", () => {
    it("steps a quarter of a millimetre (a mark, or halfway between two), pages 2 mm, Home and End the ends", () => {
        expect(stepValue(null, 0.5)).toBe(0);
        expect(stepValue(1, 0.5)).toBe(1.5);
        expect(stepValue(7.5, 2)).toBe(8);
        expect(stepValue(-8, -0.5)).toBe(-8);
        // Past the end: inward comes back to the end, outward stays past
        expect(stepValue(8.5, -0.5)).toBe(8);
        expect(stepValue(8.5, 0.5)).toBe(8.5);
        expect(keyToValue("across", "ArrowRight", 1)).toBe(1.25);
        expect(keyToValue("across", "ArrowLeft", 1)).toBe(0.75);
        // Halfway between two marks is a value of its own
        expect(keyToValue("across", "ArrowRight", 1.25)).toBe(1.5);
        expect(keyToValue("across", "PageUp", 1)).toBe(3);
        expect(keyToValue("across", "PageDown", 1)).toBe(-1);
        expect(keyToValue("across", "Home", 1)).toBe(-8);
        expect(keyToValue("across", "End", 1)).toBe(8);
        // Up-down: Up moves the line up (negative is up), Page Up 2 mm up
        expect(keyToValue("updown", "ArrowUp", 0)).toBe(-0.25);
        expect(keyToValue("updown", "ArrowDown", 0)).toBe(0.25);
        expect(keyToValue("updown", "PageUp", 0)).toBe(-2);
        expect(keyToValue("updown", "Home", 3)).toBe(-8);
        expect(keyToValue("updown", "Tab", 3)).toBeNull();
    });
});

describe("ReadingSlider", () => {
    it("is a slider that says its value in words", () => {
        render(<Controlled axis="across" start={1.5} />);
        const s = screen.getByRole("slider", { name: "Across, A" });
        expect(s).toHaveAttribute("aria-valuemin", "-8");
        expect(s).toHaveAttribute("aria-valuemax", "8");
        expect(s).toHaveAttribute("aria-valuenow", "1.5");
        expect(s).toHaveAttribute("aria-valuetext", "1.5 millimetres right");
        expect(screen.getByText("1.5 mm right")).toBeInTheDocument();
    });

    it("moves with the keyboard: arrows, Page Up/Down, Home and End", () => {
        render(<Controlled axis="across" />);
        const s = screen.getByRole("slider");
        expect(s).toHaveAttribute("aria-valuetext", "Not set");
        expect(s).not.toHaveAttribute("aria-valuenow");
        fireEvent.keyDown(s, { key: "ArrowRight" });
        expect(s).toHaveAttribute("aria-valuetext", "On 0");
        fireEvent.keyDown(s, { key: "ArrowRight" });
        expect(s).toHaveAttribute("aria-valuetext", "0.25 millimetres right");
        fireEvent.keyDown(s, { key: "ArrowRight" });
        fireEvent.keyDown(s, { key: "ArrowRight" });
        fireEvent.keyDown(s, { key: "ArrowRight" });
        expect(s).toHaveAttribute("aria-valuetext", "1 millimetre right");
        fireEvent.keyDown(s, { key: "PageDown" });
        expect(s).toHaveAttribute("aria-valuetext", "1 millimetre left");
        fireEvent.keyDown(s, { key: "End" });
        expect(s).toHaveAttribute("aria-valuenow", "8");
        fireEvent.keyDown(s, { key: "Home" });
        expect(s).toHaveAttribute("aria-valuetext", "8 millimetres left");
    });

    it("the up-down scale moves up with the Up key, and has big arrow buttons", () => {
        render(<Controlled axis="updown" start={0} />);
        const s = screen.getByRole("slider", { name: "Up-down, A" });
        expect(s).toHaveAttribute("aria-orientation", "vertical");
        fireEvent.keyDown(s, { key: "ArrowUp" });
        fireEvent.keyDown(s, { key: "ArrowUp" });
        expect(s).toHaveAttribute("aria-valuetext", "0.5 millimetres up");
        fireEvent.click(screen.getByRole("button", { name: "Move down" }));
        expect(s).toHaveAttribute("aria-valuetext", "0.25 millimetres up");
        fireEvent.keyDown(s, { key: "PageDown" });
        expect(screen.getByText("1.75 mm down")).toBeInTheDocument();
    });

    it("a click or a drag puts the line where the pointer is, in quarter millimetres", () => {
        render(<Controlled axis="across" />);
        const s = screen.getByRole("slider");
        const svg = s.querySelector("svg")!;
        // The scale is drawn 368 units wide: 40 of margin, 18 per millimetre
        svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 368, height: 74, right: 368, bottom: 74, x: 0, y: 0, toJSON: () => ({}) });
        svg.setPointerCapture = vi.fn();
        svg.hasPointerCapture = () => true;
        svg.releasePointerCapture = vi.fn();
        // 0 is at 40 + 8 * 18 = 184; 1.5 right at 211
        fireEvent.pointerDown(svg, { clientX: 212, clientY: 30, button: 0, pointerId: 1 });
        expect(s).toHaveAttribute("aria-valuetext", "1.5 millimetres right");
        fireEvent.pointerMove(svg, { clientX: 130, clientY: 30, pointerId: 1 });
        expect(s).toHaveAttribute("aria-valuetext", "3 millimetres left");
        // Halfway between the 2 and the 2.5 marks: 40 + 10.25 * 18 = 224.5
        fireEvent.pointerMove(svg, { clientX: 224.5, clientY: 30, pointerId: 1 });
        expect(s).toHaveAttribute("aria-valuetext", "2.25 millimetres right");
        // Beyond the end it stops at 8
        fireEvent.pointerMove(svg, { clientX: 400, clientY: 30, pointerId: 1 });
        expect(s).toHaveAttribute("aria-valuenow", "8");
        fireEvent.pointerUp(svg, { pointerId: 1 });
        expect(document.activeElement).toBe(s);
    });

    it("'past the end of the scale' offers the four ends of the place", () => {
        render(<Controlled axis="across" past />);
        fireEvent.click(screen.getByRole("button", { name: "The line is past the end of the scale" }));
        expect(screen.getByText("Which end?")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Past the right end" }));
        const s = screen.getByRole("slider");
        expect(s).toHaveAttribute("aria-valuetext", "Past the right end");
        expect(screen.getByText("Past the right end")).toBeInTheDocument();
        // An arrow inward brings it back onto the scale
        fireEvent.keyDown(s, { key: "ArrowLeft" });
        expect(s).toHaveAttribute("aria-valuenow", "8");
        // The top and bottom ends belong to the up-down scale
        fireEvent.click(screen.getByRole("button", { name: "The line is past the end of the scale" }));
        fireEvent.click(screen.getByRole("button", { name: "Past the top end" }));
        expect(screen.getByTestId("ud")).toHaveTextContent("-8.5");
    });

    it("a burst of keys in one tick never loses a step (held key, assistive tools)", () => {
        render(<Controlled axis="across" start={0} />);
        const s = screen.getByRole("slider");
        act(() => {
            for (let i = 0; i < 3; i++) s.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
        });
        expect(s).toHaveAttribute("aria-valuetext", "0.75 millimetres right");
        act(() => {
            s.dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown", bubbles: true }));
            s.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
        });
        expect(s).toHaveAttribute("aria-valuetext", "1.5 millimetres left");
        // The big buttons too
        act(() => {
            const btn = screen.getByRole("button", { name: "Move right" });
            btn.click();
            btn.click();
        });
        expect(s).toHaveAttribute("aria-valuetext", "1 millimetre left");
    });

    it("on inch paper the length also comes in inches", () => {
        render(<Controlled axis="across" start={1.5} inch />);
        expect(screen.getByText("1.5 mm right (0.06 in)")).toBeInTheDocument();
    });
});

function ControlledComb({ axis = "across" as "across" | "updown", start = null as number | null }) {
    const [v, setV] = useState<number | null>(start);
    return <FineComb axis={axis} value={v} onChange={(k) => setV((prev) => (typeof k === "function" ? k(prev) : k))} label="A, Across" />;
}

describe("FineComb", () => {
    it("picks the pair that lines up, by keyboard, pointer or the big buttons", () => {
        render(<ControlledComb />);
        const s = screen.getByRole("slider", { name: "A, Across" });
        expect(s).toHaveAttribute("aria-valuetext", "Not set");
        fireEvent.keyDown(s, { key: "ArrowRight" });
        expect(s).toHaveAttribute("aria-valuetext", "Pair 0");
        fireEvent.keyDown(s, { key: "ArrowRight" });
        fireEvent.keyDown(s, { key: "ArrowRight" });
        expect(s).toHaveAttribute("aria-valuetext", "Pair 2 right");
        fireEvent.keyDown(s, { key: "Home" });
        expect(s).toHaveAttribute("aria-valuenow", "-5");
        // The big buttons (shown on a phone) move one pair
        fireEvent.click(screen.getByRole("button", { name: "Move right, A, Across" }));
        expect(s).toHaveAttribute("aria-valuetext", "Pair 4 left");
        const svg = s.querySelector("svg")!;
        svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 252, height: 74, right: 252, bottom: 74, x: 0, y: 0, toJSON: () => ({}) });
        svg.setPointerCapture = vi.fn();
        // Pair k sits at 36 + (k + 5) * 18: pair 1 right at 144
        fireEvent.pointerDown(svg, { clientX: 146, clientY: 30, button: 0, pointerId: 1 });
        expect(s).toHaveAttribute("aria-valuetext", "Pair 1 right");
    });

    it("a burst of keys in one tick never loses a pair", () => {
        render(<ControlledComb start={0} />);
        const s = screen.getByRole("slider");
        act(() => {
            for (let i = 0; i < 3; i++) s.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
        });
        expect(s).toHaveAttribute("aria-valuetext", "Pair 3 right");
    });
});
