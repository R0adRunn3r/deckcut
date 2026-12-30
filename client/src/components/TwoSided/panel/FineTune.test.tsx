import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";

vi.mock("@/components/PerCardOffsetModal", () => ({
    PerCardOffsetModal: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <div role="dialog" aria-label="Adjust single positions" /> : null),
}));

import { db } from "@/db";
import { useSettingsStore } from "@/store/settings";
import { usePrinterProfilesStore } from "@/store/printerProfiles";
import { createDraftProfile, finishSetup, withReadings } from "@/helpers/duplex/profile";
import type { PrinterProfile, SiteReadings } from "@/helpers/duplex/types";
import { FineTune } from "./FineTune";

const READ: SiteReadings = { A: [1.5, -1.0], B: [2.0, -0.5], C: [1.0, -1.5] };
const A4 = { widthMm: 210, heightMm: 297 };
const LETTER = { widthMm: 215.9, heightMm: 279.4 };

let profile: PrinterProfile;

/** Renders with the live profile, as the panel does. */
function Live({ page = A4 }: { page?: typeof A4 }) {
    const p = usePrinterProfilesStore((s) => s.profiles.find((x) => x.id === profile.id) ?? null);
    return <FineTune profile={p} page={page} />;
}

async function open(page = A4) {
    render(<Live page={page} />);
    fireEvent.click(screen.getByRole("button", { name: "Fine-tune by hand" }));
    // The opened part loads on first use
    await screen.findByText("This project only");
}

