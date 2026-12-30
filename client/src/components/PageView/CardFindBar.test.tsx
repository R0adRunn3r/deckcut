import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import { CardFindBar } from "./CardFindBar";
import type { FindableCard } from "./cardFind";

const guards = vi.hoisted(() => ({ covered: false }));
vi.mock("@/helpers/interactionGuards", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/helpers/interactionGuards")>()),
    isPageViewCovered: () => guards.covered,
    isMacPlatform: () => false,
}));

const cards: FindableCard[] = [
    { uuid: "sol", name: "Sol Ring" },
    { uuid: "swamp-1", name: "Swamp" },
    { uuid: "bolt", name: "Lightning Bolt" },
    { uuid: "swamp-2", name: "Swamp" },
];

function pressCtrlF(target: EventTarget = document.body) {
    const event = new KeyboardEvent("keydown", { key: "f", ctrlKey: true, bubbles: true, cancelable: true });
    act(() => { target.dispatchEvent(event); });
    return event;
}

describe("CardFindBar", () => {
    const onReveal = vi.fn();

    beforeEach(() => {
        guards.covered = false;
        onReveal.mockClear();
    });

    afterEach(() => {
        cleanup();
        document.body.innerHTML = "";
    });

    it("shows a find button with its shortcut, and nothing without cards", () => {
        const { rerender } = render(<CardFindBar cards={cards} onReveal={onReveal} />);
        const button = screen.getByRole("button", { name: "Find a card" });
        expect(button.getAttribute("title")).toBe("Find a card (Ctrl+F)");
        rerender(<CardFindBar cards={[]} onReveal={onReveal} />);
        expect(screen.queryByRole("button", { name: "Find a card" })).toBeNull();
    });

    it("opens from the button and focuses the field", () => {
        render(<CardFindBar cards={cards} onReveal={onReveal} />);
        fireEvent.click(screen.getByRole("button", { name: "Find a card" }));
        expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Card name" }));
    });

    it("counts matches and moves between them with Enter and Shift+Enter", () => {
        render(<CardFindBar cards={cards} onReveal={onReveal} />);
        fireEvent.click(screen.getByRole("button", { name: "Find a card" }));
        const input = screen.getByRole("textbox", { name: "Card name" });

        fireEvent.change(input, { target: { value: "sw" } });
        expect(screen.getByText("1 of 2")).toBeDefined();
        expect(onReveal).toHaveBeenLastCalledWith("swamp-1");

        fireEvent.keyDown(input, { key: "Enter" });
        expect(screen.getByText("2 of 2")).toBeDefined();
        expect(onReveal).toHaveBeenLastCalledWith("swamp-2");

        fireEvent.keyDown(input, { key: "Enter" });
        expect(onReveal).toHaveBeenLastCalledWith("swamp-1");

        fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
        expect(onReveal).toHaveBeenLastCalledWith("swamp-2");

        fireEvent.click(screen.getByRole("button", { name: "Previous match" }));
        expect(onReveal).toHaveBeenLastCalledWith("swamp-1");
        fireEvent.click(screen.getByRole("button", { name: "Next match" }));
        expect(onReveal).toHaveBeenLastCalledWith("swamp-2");
    });

    it("stays on the shown card while the query still matches it", () => {
        render(<CardFindBar cards={cards} onReveal={onReveal} />);
        fireEvent.click(screen.getByRole("button", { name: "Find a card" }));
        const input = screen.getByRole("textbox", { name: "Card name" });
        fireEvent.change(input, { target: { value: "s" } });
        expect(onReveal).toHaveBeenLastCalledWith("sol");
        onReveal.mockClear();
        fireEvent.change(input, { target: { value: "so" } });
        expect(onReveal).not.toHaveBeenCalled();
        fireEvent.change(input, { target: { value: "sw" } });
        expect(onReveal).toHaveBeenLastCalledWith("swamp-1");
    });

    it("says when nothing matches and disables the arrows", () => {
        render(<CardFindBar cards={cards} onReveal={onReveal} />);
        fireEvent.click(screen.getByRole("button", { name: "Find a card" }));
        fireEvent.change(screen.getByRole("textbox", { name: "Card name" }), { target: { value: "forest" } });
        expect(screen.getByText("No matches")).toBeDefined();
        expect(screen.getByRole("button", { name: "Next match" }).hasAttribute("disabled")).toBe(true);
        expect(screen.getByRole("button", { name: "Previous match" }).hasAttribute("disabled")).toBe(true);
    });

    it("opens with Ctrl+F and keeps the browser's own find from opening", () => {
        render(<CardFindBar cards={cards} onReveal={onReveal} />);
        const event = pressCtrlF();
        expect(event.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Card name" }));
    });

    it("hands a second Ctrl+F inside the bar to the browser", () => {
        render(<CardFindBar cards={cards} onReveal={onReveal} />);
        pressCtrlF();
        const input = screen.getByRole("textbox", { name: "Card name" });
        expect(pressCtrlF(input).defaultPrevented).toBe(false);
    });

    it("leaves Ctrl+F alone in other text fields, when covered, or without cards", () => {
        const { rerender } = render(<CardFindBar cards={cards} onReveal={onReveal} />);
        const textarea = document.createElement("textarea");
        document.body.appendChild(textarea);
        textarea.focus();
        expect(pressCtrlF(textarea).defaultPrevented).toBe(false);
        textarea.blur();

        guards.covered = true;
        expect(pressCtrlF().defaultPrevented).toBe(false);
        guards.covered = false;

        rerender(<CardFindBar cards={[]} onReveal={onReveal} />);
        expect(pressCtrlF().defaultPrevented).toBe(false);
        expect(screen.queryByRole("search")).toBeNull();
    });

    it("ignores Ctrl+F while the page view is an inactive mobile tab", () => {
        render(<CardFindBar cards={cards} onReveal={onReveal} mobile active={false} />);
        expect(pressCtrlF().defaultPrevented).toBe(false);
    });

    it("closes with Escape, returns focus and does not clear the selection", () => {
        const outside = document.createElement("button");
        outside.textContent = "elsewhere";
        document.body.appendChild(outside);
        const pageEscape = vi.fn();
        document.addEventListener("keydown", pageEscape);

        render(<CardFindBar cards={cards} onReveal={onReveal} />);
        outside.focus();
        pressCtrlF(outside);
        pageEscape.mockClear();
        fireEvent.keyDown(screen.getByRole("textbox", { name: "Card name" }), { key: "Escape" });

        expect(screen.queryByRole("search")).toBeNull();
        expect(document.activeElement).toBe(outside);
        expect(pageEscape).not.toHaveBeenCalled();
        document.removeEventListener("keydown", pageEscape);
    });

    it("returns focus to the find button when opened from it", () => {
        render(<CardFindBar cards={cards} onReveal={onReveal} />);
        const button = screen.getByRole("button", { name: "Find a card" });
        button.focus();
        fireEvent.click(button);
        fireEvent.click(screen.getByRole("button", { name: "Close find" }));
        expect(document.activeElement).toBe(screen.getByRole("button", { name: "Find a card" }));
    });

    it("keeps the query when reopened", () => {
        render(<CardFindBar cards={cards} onReveal={onReveal} />);
        pressCtrlF();
        fireEvent.change(screen.getByRole("textbox", { name: "Card name" }), { target: { value: "bolt" } });
        fireEvent.keyDown(screen.getByRole("textbox", { name: "Card name" }), { key: "Escape" });
        pressCtrlF();
        expect((screen.getByRole("textbox", { name: "Card name" }) as HTMLInputElement).value).toBe("bolt");
        expect(screen.getByText("1 of 1")).toBeDefined();
    });
});
