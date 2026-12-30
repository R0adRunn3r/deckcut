import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { createPortal } from "react-dom";
import { describe, it, expect, vi } from "vitest";
import { ResponsiveModal } from "./ResponsiveModal";
import { ToggleButtonGroup } from "./ToggleButtonGroup";

describe("ResponsiveModal", () => {
    describe("rendering", () => {
        it("should render when isOpen is true", () => {
            render(
                <ResponsiveModal isOpen={true} onClose={() => { }}>
                    <div>Modal Content</div>
                </ResponsiveModal>
            );

            expect(screen.getByText("Modal Content")).toBeDefined();
        });

        it("should not render when isOpen is false", () => {
            render(
                <ResponsiveModal isOpen={false} onClose={() => { }}>
                    <div>Modal Content</div>
                </ResponsiveModal>
            );

            expect(screen.queryByText("Modal Content")).toBeNull();
        });

        it("should render with custom header", () => {
            render(
                <ResponsiveModal
                    isOpen={true}
                    onClose={() => { }}
                    header={<div>Custom Header</div>}
                >
                    <div>Modal Content</div>
                </ResponsiveModal>
            );

            expect(screen.getByText("Custom Header")).toBeDefined();
        });

        it("should render with title", () => {
            render(
                <ResponsiveModal
                    isOpen={true}
                    onClose={() => { }}
                    title="Modal Title"
                >
                    <div>Modal Content</div>
                </ResponsiveModal>
            );

            expect(screen.getByText("Modal Title")).toBeDefined();
        });
    });

    describe("close behavior", () => {
        it("should call onClose when backdrop is clicked", () => {
            const onClose = vi.fn();
            render(
                <ResponsiveModal isOpen={true} onClose={onClose}>
                    <div>Modal Content</div>
                </ResponsiveModal>
            );

            // Click the backdrop (portaled to document.body, find via class)
            const backdrop = document.querySelector('.fixed.inset-0');
            if (backdrop) {
                fireEvent.click(backdrop);
            }
            expect(onClose).toHaveBeenCalled();
        });

        it("should NOT call onClose when modal container is clicked", () => {
            const onClose = vi.fn();
            render(
                <ResponsiveModal isOpen={true} onClose={onClose}>
                    <div>Modal Content</div>
                </ResponsiveModal>
            );

            // Click the modal content
            fireEvent.click(screen.getByText("Modal Content"));
            expect(onClose).not.toHaveBeenCalled();
        });

        it("should call onClose when escape key is pressed", () => {
            const onClose = vi.fn();
            render(
                <ResponsiveModal isOpen={true} onClose={onClose}>
                    <div>Modal Content</div>
                </ResponsiveModal>
            );

            fireEvent.keyDown(window, { key: "Escape" });
            expect(onClose).toHaveBeenCalled();
        });
    });

    describe("one window over another", () => {
        it("Escape closes the one on top first, then the one under it", () => {
            const closed: string[] = [];
            const Two = ({ top }: { top: boolean }) => (
                <>
                    <ResponsiveModal isOpen={true} onClose={() => closed.push("under")}><p>Under</p></ResponsiveModal>
                    <ResponsiveModal isOpen={top} onClose={() => closed.push("top")}><p>Top</p></ResponsiveModal>
                </>
            );
            const view = render(<Two top={true} />);
            fireEvent.keyDown(window, { key: "Escape" });
            expect(closed).toEqual(["top"]);
            view.rerender(<Two top={false} />);
            fireEvent.keyDown(window, { key: "Escape" });
            expect(closed).toEqual(["top", "under"]);
        });

        it("the order is the order they were opened in, not the one they are written in", () => {
            const closed: string[] = [];
            const Two = ({ first }: { first: boolean }) => (
                <>
                    <ResponsiveModal isOpen={first} onClose={() => closed.push("first")}><p>First</p></ResponsiveModal>
                    <ResponsiveModal isOpen={true} onClose={() => closed.push("second")}><p>Second</p></ResponsiveModal>
                </>
            );
            const view = render(<Two first={false} />);
            view.rerender(<Two first={true} />);
            fireEvent.keyDown(window, { key: "Escape" });
            expect(closed).toEqual(["first"]);
        });
    });

    describe("the keyboard", () => {
        it("goes into the window when it opens and back to where it was when it closes", () => {
            const Page = ({ open }: { open: boolean }) => (
                <>
                    <button>Opener</button>
                    <ResponsiveModal isOpen={open} onClose={() => { }} title="A window"><button>Inside</button></ResponsiveModal>
                </>
            );
            const view = render(<Page open={false} />);
            screen.getByText("Opener").focus();
            view.rerender(<Page open={true} />);
            const dialog = screen.getByRole("dialog", { name: "A window" });
            expect(document.activeElement).toBe(dialog);
            view.rerender(<Page open={false} />);
            expect(document.activeElement).toBe(screen.getByText("Opener"));
        });

        it("stays in the field of a window that opens over another one at the same moment, then goes to the one below, then back", () => {
            const Page = ({ below, above }: { below: boolean; above: boolean }) => (
                <>
                    <button>Opener</button>
                    <ResponsiveModal isOpen={below} onClose={() => { }} label="Card"><button>Inside</button></ResponsiveModal>
                    <ResponsiveModal isOpen={above} onClose={() => { }} label="Search"><input autoFocus aria-label="Words" /></ResponsiveModal>
                </>
            );
            const view = render(<Page below={false} above={false} />);
            screen.getByText("Opener").focus();
            view.rerender(<Page below={true} above={true} />);
            expect(document.activeElement).toBe(screen.getByLabelText("Words"));
            view.rerender(<Page below={true} above={false} />);
            expect(document.activeElement).toBe(screen.getByRole("dialog", { name: "Card" }));
            view.rerender(<Page below={false} above={false} />);
            expect(document.activeElement).toBe(screen.getByText("Opener"));
        });

        it("stays in a field that takes it by itself, and still goes back to where it was", () => {
            const Page = ({ open }: { open: boolean }) => (
                <>
                    <button>Opener</button>
                    <ResponsiveModal isOpen={open} onClose={() => { }} label="Search"><input autoFocus aria-label="Words" /></ResponsiveModal>
                </>
            );
            const view = render(<Page open={false} />);
            screen.getByText("Opener").focus();
            view.rerender(<Page open={true} />);
            expect(document.activeElement).toBe(screen.getByLabelText("Words"));
            expect(screen.getByRole("dialog", { name: "Search" })).toBeDefined();
            view.rerender(<Page open={false} />);
            expect(document.activeElement).toBe(screen.getByText("Opener"));
        });

        it("goes round inside the window with Tab and Shift+Tab, with what is drawn over it and the controls at its sides, and never to the page behind", () => {
            render(
                <>
                    <button>Behind</button>
                    <button data-window-part="">Beside</button>
                    <ResponsiveModal isOpen={true} onClose={() => { }} label="Card"><button>First</button><button disabled>Off</button><button tabIndex={-1}>Not a stop</button><button>Second</button></ResponsiveModal>
                    {createPortal(<div><button>In a list over it</button></div>, document.body)}
                </>
            );
            const at = () => document.activeElement?.textContent;
            /** What the Tab key does: true when it was left to the browser */
            const tab = (shiftKey = false) => fireEvent.keyDown(document.activeElement!, { key: "Tab", shiftKey });
            expect(document.activeElement).toBe(screen.getByRole("dialog"));
            expect([tab(), at()]).toEqual([false, "First"]);
            // Inside, the browser's own order
            expect([tab(), at()]).toEqual([true, "First"]);
            screen.getByText("Second").focus();
            expect([tab(), at()]).toEqual([true, "Second"]);
            screen.getByText("In a list over it").focus();
            expect([tab(), at()]).toEqual([false, "Beside"]);
            expect([tab(), at()]).toEqual([false, "First"]);
            expect([tab(true), at()]).toEqual([false, "Beside"]);
            expect([tab(true), at()]).toEqual([false, "In a list over it"]);
            // From the page behind it comes back in
            screen.getByText("Behind").focus();
            expect([tab(), at()]).toEqual([false, "First"]);
            (document.activeElement as HTMLElement).blur();
            expect([tab(true), at()]).toEqual([false, "Beside"]);
        });

        it("is held by the window when what it was on is taken away, and by the one on top when there are two", async () => {
            const Page = ({ more, second }: { more: boolean; second: boolean }) => (
                <>
                    <ResponsiveModal isOpen={true} onClose={() => { }} label="Card">{more && <button>Going</button>}<button>Staying</button></ResponsiveModal>
                    <ResponsiveModal isOpen={second} onClose={() => { }} label="Search">{more && <button>Going too</button>}</ResponsiveModal>
                </>
            );
            const view = render(<Page more={true} second={false} />);
            screen.getByText("Going").focus();
            view.rerender(<Page more={false} second={false} />);
            await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("dialog", { name: "Card" })));
            view.rerender(<Page more={true} second={true} />);
            screen.getByText("Going too").focus();
            view.rerender(<Page more={false} second={true} />);
            await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("dialog", { name: "Search" })));
        });

        it("goes where the window says when it closes, and is left where something else has taken it", () => {
            const Page = ({ open }: { open: boolean }) => (
                <>
                    <button>Opener</button><button>Card</button><button>Elsewhere</button>
                    <ResponsiveModal isOpen={open} onClose={() => { }} returnFocusTo={() => screen.getByText("Card")}><p>Window</p></ResponsiveModal>
                </>
            );
            const view = render(<Page open={true} />);
            view.rerender(<Page open={false} />);
            expect(document.activeElement).toBe(screen.getByText("Card"));
            view.rerender(<Page open={true} />);
            screen.getByText("Elsewhere").focus();
            view.rerender(<Page open={false} />);
            expect(document.activeElement).toBe(screen.getByText("Elsewhere"));
        });
    });

    describe("header click handling with ToggleButtonGroup", () => {
        it("should allow ToggleButtonGroup onChange to fire in header", () => {
            const onChange = vi.fn();
            const onClose = vi.fn();

            render(
                <ResponsiveModal
                    isOpen={true}
                    onClose={onClose}
                    header={
                        <div>
                            <ToggleButtonGroup
                                options={[
                                    { id: "scryfall", label: "Scryfall" },
                                    { id: "mpc", label: "MPC" },
                                ]}
                                value="scryfall"
                                onChange={onChange}
                            />
                        </div>
                    }
                >
                    <div>Modal Content</div>
                </ResponsiveModal>
            );

            fireEvent.pointerUp(screen.getByText("MPC"));
            expect(onChange).toHaveBeenCalledWith("mpc");
            expect(onClose).not.toHaveBeenCalled();
        });

        it("should allow multiple ToggleButtonGroups in header", () => {
            const onFaceChange = vi.fn();
            const onViewChange = vi.fn();
            const onSourceChange = vi.fn();
            const onClose = vi.fn();

            render(
                <ResponsiveModal
                    isOpen={true}
                    onClose={onClose}
                    header={
                        <div>
                            <ToggleButtonGroup
                                options={[
                                    { id: "front", label: "Front" },
                                    { id: "back", label: "Back" },
                                ]}
                                value="front"
                                onChange={onFaceChange}
                            />
                            <ToggleButtonGroup
                                options={[
                                    { id: "artwork", label: "Artwork" },
                                    { id: "settings", label: "Settings" },
                                ]}
                                value="artwork"
                                onChange={onViewChange}
                            />
                            <ToggleButtonGroup
                                options={[
                                    { id: "scryfall", label: "Scryfall" },
                                    { id: "mpc", label: "MPC" },
                                ]}
                                value="scryfall"
                                onChange={onSourceChange}
                            />
                        </div>
                    }
                >
                    <div>Modal Content</div>
                </ResponsiveModal>
            );

            fireEvent.pointerUp(screen.getByText("Back"));
            expect(onFaceChange).toHaveBeenCalledWith("back");

            fireEvent.pointerUp(screen.getByText("Settings"));
            expect(onViewChange).toHaveBeenCalledWith("settings");

            fireEvent.pointerUp(screen.getByText("MPC"));
            expect(onSourceChange).toHaveBeenCalledWith("mpc");

            expect(onClose).not.toHaveBeenCalled();
        });

        it("should NOT close modal when clicking ToggleButtonGroup buttons", () => {
            const onChange = vi.fn();
            const onClose = vi.fn();

            render(
                <ResponsiveModal
                    isOpen={true}
                    onClose={onClose}
                    header={
                        <div>
                            <ToggleButtonGroup
                                options={[
                                    { id: "front", label: "Front" },
                                    { id: "back", label: "Back" },
                                ]}
                                value="front"
                                onChange={onChange}
                            />
                        </div>
                    }
                >
                    <div>Modal Content</div>
                </ResponsiveModal>
            );

            // Click all buttons using pointerUp (ToggleButtonGroup uses onPointerUp)
            fireEvent.pointerUp(screen.getByText("Front"));
            fireEvent.pointerUp(screen.getByText("Back"));
            fireEvent.pointerUp(screen.getByText("Front"));

            expect(onClose).not.toHaveBeenCalled();
            expect(onChange).toHaveBeenCalledTimes(3);
        });
    });

    describe("content click handling", () => {
        it("should allow button clicks in content area", () => {
            const onClick = vi.fn();
            const onClose = vi.fn();

            render(
                <ResponsiveModal isOpen={true} onClose={onClose}>
                    <button onClick={onClick}>Click Me</button>
                </ResponsiveModal>
            );

            fireEvent.click(screen.getByText("Click Me"));
            expect(onClick).toHaveBeenCalled();
            expect(onClose).not.toHaveBeenCalled();
        });
    });
});
