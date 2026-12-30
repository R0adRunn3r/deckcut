import { describe, it, expect, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { db } from "@/db";
import { createDraftProfile } from "@/helpers/duplex/profile";
import type { PrinterProfile } from "@/helpers/duplex/types";
import { usePrinterProfilesStore } from "@/store/printerProfiles";
import { useSettingsStore } from "@/store/settings";
import { useTwoSidedWizardStore } from "@/store/twoSidedWizard";
import { go, patch, resultNext, setReading, verifyNext } from "./flow";
import { TwoSidedWizard } from "./TwoSidedWizard";
import { TwoSidedWizardMount } from "./TwoSidedWizardMount";

async function reset() {
    await db.printerProfiles.clear();
    usePrinterProfilesStore.setState({ profiles: [], loaded: false });
    useTwoSidedWizardStore.setState({ request: null });
    useSettingsStore.setState({
        twoSidedPrinting: false, twoSidedProfileId: null, twoSidedProfileCopy: null,
        pageWidth: 210, pageHeight: 297, pageSizeUnit: "mm", pageSizePreset: "A4",
    });
}

async function store(p: PrinterProfile) {
    await db.printerProfiles.put(p);
    usePrinterProfilesStore.setState({ profiles: [], loaded: false });
}

const heading = () => document.querySelector<HTMLElement>("[data-step-heading]");

describe("two-sided setup window", () => {
    beforeEach(reset);

    it("starts on the welcome; Start keeps a draft and moves to the printer", async () => {
        render(<TwoSidedWizard />);
        act(() => useTwoSidedWizardStore.getState().open({ kind: "new" }));
        expect(await screen.findByText("Line up backs with fronts")).toBeInTheDocument();
        expect(screen.getByRole("dialog", { name: "Set up two-sided printing" })).toHaveAttribute("aria-modal", "true");
        fireEvent.click(screen.getByRole("button", { name: "Start" }));
        await waitFor(() => expect(heading()).toHaveTextContent("How does your printer print on both sides?"));
        expect(document.activeElement).toBe(heading());
        expect(screen.getAllByRole("listitem").find((li) => li.getAttribute("aria-current") === "step")).toHaveTextContent("Printer");
        await waitFor(() => expect(usePrinterProfilesStore.getState().profiles).toHaveLength(1));
        const draft = usePrinterProfilesStore.getState().profiles[0];
        expect(draft).toMatchObject({ status: "incomplete", setup: { step: 1 }, paper: { size: "A4" } });
        // A choice is kept at once
        fireEvent.click(screen.getByRole("radio", { name: /Manual/ }));
        await waitFor(() => expect(usePrinterProfilesStore.getState().get(draft.id)?.duplex.mode).toBe("manual"));
    });

    it("resumes on the step it stopped at, with its answers; Esc asks before closing", async () => {
        let p = go(createDraftProfile({ widthMm: 210, heightMm: 297, step: 5 }), 5, { site: "B" });
        p = setReading(setReading(p, "A", "across", 1.5), "A", "updown", -1);
        await store(p);
        render(<TwoSidedWizard />);
        act(() => useTwoSidedWizardStore.getState().open({ kind: "resume", profileId: p.id }));
        await waitFor(() => expect(heading()).toHaveTextContent("Read the marks"));
        expect(screen.getByRole("tab", { name: /B/, selected: true })).toBeInTheDocument();
        expect(screen.getByText("1 of 3 places read")).toBeInTheDocument();
        // Esc asks first, and says the setup can be continued
        fireEvent.keyDown(heading()!, { key: "Escape" });
        const ask = await screen.findByRole("alertdialog");
        expect(ask).toHaveTextContent("You can continue later from the Two-Sided Printing panel.");
        fireEvent.click(screen.getByRole("button", { name: "Continue setup" }));
        expect(screen.queryByRole("alertdialog")).toBeNull();
        fireEvent.keyDown(heading()!, { key: "Escape" });
        fireEvent.click(within(await screen.findByRole("alertdialog")).close());
        await waitFor(() => expect(useTwoSidedWizardStore.getState().request).toBeNull());
        expect((await db.printerProfiles.get(p.id))?.status).toBe("incomplete");
    });

    it("a file that is not a profile is refused with a clear message", async () => {
        render(<TwoSidedWizard />);
        act(() => useTwoSidedWizardStore.getState().open({ kind: "new" }));
        await screen.findByText("Line up backs with fronts");
        const input = document.querySelector<HTMLInputElement>("[data-two-sided-setup] input[type=file]")!;
        const file = new File(["not json"], "notes.txt", { type: "text/plain" });
        fireEvent.change(input, { target: { files: [file] } });
        expect(await screen.findByText("This file is not a Deckcut printer profile.")).toBeInTheDocument();
        expect(screen.getByText("The file could not be imported")).toBeInTheDocument();
    });

    it("saving names the profile, makes the project use it and turns two-sided printing on", async () => {
        // Read, checked: "Everything lines up"
        let r = createDraftProfile({ widthMm: 210, heightMm: 297, step: 5 });
        const read = { A: [1.5, -1], B: [1.5, -0.5], C: [1, -1] } as const;
        for (const s of ["A", "B", "C"] as const) r = setReading(setReading(r, s, "across", read[s][0]), s, "updown", read[s][1]);
        const p = verifyNext(patch(resultNext(go(r, 5, { sub: "result" })), { verify: "ok" }));
        expect(p.setup?.step).toBe(7);
        await store(p);
        render(<TwoSidedWizard />);
        act(() => useTwoSidedWizardStore.getState().open({ kind: "resume", profileId: p.id }));
        await waitFor(() => expect(heading()).toHaveTextContent("Your printer is set up"));
        const name = screen.getByRole("textbox", { name: "Profile name" });
        expect(name).toHaveValue("My printer, A4");
        fireEvent.change(name, { target: { value: "Office laser, plain A4" } });
        fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
        await waitFor(() => expect(useTwoSidedWizardStore.getState().request).toBeNull());
        const saved = usePrinterProfilesStore.getState().get(p.id)!;
        expect(saved).toMatchObject({ name: "Office laser, plain A4", status: "checked", defaultFor: ["A4"] });
        expect(saved.setup).toBeUndefined();
        expect(useSettingsStore.getState()).toMatchObject({ twoSidedPrinting: true, twoSidedProfileId: p.id });
    });
});

describe("two-sided setup: lazy mount and the aligned result", () => {
    beforeEach(reset);

    it("the page mount loads the setup on first opening", async () => {
        render(<TwoSidedWizardMount />);
        expect(document.querySelector("[data-two-sided-setup]")).toBeNull();
        act(() => useTwoSidedWizardStore.getState().open({ kind: "new" }));
        expect(await screen.findByText("Line up backs with fronts")).toBeInTheDocument();
        act(() => useTwoSidedWizardStore.getState().close());
        await waitFor(() => expect(document.querySelector("[data-two-sided-setup]")).toBeNull());
    });

    it("the result is drawn at real size with a lens, and says whether the shift is usual", async () => {
        let r = createDraftProfile({ widthMm: 210, heightMm: 297, step: 5 });
        const read = { A: [1.25, 0], B: [1.25, 0], C: [1.5, 0] } as const;
        for (const s of ["A", "B", "C"] as const) r = setReading(setReading(r, s, "across", read[s][0]), s, "updown", read[s][1]);
        const p = go(r, 5, { sub: "result" });
        await store(p);
        render(<TwoSidedWizard />);
        act(() => useTwoSidedWizardStore.getState().open({ kind: "resume", profileId: p.id }));
        await waitFor(() => expect(heading()).toHaveTextContent("Here is how your printer moves the back"));
        expect(screen.getByText("real size")).toBeInTheDocument();
        expect(screen.getByText(/^Lens: one corner, enlarged \d+ times$/)).toBeInTheDocument();
        expect(screen.getByText(/mm apart$/)).toBeInTheDocument();
        expect(screen.getByText("A usual shift: most printers move the back by 1 to 3 mm, and service manuals allow up to 4 mm.")).toBeInTheDocument();
    });

    it("every reading on 0: the printer already lines up, and says so", async () => {
        let r = createDraftProfile({ widthMm: 210, heightMm: 297, step: 5 });
        for (const s of ["A", "B", "C"] as const) r = setReading(setReading(r, s, "across", 0), s, "updown", 0);
        const p = go(r, 5, { sub: "result" });
        await store(p);
        render(<TwoSidedWizard />);
        act(() => useTwoSidedWizardStore.getState().open({ kind: "resume", profileId: p.id }));
        await waitFor(() => expect(heading()).toHaveTextContent("Your printer already lines up the back"));
        expect(screen.getByText(/Print the check sheet anyway, to be sure/)).toBeInTheDocument();
        expect(screen.getByText("Not shifted")).toBeInTheDocument();
        expect(screen.getByText("Lines up")).toBeInTheDocument();
        expect(screen.getByText("Better than most: printers usually move the back by 1 to 3 mm.")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Next: print the check sheet" })).toBeEnabled();
    });
});

/** The confirmation's Close button. */
function within(dialog: HTMLElement) {
    return { close: () => Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent === "Close")! };
}