describe("Fine-tune by hand", () => {
    beforeEach(async () => {
        await db.printerProfiles.clear();
        profile = { ...finishSetup(withReadings(createDraftProfile({ ...A4 }), READ), "Office"), status: "checked", checkedAt: "2026-12-03T21:31:00Z" };
        await db.printerProfiles.put(profile);
        await act(async () => { await usePrinterProfilesStore.getState().load(); });
        useSettingsStore.setState({ useCustomBackOffset: false, cardBackPositionX: 0, cardBackPositionY: 0, perCardBackOffsets: {} });
    });

    it("is closed until asked, and says how the values work", async () => {
        render(<Live />);
        const toggle = screen.getByRole("button", { name: "Fine-tune by hand" });
        expect(toggle).toHaveAttribute("aria-expanded", "false");
        expect(screen.queryByText("Shift across (mm)")).toBeNull();
        fireEvent.click(toggle);
        expect(toggle).toHaveAttribute("aria-expanded", "true");
        expect(await screen.findByText(/Positive values move the back right and down, and turn it clockwise\./)).toBeInTheDocument();
        for (const name of ["Shift across (mm)", "Shift down (mm)", "Turn (degrees)", "Size across (%)", "Size down (%)"]) {
            expect(screen.getByRole("spinbutton", { name })).toBeInTheDocument();
        }
        expect(screen.getByRole("spinbutton", { name: "Shift across (mm)" })).toHaveValue("-1.52");
    });

    it("a typed value marks the profile changed by hand and invites a check sheet", async () => {
        await open();
        const field = screen.getByRole("spinbutton", { name: "Shift across (mm)" });
        fireEvent.change(field, { target: { value: "0.5" } });
        fireEvent.keyDown(field, { key: "Enter" });
        await waitFor(() => expect(usePrinterProfilesStore.getState().get(profile.id)?.editedByHand).toBe(true));
        const p = usePrinterProfilesStore.getState().get(profile.id)!;
        expect(p.correction.shiftXmm).toBe(0.5);
        expect(p.measuredCorrection).toEqual(profile.correction);
        expect(await screen.findByText("Changed by hand, not checked")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Download check sheet" })).toBeInTheDocument();
    });

    it("leaving a field as shown changes nothing; limits and steps hold", async () => {
        await open();
        const field = screen.getByRole("spinbutton", { name: "Turn (degrees)" });
        fireEvent.blur(field, { target: { value: (field as HTMLInputElement).value } });
        expect(usePrinterProfilesStore.getState().get(profile.id)?.editedByHand).toBe(false);
        fireEvent.change(field, { target: { value: "45" } });
        fireEvent.blur(field);
        await waitFor(() => expect(usePrinterProfilesStore.getState().get(profile.id)?.correction.turnDeg).toBe(2));
        fireEvent.keyDown(field, { key: "ArrowDown" });
        await waitFor(() => expect(usePrinterProfilesStore.getState().get(profile.id)?.correction.turnDeg).toBe(1.95));
    });

    it("goes back to the measured values, or is marked checked from the check sheet", async () => {
        await open();
        const field = screen.getByRole("spinbutton", { name: "Shift down (mm)" });
        fireEvent.change(field, { target: { value: "2" } });
        fireEvent.blur(field);
        fireEvent.click(await screen.findByRole("button", { name: "Back to the measured values" }));
        await waitFor(() => expect(usePrinterProfilesStore.getState().get(profile.id)?.editedByHand).toBe(false));
        expect(usePrinterProfilesStore.getState().get(profile.id)?.correction).toEqual(profile.correction);
        expect(screen.queryByText("Changed by hand, not checked")).toBeNull();

        fireEvent.change(field, { target: { value: "2" } });
        fireEvent.blur(field);
        fireEvent.click(await screen.findByRole("button", { name: "Mark as checked" }));
        await waitFor(() => expect(usePrinterProfilesStore.getState().get(profile.id)?.editedByHand).toBe(false));
        const p = usePrinterProfilesStore.getState().get(profile.id)!;
        expect(p.correction.shiftYmm).toBe(2);
        expect(p.status).toBe("checked");
        expect(p.checkedAt).not.toBe(profile.checkedAt);
    });

    it("every field shows two decimals, whole numbers too, and leaving one untouched changes nothing", async () => {
        await act(async () => { await usePrinterProfilesStore.getState().update(profile.id, (p) => ({ ...p, correction: { ...p.correction, shiftYmm: 1, sizeXpct: 0 } })); });
        await open();
        const down = screen.getByRole("spinbutton", { name: "Shift down (mm)" });
        expect(down).toHaveValue("1.00");
        expect(screen.getByRole("spinbutton", { name: "Size across (%)" })).toHaveValue("0.00");
        expect(screen.getByRole("spinbutton", { name: "Shift across (mm)" })).toHaveValue("-1.52");
        fireEvent.focus(down);
        fireEvent.blur(down);
        fireEvent.change(down, { target: { value: "1" } });
        fireEvent.blur(down);
        expect(usePrinterProfilesStore.getState().get(profile.id)?.editedByHand).toBe(false);
        expect(usePrinterProfilesStore.getState().get(profile.id)?.correction.shiftYmm).toBe(1);
    });

    it("shows inches beside millimetres on Letter", async () => {
        await open(LETTER);
        expect(screen.getByText("= 0.06 in")).toBeInTheDocument();
    });

    it("this project's own back position and the per-position tool (the old Card controls)", async () => {
        await open();
        const own = screen.getByRole("switch", { name: "Own position for the backs" });
        fireEvent.click(own);
        expect(useSettingsStore.getState().useCustomBackOffset).toBe(true);
        const across = screen.getByRole("spinbutton", { name: "Across (mm)" });
        fireEvent.change(across, { target: { value: "-1.2" } });
        fireEvent.blur(across);
        expect(useSettingsStore.getState().cardBackPositionX).toBe(-1.2);
        fireEvent.click(screen.getByRole("button", { name: "Adjust single positions" }));
        expect(await screen.findByRole("dialog", { name: "Adjust single positions" })).toBeInTheDocument();
    });

    it("counts the positions adjusted one by one", async () => {
        useSettingsStore.setState({ perCardBackOffsets: { 0: { x: 0.5, y: 0, rotation: 0 }, 3: { x: 0, y: 0, rotation: 0 } } });
        await open();
        expect(screen.getByText("1 position adjusted")).toBeInTheDocument();
    });
});
