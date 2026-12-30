import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { useSettingsStore, cardSizeOf } from "@/store/settings";
import { useUndoRedoStore } from "@/store/undoRedo";
import { CardSizeControl, CUSTOM_SIZE_DELAY_MS } from "./CardSizeControl";
import { UndoRedoControls } from "@/components/PageView/UndoRedoControls";

vi.mock("./useOtherShapeCount", () => ({ useOtherShapeCount: () => 0 }));
vi.mock("@/components/TwoSided/panel/reveal", () => ({ revealSettingsSection: vi.fn() }));

const store = () => useSettingsStore.getState();
const menu = () => screen.getByLabelText("Card size") as HTMLSelectElement;
const field = (name: "Width" | "Height" | "Corner radius") => screen.getByLabelText(new RegExp(`^${name}`)) as HTMLInputElement;
const pause = () => act(() => { vi.advanceTimersByTime(CUSTOM_SIZE_DELAY_MS + 10); });
const type = (el: HTMLInputElement, value: string) => fireEvent.change(el, { target: { value } });
const history = () => useUndoRedoStore.getState().undoStack;
const undo = () => act(async () => { await useUndoRedoStore.getState().undo(); });
const redo = () => act(async () => { await useUndoRedoStore.getState().redo(); });
const STANDARD = { widthMm: 63, heightMm: 88, cornerRadiusMm: 2.5 };

/** Typing in one field of the custom size, with pauses, is one undo step: from the first value applied until the field is left. */
describe("CardSizeControl: one editing session, one undo step", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        store().resetSettings();
        useSettingsStore.setState({ activeTcg: "mtg", pageSizePreset: "Letter", pageWidth: 8.5, pageHeight: 11, pageSizeUnit: "in", bleedEdge: true, bleedEdgeWidth: 1, bleedEdgeUnit: "mm" });
        render(<CardSizeControl />);
        fireEvent.change(menu(), { target: { value: "custom" } });
        pause();
        useUndoRedoStore.getState().clearHistory();
    });

    afterEach(() => {
        act(() => { vi.runOnlyPendingTimers(); });
        vi.useRealTimers();
    });

    /** 1, 2, a pause (12 mm is applied), 0 */
    const typeHeight120 = () => {
        type(field("Height"), "1");
        type(field("Height"), "12");
        pause();
        expect(store().cardHeightMm).toBe(12);
        expect([store().columns, store().rows]).toEqual([3, 10]);
        type(field("Height"), "120");
    };

    it("typing 1, 2, pause, 0 and leaving the field: undo returns to the size before the first key, with the grid; redo to 120", async () => {
        typeHeight120();
        pause();
        pause();
        expect(store().cardHeightMm).toBe(120);
        // Still one session: nothing recorded yet
        expect(history()).toHaveLength(0);
        fireEvent.blur(field("Height"));
        expect(history()).toHaveLength(1);
        await undo();
        expect(cardSizeOf(store())).toEqual(STANDARD);
        expect([store().columns, store().rows]).toEqual([3, 3]);
        expect(field("Height").value).toBe("88");
        await redo();
        expect(cardSizeOf(store())).toEqual({ ...STANDARD, heightMm: 120 });
        expect([store().columns, store().rows]).toEqual([3, 2]);
        expect(history()).toHaveLength(1);
    });

    it("Enter ends the session the same way", async () => {
        typeHeight120();
        fireEvent.keyDown(field("Height"), { key: "Enter" });
        expect(store().cardHeightMm).toBe(120);
        expect(history()).toHaveLength(1);
        await undo();
        expect(cardSizeOf(store())).toEqual(STANDARD);
        // The next session is a step of its own
        type(field("Width"), "70");
        pause();
        type(field("Width"), "72");
        fireEvent.blur(field("Width"));
        expect(history()).toHaveLength(1);
        await undo();
        expect(cardSizeOf(store())).toEqual(STANDARD);
    });

    it("an undo asked for while the field still has the focus takes the whole session back", async () => {
        typeHeight120();
        pause();
        expect(store().cardHeightMm).toBe(120);
        await undo();
        expect(cardSizeOf(store())).toEqual(STANDARD);
        expect([store().columns, store().rows]).toEqual([3, 3]);
        await redo();
        expect(store().cardHeightMm).toBe(120);
    });
});

describe("CardSizeControl: unmount ends the session", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        store().resetSettings();
        useSettingsStore.setState({ activeTcg: "mtg", pageSizePreset: "Letter", pageWidth: 8.5, pageHeight: 11, pageSizeUnit: "in", bleedEdge: true, bleedEdgeWidth: 1, bleedEdgeUnit: "mm" });
    });
    afterEach(() => {
        act(() => { vi.runOnlyPendingTimers(); });
        vi.useRealTimers();
    });

    it("applies what was typed and records the session as one step", async () => {
        const view = render(<CardSizeControl />);
        fireEvent.change(menu(), { target: { value: "custom" } });
        pause();
        useUndoRedoStore.getState().clearHistory();
        type(field("Height"), "12");
        pause();
        type(field("Height"), "120");
        view.unmount();
        expect(store().cardHeightMm).toBe(120);
        expect(history()).toHaveLength(1);
        await act(async () => { await useUndoRedoStore.getState().undo(); });
        expect(cardSizeOf(store())).toEqual(STANDARD);
    });
});

describe("the page's Undo button while a size is being typed", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        store().resetSettings();
        useSettingsStore.setState({ activeTcg: "mtg", pageSizePreset: "Letter", pageWidth: 8.5, pageHeight: 11, pageSizeUnit: "in", bleedEdge: true, bleedEdgeWidth: 1, bleedEdgeUnit: "mm" });
    });
    afterEach(() => {
        act(() => { vi.runOnlyPendingTimers(); });
        vi.useRealTimers();
    });

    it("is enabled as soon as a typed value has been applied, the field still focused, and takes the session back", async () => {
        render(<><CardSizeControl /><UndoRedoControls /></>);
        fireEvent.change(menu(), { target: { value: "custom" } });
        pause();
        act(() => { useUndoRedoStore.getState().clearHistory(); });
        const button = screen.getByRole("button", { name: "Undo" }) as HTMLButtonElement;
        expect(button.disabled).toBe(true);
        type(field("Height"), "12");
        // Typed, not applied yet: nothing to undo
        expect(button.disabled).toBe(true);
        pause();
        expect(store().cardHeightMm).toBe(12);
        // Applied, the session still open (nothing in the history yet): there is something to undo
        expect(history()).toHaveLength(0);
        expect(button.disabled).toBe(false);
        type(field("Height"), "120");
        pause();
        await act(async () => { fireEvent.click(button); await Promise.resolve(); });
        await act(async () => { await Promise.resolve(); });
        expect(cardSizeOf(store())).toEqual(STANDARD);
        expect([store().columns, store().rows]).toEqual([3, 3]);
        expect(button.disabled).toBe(true);
    });
});
