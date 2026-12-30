import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { games } from "@/games/registry";
import { render, screen, fireEvent, act, within, cleanup } from "@testing-library/react";
import { useSettingsStore, cardSizeOf } from "@/store/settings";
import { useUndoRedoStore } from "@/store/undoRedo";
import { CardSizeControl, CUSTOM_SIZE_DELAY_MS } from "./CardSizeControl";
import { PICTURE_FIT_FOCUS_SELECTOR } from "./PictureFitChoice";
import { useGameChangeNoticeStore } from "@/store/gameChangeNotice";

const otherShape = vi.hoisted(() => ({ count: 0 }));
vi.mock("./useOtherShapeCount", () => ({ useOtherShapeCount: () => otherShape.count }));

// A game whose usual size is another one: no game of this version has one
const usual = vi.hoisted(() => ({ override: null as string | null }));
vi.mock("@/helpers/cardSize", async (importOriginal) => {
    const original = await importOriginal<typeof import("@/helpers/cardSize")>();
    return { ...original, usualCardSize: (id: string | undefined) => (usual.override as ReturnType<typeof original.usualCardSize> | null) ?? original.usualCardSize(id) };
});

const reveal = vi.hoisted(() => ({ revealSettingsSection: vi.fn() }));
vi.mock("@/components/TwoSided/panel/reveal", () => reveal);

const store = () => useSettingsStore.getState();
const menu = () => screen.getByLabelText("Card size") as HTMLSelectElement;
const field = (name: "Width" | "Height" | "Corner radius") => screen.getByLabelText(new RegExp(`^${name}`)) as HTMLInputElement;
const unitMenu = () => screen.getByLabelText("Unit") as HTMLSelectElement;
const pause = () => act(() => { vi.advanceTimersByTime(CUSTOM_SIZE_DELAY_MS + 10); });
const type = (el: HTMLInputElement, value: string) => fireEvent.change(el, { target: { value } });
const describedText = (el: HTMLElement) =>
    (el.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean).map((id) => document.getElementById(id)?.textContent).join(" | ");

