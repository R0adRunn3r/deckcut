import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act, within } from "@testing-library/react";
import { db } from "@/db";
import { useSettingsStore } from "@/store/settings";
import { usePrinterProfilesStore } from "@/store/printerProfiles";
import { useTwoSidedWizardStore } from "@/store/twoSidedWizard";
import { createDraftProfile, finishSetup, serializeProfile, withReadings } from "@/helpers/duplex/profile";
import type { PrinterProfile, SiteReadings } from "@/helpers/duplex/types";
import { ProfilesDialog } from "./ProfilesDialog";

const READ: SiteReadings = { A: [1.5, -1.0], B: [2.0, -0.5], C: [1.0, -1.5] };

function checked(name: string, extra: Partial<PrinterProfile> = {}): PrinterProfile {
    const p = finishSetup(withReadings(createDraftProfile({ widthMm: 210, heightMm: 297 }), READ), name);
    return { ...p, status: "checked", checkedAt: "2026-12-03T21:31:00Z", ...extra };
}

async function withProfiles(...profiles: PrinterProfile[]) {
    await db.printerProfiles.clear();
    if (profiles.length) await db.printerProfiles.bulkPut(profiles);
    await act(async () => { await usePrinterProfilesStore.getState().load(); });
}

function importFile(text: string, name = "printer.deckcut-printer.json") {
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [new File([text], name, { type: "application/json" })] } });
}

