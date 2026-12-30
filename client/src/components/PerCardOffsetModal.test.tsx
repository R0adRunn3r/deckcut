import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { PerCardOffsetModal } from "./PerCardOffsetModal";
import { useSettingsStore } from "@/store/settings";
import { downloadCuttingTemplatePDF } from "@/helpers/exportCuttingTemplate";

vi.mock("@/helpers/exportCuttingTemplate", () => ({
    settingsToCuttingTemplate: vi.fn(() => ({})),
    downloadCuttingTemplatePDF: vi.fn(() => Promise.resolve()),
    generateCuttingTemplatePDFBlob: vi.fn(() => Promise.resolve(new Blob())),
}));

describe("PerCardOffsetModal (Adjust single positions)", () => {
    const onClose = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
        useSettingsStore.setState({ columns: 3, rows: 3, perCardBackOffsets: {}, pageWidth: 210, pageHeight: 297 });
    });

    const open = () => render(<PerCardOffsetModal isOpen onClose={onClose} />);
    const position = (n: number) => screen.getByRole("button", { name: new RegExp(`^Position ${n},`) });

    it("is a dialog named as the panel button that opens it", () => {
        open();
        expect(screen.getByRole("dialog", { name: "Adjust single positions" })).toBeInTheDocument();
    });

    it("shows every position of the sheet as a button, none chosen at first", () => {
        open();
        const group = screen.getByRole("region", { name: "Positions on the sheet" });
        const buttons = within(group).getAllByRole("button");
        expect(buttons).toHaveLength(9);
        expect(buttons[4]).toHaveAccessibleName("Position 5, row 2, column 2");
        expect(buttons.every((b) => b.getAttribute("aria-pressed") === "false")).toBe(true);
        expect(screen.getAllByText("Choose a position to move its back.").length).toBeGreaterThan(0);
    });

    it("a chosen position shows its three values, in the panel's words", () => {
        open();
        fireEvent.click(position(2));
        expect(position(2)).toHaveAttribute("aria-pressed", "true");
        expect(screen.getByRole("heading", { name: "Position 2" })).toBeInTheDocument();
        expect(screen.getByText("Row 1, column 2")).toBeInTheDocument();
        for (const label of ["Across (mm)", "Down (mm)", "Turn (degrees)"]) {
            expect(screen.getByRole("spinbutton", { name: label })).toBeInTheDocument();
            expect(screen.getByRole("slider", { name: label })).toBeInTheDocument();
        }
        const sliders = screen.getAllByRole("slider");
        expect(sliders[0]).toHaveAttribute("min", "-10");
        expect(sliders[0]).toHaveAttribute("max", "10");
        expect(sliders[2]).toHaveAttribute("min", "-360");
        expect(sliders[2]).toHaveAttribute("max", "360");
    });

    it("changing a value moves every chosen position; Ctrl+click chooses more than one", () => {
        open();
        fireEvent.click(position(1));
        fireEvent.click(position(3), { ctrlKey: true });
        expect(screen.getByRole("heading", { name: "2 positions" })).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Increase Across (mm)" }));
        const offsets = useSettingsStore.getState().perCardBackOffsets;
        expect(offsets[0]).toEqual({ x: 0.1, y: 0, rotation: 0 });
        expect(offsets[2]).toEqual({ x: 0.1, y: 0, rotation: 0 });
        expect(position(1)).toHaveAccessibleName("Position 1, row 1, column 1, moved");
    });

    it("puts the chosen ones back, or all of them, with quiet buttons", () => {
        useSettingsStore.setState({ perCardBackOffsets: { 0: { x: 1, y: 2, rotation: 0.5 }, 4: { x: -1, y: 0, rotation: 0 } } });
        open();
        fireEvent.click(position(1));
        fireEvent.click(screen.getByRole("button", { name: "Put back in place" }));
        expect(useSettingsStore.getState().perCardBackOffsets[0]).toEqual({ x: 0, y: 0, rotation: 0 });
        fireEvent.click(screen.getByRole("button", { name: "Reset all positions" }));
        expect(useSettingsStore.getState().perCardBackOffsets).toEqual({});
        expect(screen.getByRole("button", { name: "Reset all positions" })).toBeDisabled();
    });

    it("the actions: test PDF secondary, Done the one primary action that closes", () => {
        open();
        fireEvent.click(screen.getByRole("button", { name: "Download test PDF" }));
        expect(downloadCuttingTemplatePDF).toHaveBeenCalledTimes(1);
        expect(screen.getByRole("checkbox", { name: "Cut guides in the test PDF" })).toBeChecked();
        fireEvent.click(screen.getByRole("button", { name: "Done" }));
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("closes with its X too", () => {
        open();
        fireEvent.click(screen.getByRole("button", { name: "Close" }));
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});