describe("CardSizeControl", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        store().resetSettings();
        // Letter, 1 mm bleed: at most 213.9 × 277.4 mm
        useSettingsStore.setState({ activeTcg: "mtg", pageSizePreset: "Letter", pageWidth: 8.5, pageHeight: 11, pageSizeUnit: "in", bleedEdge: true, bleedEdgeWidth: 1, bleedEdgeUnit: "mm" });
        useUndoRedoStore.getState().clearHistory();
        otherShape.count = 0;
        reveal.revealSettingsSection.mockClear();
    });

    afterEach(() => {
        act(() => { vi.runOnlyPendingTimers(); });
        vi.useRealTimers();
    });

    describe("the menu", () => {
        it("lists the presets in their units, then Custom, on the project's size", () => {
            render(<CardSizeControl />);
            expect(menu().tagName).toBe("SELECT");
            const labels = Array.from(menu().options).map((o) => o.textContent);
            expect(labels[0]).toBe("Standard (63 × 88 mm)");
            expect(labels[1]).toBe("Poker (2.5 × 3.5 in)");
            expect(labels.at(-1)).toBe("Custom");
            expect(labels).toHaveLength(13);
            expect(menu().value).toBe("standard");
            expect(screen.queryByLabelText(/^Width/)).toBeNull();
        });

        it("says the size is the game's usual one, beside the label and to the menu", () => {
            render(<CardSizeControl />);
            expect(screen.getByText("Usual for this game")).toBeDefined();
            expect(describedText(menu())).toBe("Usual for this game");
            expect(screen.queryByText(/This game's cards are usually/)).toBeNull();
        });

        it("takes a preset, and offers the game's usual size back", () => {
            render(<CardSizeControl />);
            fireEvent.change(menu(), { target: { value: "poker" } });
            expect(store().cardSizePreset).toBe("poker");
            expect(cardSizeOf(store())).toEqual({ widthMm: 63.5, heightMm: 88.9, cornerRadiusMm: 3.175 });
            expect(screen.queryByText("Usual for this game")).toBeNull();
            const note = screen.getByText(/This game's cards are usually 63 × 88 mm\./);
            expect(note.textContent).toBe("This game's cards are usually 63 × 88 mm. Use 63 × 88 mm");
            // Notes are read out politely when they appear
            expect(note.closest("[aria-live]")?.getAttribute("aria-live")).toBe("polite");

            fireEvent.click(screen.getByRole("button", { name: "Use 63 × 88 mm" }));
            expect(store().cardSizePreset).toBe("standard");
            expect(screen.queryByText(/This game's cards are usually/)).toBeNull();
            expect(screen.getByText("Usual for this game")).toBeDefined();
            // The link went with its note: the focus is on the menu, not lost
            expect(document.activeElement).toBe(menu());
        });

        it("says nothing of a usual size for a game that has none, the own game", () => {
            const own = games().find((game) => game.usualCardSize === null)!;
            useSettingsStore.setState({ activeTcg: own.id });
            render(<CardSizeControl />);
            expect(screen.queryByText("Usual for this game")).toBeNull();
            expect(describedText(menu())).toBe("");
            fireEvent.change(menu(), { target: { value: "tarot" } });
            expect(store().cardSizePreset).toBe("tarot");
            expect(screen.queryByText(/This game's cards are usually/)).toBeNull();
            expect(screen.queryByRole("button", { name: /^Use / })).toBeNull();
        });

        it("offers no way back to a usual size the page cannot take, and leaves the words to the notice after a change of game", () => {
            // Letter with 75 mm of bleed takes a standard card, not a tarot one
            useSettingsStore.setState({ bleedEdgeWidth: 75 });
            const tarotGame = { notice: { kind: "does-not-fit" as const, game: "mtg", size: { widthMm: 63, heightMm: 88, cornerRadiusMm: 2.5 }, wanted: "tarot" as const, problem: { reason: "too-wide" as const, maxMm: 65.9 } } };
            usual.override = "tarot";
            const { unmount } = render(<CardSizeControl />);
            expect(screen.getByText(/This game's cards are usually 70 × 120 mm\./)).toBeDefined();
            expect(screen.queryByRole("button", { name: /^Use / })).toBeNull();
            unmount();
            act(() => useGameChangeNoticeStore.getState().show(tarotGame.notice));
            render(<CardSizeControl />);
            expect(screen.queryByText(/This game's cards are usually/)).toBeNull();
            act(() => useGameChangeNoticeStore.getState().dismiss());
            expect(screen.getByText(/This game's cards are usually 70 × 120 mm\./)).toBeDefined();
            usual.override = null;
        });

        it("takes the id it is given for its menu, for a label or a focus from outside", () => {
            render(<CardSizeControl presetId="card-size-menu" />);
            expect(document.getElementById("card-size-menu")).toBe(menu());
        });

        it("says why a preset does not fit the page, and keeps the size", () => {
            useSettingsStore.setState({ pageSizePreset: "Custom", pageWidth: 100, pageHeight: 100, pageSizeUnit: "mm" });
            render(<CardSizeControl />);
            fireEvent.change(menu(), { target: { value: "tarot" } });
            expect(store().cardSizePreset).toBe("standard");
            expect(menu().value).toBe("standard");
            expect(screen.getByText("Too tall for this page: at most 98 mm with this bleed. The cards keep their last size until this is fixed.")).toBeDefined();
            expect(describedText(menu())).toContain("Too tall for this page");
            fireEvent.change(menu(), { target: { value: "mini" } });
            expect(store().cardSizePreset).toBe("mini");
            expect(screen.queryByText(/Too tall/)).toBeNull();
        });
    });

    describe("Custom", () => {
        it("starts from the current size, in millimetres for a size defined in millimetres", () => {
            render(<CardSizeControl />);
            fireEvent.change(menu(), { target: { value: "custom" } });
            expect(field("Width").value).toBe("63");
            expect(field("Height").value).toBe("88");
            expect(field("Corner radius").value).toBe("2.5");
            expect(unitMenu().value).toBe("mm");
            expect(store().cardSizePreset).toBe("custom");
            expect(cardSizeOf(store())).toEqual({ widthMm: 63, heightMm: 88, cornerRadiusMm: 2.5 });
        });

        it("starts from the current size, in inches for a size defined in inches", () => {
            store().setCardSizePreset("poker");
            render(<CardSizeControl />);
            fireEvent.change(menu(), { target: { value: "custom" } });
            expect(unitMenu().value).toBe("in");
            expect([field("Width").value, field("Height").value, field("Corner radius").value]).toEqual(["2.5", "3.5", "0.125"]);
            expect(cardSizeOf(store())).toEqual({ widthMm: 63.5, heightMm: 88.9, cornerRadiusMm: 3.175 });
        });

        it("labels every field with its unit for screen readers, and ties the limits to width and height", () => {
            render(<CardSizeControl />);
            fireEvent.change(menu(), { target: { value: "custom" } });
            expect(screen.getByLabelText("Width (mm)")).toBe(field("Width"));
            expect(screen.getByLabelText("Corner radius (mm)")).toBe(field("Corner radius"));
            const limits = "From 10 mm up to 213.9 × 277.4 mm on Letter with this bleed.";
            expect(screen.getByText(limits)).toBeDefined();
            expect(describedText(field("Width"))).toBe(limits);
            expect(describedText(field("Height"))).toBe(limits);
            expect(field("Corner radius").getAttribute("aria-describedby")).toBeNull();
        });

        it("applies what is typed when typing pauses, not at every key", () => {
            render(<CardSizeControl />);
            fireEvent.change(menu(), { target: { value: "custom" } });
            type(field("Width"), "7");
            type(field("Width"), "70");
            expect(store().cardWidthMm).toBe(63);
            expect(screen.queryByText(/At least/)).toBeNull();
            pause();
            expect(store().cardWidthMm).toBe(70);
            expect(field("Width").value).toBe("70");
        });

        it("applies at once on Enter and when the field is left", () => {
            render(<CardSizeControl />);
            fireEvent.change(menu(), { target: { value: "custom" } });
            type(field("Width"), "70");
            fireEvent.keyDown(field("Width"), { key: "Enter" });
            expect(store().cardWidthMm).toBe(70);
            type(field("Height"), "120");
            fireEvent.blur(field("Height"));
            expect(cardSizeOf(store())).toEqual({ widthMm: 70, heightMm: 120, cornerRadiusMm: 2.5 });
        });

        it("records a typed size and the grid it moved as one undo step", async () => {
            render(<CardSizeControl />);
            fireEvent.change(menu(), { target: { value: "custom" } });
            pause();
            useUndoRedoStore.getState().clearHistory();
            type(field("Width"), "150");
            pause();
            expect([store().columns, store().rows]).toEqual([1, 3]);
            pause();
            await act(async () => { await useUndoRedoStore.getState().undo(); });
            expect(cardSizeOf(store())).toEqual({ widthMm: 63, heightMm: 88, cornerRadiusMm: 2.5 });
            expect([store().columns, store().rows]).toEqual([3, 3]);
            expect(field("Width").value).toBe("63");
        });

        it("puts the stored size back on Escape", () => {
            render(<CardSizeControl />);
            fireEvent.change(menu(), { target: { value: "custom" } });
            type(field("Height"), "300");
            fireEvent.keyDown(field("Height"), { key: "Escape" });
            expect(field("Height").value).toBe("88");
            pause();
            expect(store().cardHeightMm).toBe(88);
            expect(screen.queryByText(/Too tall/)).toBeNull();
        });

        it("names the preset a typed size matches, and stays open", () => {
            render(<CardSizeControl />);
            fireEvent.change(menu(), { target: { value: "custom" } });
            type(field("Width"), "63.5");
            type(field("Height"), "88.9");
            type(field("Corner radius"), "3.175");
            pause();
            expect(store().cardSizePreset).toBe("poker");
            expect(menu().value).toBe("poker");
            expect(field("Width").value).toBe("63.5");
            expect(field("Corner radius").value).toBe("3.175");
        });

        it("names the preset a size typed in inches matches, to the exact millimetre", () => {
            render(<CardSizeControl />);
            fireEvent.change(menu(), { target: { value: "custom" } });
            fireEvent.change(unitMenu(), { target: { value: "in" } });
            type(field("Width"), "2.25");
            type(field("Height"), "3.5");
            type(field("Corner radius"), "0.125");
            pause();
            expect(store().cardSizePreset).toBe("bridge");
            expect(cardSizeOf(store())).toEqual({ widthMm: 57.15, heightMm: 88.9, cornerRadiusMm: 3.175 });
        });

        it("goes back to a plain menu when a preset is chosen", () => {
            render(<CardSizeControl />);
            fireEvent.change(menu(), { target: { value: "custom" } });
            fireEvent.change(menu(), { target: { value: "tarot" } });
            expect(screen.queryByLabelText(/^Width/)).toBeNull();
            expect(store().cardSizePreset).toBe("tarot");
        });

        it("closes when an undo takes the project back to a preset", async () => {
            render(<CardSizeControl />);
            fireEvent.change(menu(), { target: { value: "custom" } });
            pause();
            await act(async () => { await useUndoRedoStore.getState().undo(); });
            expect(store().cardSizePreset).toBe("standard");
            expect(screen.queryByLabelText(/^Width/)).toBeNull();
        });
    });

    describe("problems", () => {
        const problem = (fieldName: "Width" | "Height" | "Corner radius", value: string) => {
            render(<CardSizeControl />);
            fireEvent.change(menu(), { target: { value: "custom" } });
            type(field(fieldName), value);
            pause();
        };
        const expectProblem = (fieldName: "Width" | "Height" | "Corner radius", value: string, words: string) => {
            const el = field(fieldName);
            expect(el.value).toBe(value);
            expect(el.getAttribute("aria-invalid")).toBe("true");
            expect(describedText(el).split(" | ")[0]).toBe(words);
            expect(screen.getByText(words).closest("[aria-live]")?.getAttribute("aria-live")).toBe("polite");
            for (const other of (["Width", "Height", "Corner radius"] as const).filter((n) => n !== fieldName)) {
                expect(field(other).getAttribute("aria-invalid")).toBeNull();
            }
            // The cards keep their last good size
            expect(cardSizeOf(store())).toEqual({ widthMm: 63, heightMm: 88, cornerRadiusMm: 2.5 });
        };

        it("an empty field or not a number", () => {
            problem("Width", "");
            expectProblem("Width", "", "Enter a number, like 63 or 63.5.");
        });

        it("too small", () => {
            problem("Height", "5");
            expectProblem("Height", "5", "At least 10 mm.");
        });

        it("too wide for the page", () => {
            problem("Width", "300");
            expectProblem("Width", "300", "Too wide for Letter: at most 213.9 mm with this bleed. The cards keep their last size until this is fixed.");
        });

        it("too tall for the page", () => {
            problem("Height", "300");
            expectProblem("Height", "300", "Too tall for Letter: at most 277.4 mm with this bleed. The cards keep their last size until this is fixed.");
            // The error takes the limits' place
            expect(screen.getByText(/^From 10 mm/).className).toContain("invisible");
        });

        it("corners over half the shorter side", () => {
            problem("Corner radius", "40");
            expectProblem("Corner radius", "40", "Corners can be at most 31.5 mm, half the shorter side.");
        });

        it("in the unit of the fields", () => {
            store().setCardSizePreset("poker");
            problem("Height", "12");
            expectProblem2("Height", "12", "Too tall for Letter: at most 10.92 in with this bleed. The cards keep their last size until this is fixed.");
        });

        // Poker starts in inches: its own good size
        function expectProblem2(fieldName: "Height", value: string, words: string) {
            expect(field(fieldName).value).toBe(value);
            expect(screen.getByText(words)).toBeDefined();
            expect(cardSizeOf(store())).toEqual({ widthMm: 63.5, heightMm: 88.9, cornerRadiusMm: 3.175 });
        }

        it("goes once what is typed can be used, and the size is applied", () => {
            problem("Height", "300");
            type(field("Height"), "120");
            pause();
            expect(screen.queryByText(/Too tall/)).toBeNull();
            expect(field("Height").getAttribute("aria-invalid")).toBeNull();
            expect(store().cardHeightMm).toBe(120);
        });

        it("is checked again on another page: a size that now fits is applied", () => {
            problem("Height", "300");
            act(() => { useSettingsStore.setState({ pageSizePreset: "A3", pageWidth: 297, pageHeight: 420, pageSizeUnit: "mm" }); });
            expect(screen.queryByText(/Too tall/)).toBeNull();
            expect(store().cardHeightMm).toBe(300);
        });
    });

    describe("the unit", () => {
        it("shows the same size in the other unit, without moving it", () => {
            render(<CardSizeControl />);
            fireEvent.change(menu(), { target: { value: "custom" } });
            fireEvent.change(unitMenu(), { target: { value: "in" } });
            expect(store().cardSizeUnit).toBe("in");
            expect([field("Width").value, field("Height").value, field("Corner radius").value]).toEqual(["2.48", "3.465", "0.098"]);
            expect(screen.getByText("From 0.4 in up to 8.42 × 10.92 in on Letter with this bleed.")).toBeDefined();
            fireEvent.change(unitMenu(), { target: { value: "mm" } });
            expect([field("Width").value, field("Height").value, field("Corner radius").value]).toEqual(["63", "88", "2.5"]);
            pause();
            expect(cardSizeOf(store())).toEqual({ widthMm: 63, heightMm: 88, cornerRadiusMm: 2.5 });
        });

        it("changing only one field in inches keeps the others exact", () => {
            render(<CardSizeControl />);
            fireEvent.change(menu(), { target: { value: "custom" } });
            fireEvent.change(unitMenu(), { target: { value: "in" } });
            type(field("Height"), "3.5");
            pause();
            expect(cardSizeOf(store())).toEqual({ widthMm: 63, heightMm: 88.9, cornerRadiusMm: 2.5 });
        });

        it("converts what is being typed, and applies it first in the unit it was typed in", () => {
            render(<CardSizeControl />);
            fireEvent.change(menu(), { target: { value: "custom" } });
            type(field("Width"), "70");
            fireEvent.change(unitMenu(), { target: { value: "in" } });
            expect(store().cardWidthMm).toBe(70);
            expect(field("Width").value).toBe("2.756");
        });
    });

    describe("pictures of another shape", () => {
        it("says nothing while every picture is the card's shape", () => {
            render(<CardSizeControl />);
            expect(screen.queryByText(/not this shape/)).toBeNull();
        });

        it("counts them and links to the choice in the Card section", () => {
            otherShape.count = 3;
            render(<CardSizeControl />);
            const line = screen.getByText(/pictures are not this shape/);
            expect(line.textContent).toBe("3 pictures are not this shape. Choose how they fit");
            fireEvent.click(within(line).getByRole("button", { name: "Choose how they fit" }));
            expect(reveal.revealSettingsSection).toHaveBeenCalledWith("card", PICTURE_FIT_FOCUS_SELECTOR);
        });

        it("speaks of one picture", () => {
            otherShape.count = 1;
            render(<CardSizeControl />);
            expect(screen.getByText(/not this shape/).textContent).toBe("1 picture is not this shape. Choose how it fits");
        });
    });

    describe("a size in use that the page no longer takes", () => {
        it("is said under the menu when a preset is chosen, and marks the menu", () => {
            store().setCardSizePreset("tarot");
            render(<CardSizeControl />);
            expect(screen.queryByText(/do not fit/)).toBeNull();
            act(() => { useSettingsStore.setState({ pageSizePreset: "Custom", pageWidth: 100, pageHeight: 100, pageSizeUnit: "mm" }); });
            const words = "Too tall for this page: at most 98 mm with this bleed. These cards do not fit on the page: choose a smaller size or a larger page.";
            const line = screen.getByText(words);
            expect(line.closest("[aria-live]")?.getAttribute("aria-live")).toBe("polite");
            expect(menu().getAttribute("aria-invalid")).toBe("true");
            expect(describedText(menu())).toContain(words);
            // A page that takes it again: gone
            act(() => { useSettingsStore.setState({ pageSizePreset: "A4", pageWidth: 210, pageHeight: 297 }); });
            expect(screen.queryByText(/do not fit/)).toBeNull();
            expect(menu().getAttribute("aria-invalid")).toBeNull();
        });

        it("is said under the fields with Custom, on the field it is about, after the orientation is swapped", () => {
            useSettingsStore.setState({ pageSizePreset: "A4", pageWidth: 210, pageHeight: 297, pageSizeUnit: "mm" });
            store().setCardSize({ widthMm: 150, heightMm: 250, cornerRadiusMm: 2.5 });
            render(<CardSizeControl />);
            expect(field("Height").getAttribute("aria-invalid")).toBeNull();
            act(() => { store().swapPageOrientation(); });
            const words = "Too tall for A4: at most 208 mm with this bleed. These cards do not fit on the page: choose a smaller size or a larger page.";
            expect(screen.getByText(words)).toBeDefined();
            expect(field("Height").getAttribute("aria-invalid")).toBe("true");
            expect(describedText(field("Height")).split(" | ")[0]).toBe(words);
            // Typing a size that fits applies it, and the message goes
            type(field("Height"), "200");
            pause();
            expect(store().cardHeightMm).toBe(200);
            expect(screen.queryByText(/do not fit/)).toBeNull();
        });

        it("leaves out the bleed when bleed is off", () => {
            store().setCardSizePreset("tarot");
            render(<CardSizeControl />);
            act(() => { useSettingsStore.setState({ bleedEdge: false, pageSizePreset: "Custom", pageWidth: 100, pageHeight: 100, pageSizeUnit: "mm" }); });
            expect(screen.getByText("Too tall for this page: at most 100 mm. These cards do not fit on the page: choose a smaller size or a larger page.")).toBeDefined();
        });
    });

    describe("what was typed and not applied yet", () => {
        const typeWidth70 = () => {
            render(<CardSizeControl />);
            fireEvent.change(menu(), { target: { value: "custom" } });
            pause();
            type(field("Width"), "70");
        };

        it("waits 0.8 s of pause before it is applied", () => {
            typeWidth70();
            expect(CUSTOM_SIZE_DELAY_MS).toBe(800);
            act(() => { vi.advanceTimersByTime(600); });
            expect(store().cardWidthMm).toBe(63);
            act(() => { vi.advanceTimersByTime(250); });
            expect(store().cardWidthMm).toBe(70);
        });

        it("is dropped when another project's settings come in, not written into them", () => {
            typeWidth70();
            act(() => { store().setAllSettings({ cardSizePreset: "tarot", cardWidthMm: 70, cardHeightMm: 120, cardCornerRadiusMm: 3, columns: 2, rows: 2 } as never); });
            pause();
            expect(cardSizeOf(store())).toEqual({ widthMm: 70, heightMm: 120, cornerRadiusMm: 3 });
            expect(store().cardSizePreset).toBe("tarot");
            expect([store().columns, store().rows]).toEqual([2, 2]);
            expect(screen.queryByLabelText(/^Width/)).toBeNull();
        });

        it("is dropped by a reset, and by an undo", async () => {
            typeWidth70();
            act(() => { store().resetSettings(); });
            pause();
            expect(cardSizeOf(store())).toEqual({ widthMm: 63, heightMm: 88, cornerRadiusMm: 2.5 });
            expect(store().cardSizePreset).toBe("standard");

            fireEvent.change(menu(), { target: { value: "custom" } });
            pause();
            type(field("Height"), "120");
            await act(async () => { await useUndoRedoStore.getState().undo(); });
            pause();
            expect(store().cardHeightMm).toBe(88);
        });

        it("is applied when the control goes away, when it can be used", () => {
            render(<CardSizeControl />);
            fireEvent.change(menu(), { target: { value: "custom" } });
            pause();
            cleanupAfter(() => type(field("Width"), "70"));
            expect(store().cardWidthMm).toBe(70);
        });

        it("is left alone when the control goes away with a size that cannot be used", () => {
            render(<CardSizeControl />);
            fireEvent.change(menu(), { target: { value: "custom" } });
            pause();
            cleanupAfter(() => type(field("Height"), "300"));
            expect(store().cardHeightMm).toBe(88);
        });
    });

    describe("the fields' arrows", () => {
        const custom = () => {
            render(<CardSizeControl />);
            fireEvent.change(menu(), { target: { value: "custom" } });
            pause();
        };

        it("take a value beyond a limit to that limit", () => {
            custom();
            type(field("Height"), "300");
            fireEvent.keyDown(field("Height"), { key: "ArrowDown" });
            expect(field("Height").value).toBe("277.4");
            type(field("Corner radius"), "80");
            fireEvent.keyDown(field("Corner radius"), { key: "ArrowDown" });
            expect(field("Corner radius").value).toBe("31.5");
            type(field("Width"), "4");
            fireEvent.keyDown(field("Width"), { key: "ArrowUp" });
            expect(field("Width").value).toBe("10");
        });

        it("put the size in use in an empty field", () => {
            custom();
            type(field("Height"), "");
            fireEvent.keyDown(field("Height"), { key: "ArrowUp" });
            expect(field("Height").value).toBe("88");
            // The minus button too: from an empty field it gives the size in use
            type(field("Height"), "");
            const minus = within(field("Height").closest(".group") as HTMLElement).getByRole("button", { name: "Decrease" });
            fireEvent.mouseDown(minus);
            fireEvent.mouseUp(minus);
            expect(field("Height").value).toBe("88");
            fireEvent.mouseDown(minus);
            fireEvent.mouseUp(minus);
            expect(field("Height").value).toBe("87");
        });

        it("keep the decimals typed", () => {
            custom();
            type(field("Height"), "88.9");
            fireEvent.keyDown(field("Height"), { key: "ArrowUp" });
            expect(field("Height").value).toBe("89.9");
        });
    });

    it("leaves the bleed out of the limits when bleed is off", () => {
        useSettingsStore.setState({ bleedEdge: false });
        render(<CardSizeControl />);
        fireEvent.change(menu(), { target: { value: "custom" } });
        expect(screen.getByText("From 10 mm up to 215.9 × 279.4 mm on Letter.")).toBeDefined();
    });
});

/** Run `step`, then take the control away before the pause ends. */
function cleanupAfter(step: () => void) {
    step();
    act(() => { cleanup(); });
}
