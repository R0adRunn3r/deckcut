import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, act, within } from "@testing-library/react";

// The per-position tool is a large canvas dialog of its own; only whether it opens matters here
vi.mock("@/components/PerCardOffsetModal", () => ({
    PerCardOffsetModal: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <div role="dialog" aria-label="Adjust single positions" /> : null),
}));

import { db, type UserPreferences } from "@/db";
import { useSettingsStore } from "@/store/settings";
import { usePrinterProfilesStore } from "@/store/printerProfiles";
import { useTwoSidedWizardStore } from "@/store/twoSidedWizard";
import { useUserPreferencesStore } from "@/store/userPreferences";
import { createDraftProfile, finishSetup, recalibrationDraft, withReadings } from "@/helpers/duplex/profile";
import type { PrinterProfile, SiteReadings } from "@/helpers/duplex/types";
import { TwoSidedSection } from "./TwoSidedSection";
import { useTwoSidedSessionStore } from "./usePanelState";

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

describe("TwoSidedSection", () => {
    beforeEach(async () => {
        useSettingsStore.setState({
            twoSidedPrinting: false, twoSidedProfileId: null, twoSidedProfileCopy: null,
            pageSizePreset: "A4", pageWidth: 210, pageHeight: 297, pageSizeUnit: "mm",
            useCustomBackOffset: false, cardBackPositionX: 0, cardBackPositionY: 0, perCardBackOffsets: {}, exportMode: "fronts",
        });
        useUserPreferencesStore.setState({ preferences: { id: "default", settings: {}, favoriteCardbacks: [] } as UserPreferences });
        useTwoSidedWizardStore.setState({ request: null });
        useTwoSidedSessionStore.setState({ acknowledged: {} });
        await withProfiles();
    });

    it("off: one switch and its hint; turning it on shows the setup card with one action", async () => {
        render(<TwoSidedSection />);
        const sw = screen.getByRole("switch", { name: "Print backs on the other side" });
        expect(sw).toHaveAttribute("aria-checked", "false");
        expect(sw).toHaveAccessibleDescription("Fronts and backs in one PDF, lined up for your printer.");
        expect(screen.queryByText("Set up your printer")).toBeNull();
        fireEvent.click(sw);
        expect(useSettingsStore.getState().twoSidedPrinting).toBe(true);
        expect(await screen.findByText("Set up your printer")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Set up two-sided printing" }));
        expect(useTwoSidedWizardStore.getState().request).toEqual({ kind: "new" });
    });

    it("'Print without setting up' leaves the back options and a calm 'Not set up'", async () => {
        useSettingsStore.setState({ twoSidedPrinting: true });
        render(<TwoSidedSection />);
        fireEvent.click(await screen.findByRole("button", { name: "Print without setting up" }));
        await waitFor(() => expect(useUserPreferencesStore.getState().preferences?.twoSidedSetupSkipped).toBe(true));
        expect(await screen.findByText("Not set up")).toBeInTheDocument();
        expect(screen.getByLabelText("Card backs")).toBeInTheDocument();
        expect(screen.getByRole("group", { name: "Cut guides on" })).toBeInTheDocument();
        // "Extra bleed on backs" is gone; with the default 1 mm bleed there is no advice either
        expect(screen.queryByText(/Extra bleed/)).toBeNull();
        expect(screen.queryByRole("note")).toBeNull();
    });

    it("advises the project's bleed only when the cards print with less than 1 mm, and links to Bleed", async () => {
        useUserPreferencesStore.setState({ preferences: { id: "default", settings: {}, favoriteCardbacks: [], twoSidedSetupSkipped: true } as UserPreferences });
        useSettingsStore.setState({ twoSidedPrinting: true, bleedEdge: false, bleedEdgeWidth: 1, bleedEdgeUnit: "mm", noBleedTargetMode: "global", withBleedTargetMode: "global" });
        const cards = [{ uuid: "a", name: "Bolt", order: 0, isUserUpload: false }];
        const { rerender } = render(<TwoSidedSection cards={cards} />);
        const note = await screen.findByRole("note");
        expect(note).toHaveTextContent("Bleed is off. With 1 mm or more, each picture runs a little past the cut, so a back that lands slightly off still fills its card. Set it in Bleed.");
        expect(within(note).getByRole("button", { name: "Bleed" })).toBeInTheDocument();
        act(() => useSettingsStore.setState({ bleedEdge: true, bleedEdgeWidth: 0.5 }));
        rerender(<TwoSidedSection cards={cards} />);
        expect(screen.getByRole("note")).toHaveTextContent(/^Bleed is 0\.5 mm\. With 1 mm or more/);
        act(() => useSettingsStore.setState({ bleedEdgeWidth: 1 }));
        rerender(<TwoSidedSection cards={cards} />);
        expect(screen.queryByRole("note")).toBeNull();
        // Inches beside millimetres on Letter
        act(() => useSettingsStore.setState({ bleedEdgeWidth: 0.5, pageSizePreset: "Letter", pageWidth: 8.5, pageHeight: 11, pageSizeUnit: "in" }));
        rerender(<TwoSidedSection cards={cards} />);
        expect(screen.getByRole("note")).toHaveTextContent("Bleed is 0.5 mm (0.02 in). With 1 mm (0.04 in) or more");
        act(() => useSettingsStore.setState({ bleedEdgeWidth: 1 }));
    });

    it("a setup in progress: where it stopped, what to keep at hand, continue or start over", async () => {
        const draft = createDraftProfile({ widthMm: 210, heightMm: 297, step: 5 });
        await withProfiles(draft);
        useSettingsStore.setState({ twoSidedPrinting: true });
        render(<TwoSidedSection />);
        expect(await screen.findByText("Setup in progress")).toBeInTheDocument();
        expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "5 of 7");
        expect(screen.getByText("Next: read the marks on the test sheet. Keep it at hand.")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Continue setup" }));
        expect(useTwoSidedWizardStore.getState().request).toEqual({ kind: "resume", profileId: draft.id });
        fireEvent.click(screen.getByRole("button", { name: "Start over" }));
        await waitFor(() => expect(useTwoSidedWizardStore.getState().request).toEqual({ kind: "new" }));
        expect(usePrinterProfilesStore.getState().get(draft.id)).toBeUndefined();
    });

    it("ready: the picker, the status line, Profiles and Calibrate again, then the back options", async () => {
        const p = checked("Brother HL-L2350, plain A4", { defaultFor: ["A4"] });
        await withProfiles(p);
        useSettingsStore.setState({ twoSidedPrinting: true });
        render(<TwoSidedSection />);
        const picker = await screen.findByLabelText("Printer profile");
        expect((picker as HTMLSelectElement).value).toBe(p.id);
        expect(screen.getByText("Checked 3 Dec 2026")).toBeInTheDocument();
        expect(screen.getByText("Automatic, long edge")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Calibrate again" }));
        expect(useTwoSidedWizardStore.getState().request).toEqual({ kind: "recalibrate", profileId: p.id });
        fireEvent.click(screen.getByRole("button", { name: "Profiles" }));
        expect(await screen.findByRole("dialog", { name: "Printer profiles" })).toBeInTheDocument();
    });

    it("a recalibration in progress is continued from the ready panel", async () => {
        const p = checked("Office", { defaultFor: ["A4"] });
        const again = { ...recalibrationDraft(p), setup: { step: 4, replaces: p.id } };
        await withProfiles(p, again);
        useSettingsStore.setState({ twoSidedPrinting: true });
        render(<TwoSidedSection />);
        expect(await screen.findByText("Calibrating again, 4 of 7")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Continue setup" }));
        expect(useTwoSidedWizardStore.getState().request).toEqual({ kind: "resume", profileId: again.id });
    });

    it("a recalibration closed half-way can be dropped, and the profile stays exactly as it was", async () => {
        const p = checked("Office", { defaultFor: ["A4"] });
        const again = { ...recalibrationDraft(p), setup: { step: 4, replaces: p.id } };
        await withProfiles(p, again);
        useSettingsStore.setState({ twoSidedPrinting: true, twoSidedProfileId: p.id });
        render(<TwoSidedSection />);
        const stop = await screen.findByRole("button", { name: "Stop calibrating" });
        expect(stop).toHaveAccessibleDescription("Office stays exactly as it was until you save a new calibration.");
        fireEvent.click(stop);
        await waitFor(() => expect(usePrinterProfilesStore.getState().get(again.id)).toBeUndefined());
        expect(await screen.findByRole("button", { name: "Calibrate again" })).toBeInTheDocument();
        expect(screen.queryByText("Calibrating again, 4 of 7")).toBeNull();
        expect(await db.printerProfiles.get(p.id)).toEqual(p);
        expect(usePrinterProfilesStore.getState().get(p.id)).toEqual(p);
        expect(useSettingsStore.getState().twoSidedProfileId).toBe(p.id);
    });

    it("measured on another paper: said before the export, with the remedy; 'Print without correction' keeps a short warning", async () => {
        const p = checked("Brother HL-L2350, plain A4");
        await withProfiles(p);
        useSettingsStore.setState({ twoSidedPrinting: true, twoSidedProfileId: p.id, pageSizePreset: "Letter", pageWidth: 8.5, pageHeight: 11, pageSizeUnit: "in" });
        render(<TwoSidedSection />);
        expect(await screen.findByText("This project prints on Letter")).toBeInTheDocument();
        expect(screen.getByText("Your profile was measured on A4, so it would move the backs by the wrong amount.")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Set up for Letter" }));
        expect(useTwoSidedWizardStore.getState().request).toEqual({ kind: "new" });
        fireEvent.click(screen.getByRole("button", { name: "Print without correction" }));
        expect(await screen.findByText("Measured on A4: backs print without correction.")).toBeInTheDocument();
        expect(screen.queryByText("This project prints on Letter")).toBeNull();
    });

    it("the project's profile is on another device: add its copy here, and the project uses it", async () => {
        const copy = checked("Club printer");
        useSettingsStore.setState({ twoSidedPrinting: true, twoSidedProfileId: copy.id, twoSidedProfileCopy: copy });
        render(<TwoSidedSection />);
        expect(await screen.findByText("Club printer is not on this device")).toBeInTheDocument();
        expect(screen.getByText(/Profiles fit one printer\. On another printer, check it with the check sheet first\./)).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Add to this device" }));
        await waitFor(() => expect(usePrinterProfilesStore.getState().get(copy.id)).toBeDefined());
        expect(await screen.findByText("Checked 3 Dec 2026")).toBeInTheDocument();
    });

    it("old back offsets stay reachable while the switch is off, if the project uses them", async () => {
        useSettingsStore.setState({ useCustomBackOffset: true, cardBackPositionX: 1.5 });
        render(<TwoSidedSection />);
        fireEvent.click(await screen.findByRole("button", { name: "Fine-tune by hand" }));
        expect(await screen.findByRole("switch", { name: "Own position for the backs" })).toHaveAttribute("aria-checked", "true");
        expect(screen.getByRole("spinbutton", { name: "Across (mm)" })).toHaveValue("1.50");
        // The profile's values need a profile and the switch on
        expect(screen.queryByText("Shift across (mm)")).toBeNull();
    });

    it("on another paper with a better profile at hand, the remedy uses it and says the others are in the list", async () => {
        const letter = { ...checked("Letter laser"), paper: { size: "Letter", widthMm: 215.9, heightMm: 279.4, reading: "light" as const } };
        const office = checked("A4 office", { checkedAt: "2026-12-03T10:00:00Z" });
        const home = checked("A4 home", { checkedAt: "2026-12-06T10:00:00Z" });
        const draft = createDraftProfile({ widthMm: 210, heightMm: 297, step: 4 });
        await withProfiles(letter, office, home, draft);
        useSettingsStore.setState({ twoSidedPrinting: true, twoSidedProfileId: letter.id });
        render(<TwoSidedSection />);
        expect(await screen.findByText("This project prints on A4")).toBeInTheDocument();
        expect(screen.getByText("This device has a profile measured on A4.")).toBeInTheDocument();
        expect(screen.getByText("1 more profile for A4 is in the list.")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Set up for A4" })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "Use A4 home" }));
        expect(useSettingsStore.getState().twoSidedProfileId).toBe(home.id);
        expect(await screen.findByText("Checked 6 Dec 2026")).toBeInTheDocument();
        expect(useTwoSidedWizardStore.getState().request).toBeNull();
    });

    it("on another paper with only an unfinished setup for this page, the remedy continues it and says where it stopped", async () => {
        const letter = { ...checked("Letter laser"), paper: { size: "Letter", widthMm: 215.9, heightMm: 279.4, reading: "light" as const } };
        const draft = createDraftProfile({ widthMm: 210, heightMm: 297, step: 4 });
        await withProfiles(letter, draft);
        useSettingsStore.setState({ twoSidedPrinting: true, twoSidedProfileId: letter.id });
        render(<TwoSidedSection />);
        expect(await screen.findByText("A setup for A4 is in progress, 4 of 7.")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Continue setup, 4 of 7" }));
        expect(useTwoSidedWizardStore.getState().request).toEqual({ kind: "resume", profileId: draft.id });
    });
});