describe("Printer profiles dialog", () => {
    let office: PrinterProfile;
    beforeEach(async () => {
        office = checked("Brother HL-L2350, plain A4", { createdAt: "2026-12-01T00:00:00Z" });
        const draft = { ...createDraftProfile({ widthMm: 210, heightMm: 297, name: "Canon TS5050, plain A4", duplex: { mode: "manual" }, step: 4 }), createdAt: "2026-12-02T00:00:00Z" };
        await withProfiles(office, draft);
        useSettingsStore.setState({ twoSidedProfileId: office.id, twoSidedProfileCopy: office, pageSizePreset: "A4", pageWidth: 210, pageHeight: 297, pageSizeUnit: "mm" });
        useTwoSidedWizardStore.setState({ request: null });
    });

    it("lists each profile on one line: paper, mode and status, with its pill", () => {
        render(<ProfilesDialog open onClose={() => {}} />);
        const dialog = screen.getByRole("dialog", { name: "Printer profiles" });
        expect(dialog).toHaveAccessibleDescription("A profile remembers how one printer prints both sides on one kind of paper.");
        expect(screen.getByText("A4 · Automatic, long edge · Checked 3 Dec 2026")).toBeInTheDocument();
        expect(screen.getByText("A4 · Manual, front tray · Setup stopped at step 4")).toBeInTheDocument();
        expect(screen.getByText("In use")).toBeInTheDocument();
        expect(screen.getByText("Not set up")).toBeInTheDocument();
        expect(screen.getByText("Profiles stay on this device. Save one as a file to back it up or share it.")).toBeInTheDocument();
    });

    it("the menu: use, calibrate again, rename, save, delete; a setup in progress continues instead", async () => {
        render(<ProfilesDialog open onClose={() => {}} />);
        fireEvent.click(screen.getByRole("button", { name: "Actions for Brother HL-L2350, plain A4" }));
        const menu = screen.getByRole("menu");
        expect(within(menu).getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Use in this project", "Calibrate again", "Rename", "Save as file", "Delete"]);
        // Already in use
        expect(within(menu).getByRole("menuitem", { name: "Use in this project" })).toBeDisabled();
        expect(within(menu).getByRole("menuitem", { name: "Calibrate again" })).toHaveFocus();
        fireEvent.keyDown(menu, { key: "Escape" });
        expect(screen.queryByRole("menu")).toBeNull();
        expect(screen.getByRole("button", { name: "Actions for Brother HL-L2350, plain A4" })).toHaveFocus();

        fireEvent.click(screen.getByRole("button", { name: "Actions for Canon TS5050, plain A4" }));
        const items = within(screen.getByRole("menu")).getAllByRole("menuitem").map((m) => m.textContent);
        expect(items).toEqual(["Continue setup", "Rename", "Save as file", "Delete"]);
    });

    it("renames in place", async () => {
        render(<ProfilesDialog open onClose={() => {}} />);
        fireEvent.click(screen.getByRole("button", { name: "Actions for Brother HL-L2350, plain A4" }));
        fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
        const field = screen.getByLabelText("Profile name");
        fireEvent.change(field, { target: { value: "Office laser" } });
        fireEvent.click(screen.getByRole("button", { name: "Save" }));
        await waitFor(() => expect(usePrinterProfilesStore.getState().get(office.id)?.name).toBe("Office laser"));
    });

    it("import: added, name clash answered with Keep both or Replace, and refusals", async () => {
        render(<ProfilesDialog open onClose={() => {}} />);
        importFile(serializeProfile({ ...office, id: "fresh", name: "Marco's laser" }));
        expect(await screen.findByText("Profile added: Marco's laser.")).toBeInTheDocument();

        importFile(serializeProfile({ ...office, id: "other" }));
        expect(await screen.findByText("You already have a profile called Brother HL-L2350, plain A4.")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Keep both" })).toHaveFocus();
        fireEvent.click(screen.getByRole("button", { name: "Keep both" }));
        expect(await screen.findByText("Profile added: Brother HL-L2350, plain A4 (2).")).toBeInTheDocument();

        importFile(serializeProfile({ ...office, id: "third", correction: { ...office.correction, shiftXmm: 3 } }));
        fireEvent.click(await screen.findByRole("button", { name: "Replace" }));
        expect(await screen.findByText("Profile replaced: Brother HL-L2350, plain A4.")).toBeInTheDocument();
        expect(usePrinterProfilesStore.getState().get(office.id)?.correction.shiftXmm).toBe(3);

        importFile("{}", "notes.json");
        expect(await screen.findByText("Not imported: notes.json")).toBeInTheDocument();
        expect(screen.getByText("This file is not a Deckcut printer profile.")).toBeInTheDocument();
        importFile(serializeProfile(office).replace('"version": 1', '"version": 9'), "future.json");
        expect(await screen.findByText("This profile comes from a newer Deckcut. Update Deckcut to use it.")).toBeInTheDocument();
    });

    it("delete asks first, says what happens to projects, and drops this project's copy", async () => {
        render(<ProfilesDialog open onClose={() => {}} />);
        fireEvent.click(screen.getByRole("button", { name: "Actions for Brother HL-L2350, plain A4" }));
        fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
        const confirm = await screen.findByRole("alertdialog", { name: "Delete Brother HL-L2350, plain A4?" });
        expect(confirm).toHaveAccessibleDescription(/Projects that use it will print backs without correction until you choose another profile\. This can't be undone, unless you saved it as a file\./);
        expect(within(confirm).getByRole("button", { name: "Cancel" })).toHaveFocus();
        fireEvent.click(within(confirm).getByRole("button", { name: "Delete profile" }));
        await waitFor(() => expect(usePrinterProfilesStore.getState().get(office.id)).toBeUndefined());
        expect(useSettingsStore.getState().twoSidedProfileId).toBe(office.id);
        expect(useSettingsStore.getState().twoSidedProfileCopy).toBeNull();
        expect(await screen.findByRole("dialog", { name: "Printer profiles" })).toBeInTheDocument();
    });

    it("empty: says what profiles are for, with import and New profile", async () => {
        await withProfiles();
        render(<ProfilesDialog open onClose={() => {}} />);
        expect(screen.getByText("No profiles yet. Set up your printer once, or import a profile file someone shared with you.")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Import profile file" })).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "New profile" }));
        expect(useTwoSidedWizardStore.getState().request).toEqual({ kind: "new" });
    });

    it("Escape closes", () => {
        let closed = false;
        render(<ProfilesDialog open onClose={() => { closed = true; }} />);
        fireEvent.keyDown(document, { key: "Escape" });
        expect(closed).toBe(true);
    });
});
