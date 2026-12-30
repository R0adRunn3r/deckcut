import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, act, within, waitFor } from "@testing-library/react";
import type { CardOption } from "../../../../shared/types";
import type { PdfInsights } from "./usePdfInsights";
import type { PdfExportResult } from "@/helpers/pdf/exportPdf";

const mocks = vi.hoisted(() => ({
    startPdfExport: vi.fn<(cards: CardOption[]) => Promise<void>>(),
    insights: { source: null, reach: null, estimate: null } as PdfInsights,
}));
vi.mock("./pdfExportRunner", () => ({ startPdfExport: mocks.startPdfExport }));
vi.mock("./usePdfInsights", () => ({ usePdfInsights: () => mocks.insights }));

import { PdfExportControls } from "./PdfExportControls";
import { useSettingsStore } from "@/store/settings";
import { usePdfExportStore } from "@/store/pdfExport";
import { usePrinterProfilesStore } from "@/store/printerProfiles";
import { createDraftProfile, finishSetup, withReadings } from "@/helpers/duplex/profile";
import type { PrinterProfile, ProfileDuplex } from "@/helpers/duplex/types";
import type { TwoSidedResult } from "@/helpers/pdf/exportPdf";

function profile(duplex: Partial<ProfileDuplex>): PrinterProfile {
    const p = finishSetup(withReadings(createDraftProfile({ widthMm: 210, heightMm: 297, duplex }), { A: [1.5, -1], B: [2, -0.5], C: [1, -1.5] }), "Canon TS5050, plain A4");
    return { ...p, status: "checked", checkedAt: "2026-12-03T21:31:00Z" };
}

const manualResult = (p: PrinterProfile, sheets: number, backOrder: "same" | "reverse" = "same"): TwoSidedResult => ({
    mode: "manual", flip: "long", mirror: "x", backOrder, sheets,
    documents: [{ role: "fronts", files: ["Commander-fronts.pdf"] }, { role: "backs", files: ["Commander-backs.pdf"] }],
    correction: p.correction, correctionSkipped: null,
    profile: { id: p.id, name: p.name, status: p.status, editedByHand: false, checkedAt: p.checkedAt },
    manualFeed: "front", backs: "own", backGuides: false, frontGuides: true,
});

const cards: CardOption[] = [
    { uuid: "a", name: "Lightning Bolt", order: 1, isUserUpload: false, imageId: "img-a" },
    { uuid: "b", name: "Swamp", order: 2, isUserUpload: false, imageId: "img-b" },
];

const result = (extra: Partial<PdfExportResult> = {}): PdfExportResult => ({
    status: "done", files: [{ name: "deckcut_x.pdf", bytes: 12.4 * 1024 * 1024 }], pages: 7, cards: 60, uniqueImages: 44,
    skipped: [], reduced: [], dpi: 4400, elapsedMs: 134_000, stats: { pixels: 1, imageBytes: 1, renderMs: 1, concurrency: 1 }, ...extra,
});

describe("PdfExportControls", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.startPdfExport.mockResolvedValue(undefined);
        mocks.insights = { source: null, reach: null, estimate: null };
        useSettingsStore.setState({
            dpi: 900, pdfImageQuality: "high", exportMode: "fronts", twoSidedPrinting: false, twoSidedProfileId: null, twoSidedProfileCopy: null,
            pageSizePreset: "A4", pageWidth: 210, pageHeight: 297, pageSizeUnit: "mm",
        });
        usePdfExportStore.setState({ state: { status: "idle" }, controller: null });
        usePrinterProfilesStore.setState({ profiles: [], loaded: true });
    });

    it("starts an export with the front cards", () => {
        render(<PdfExportControls cards={cards} />);
        fireEvent.click(screen.getByText("Export to PDF"));
        expect(mocks.startPdfExport).toHaveBeenCalledTimes(1);
        expect(mocks.startPdfExport.mock.calls[0][0].map((c) => c.uuid)).toEqual(["a", "b"]);
    });

    it("offers every resolution up to 4400, none disabled, and says nothing at the usual ones", () => {
        mocks.insights = { source: { max: 300, mixed: false }, reach: 900, estimate: null };
        render(<PdfExportControls cards={cards} />);
        const select = screen.getByLabelText("Resolution (DPI)") as HTMLSelectElement;
        expect(Array.from(select.options).map((o) => o.value)).toEqual(["300", "600", "900", "1200", "1800", "2400", "3600", "4400"]);
        expect(Array.from(select.options).some((o) => o.disabled)).toBe(false);
        expect(screen.queryByText(/Your images reach/)).toBeNull();
        expect(screen.queryByText(/This device may not manage/)).toBeNull();
    });

    it("says when the images cannot fill a high resolution", () => {
        useSettingsStore.setState({ dpi: 2400 });
        mocks.insights = { source: { max: 302, mixed: false }, reach: null, estimate: null };
        const { rerender } = render(<PdfExportControls cards={cards} />);
        expect(screen.getByText("Your images reach about 300 DPI. A higher setting makes the file bigger without adding detail.")).toBeInTheDocument();
        mocks.insights = { source: { max: 1187, mixed: true }, reach: null, estimate: null };
        rerender(<PdfExportControls cards={cards} />);
        expect(screen.getByText("Your sharpest images reach about 1200 DPI. A higher setting makes the file bigger without adding detail.")).toBeInTheDocument();
        // Images as sharp as the setting: nothing to say
        mocks.insights = { source: { max: 2500, mixed: false }, reach: null, estimate: null };
        rerender(<PdfExportControls cards={cards} />);
        expect(screen.queryByText(/reach about/)).toBeNull();
    });

    it("warns, without blocking, when this device did not reach the chosen resolution", () => {
        useSettingsStore.setState({ dpi: 4400 });
        mocks.insights = { source: null, reach: 2400, estimate: null };
        render(<PdfExportControls cards={cards} />);
        expect(screen.getByText("This device may not manage 4400 DPI. Some cards may come out at a lower resolution; they will be listed when the export ends.")).toBeInTheDocument();
        expect(screen.getByText("Export to PDF").closest("button")).not.toBeDisabled();
    });

    it("gives a measured size and time before a long or large export only", () => {
        mocks.insights = { source: null, reach: null, estimate: { bytes: 1.2 * 1024 ** 3, seconds: 250 } };
        const { rerender } = render(<PdfExportControls cards={cards} />);
        expect(screen.getByText("About 1.2 GB and 4 minutes on this device.")).toBeInTheDocument();
        mocks.insights = { source: null, reach: null, estimate: { bytes: 40 * 1024 ** 2, seconds: 12 } };
        rerender(<PdfExportControls cards={cards} />);
        expect(screen.queryByText(/on this device\./)).toBeNull();
    });

    it("switches image quality by mouse or keyboard and explains the choice", () => {
        render(<PdfExportControls cards={cards} />);
        expect(screen.getByText("JPEG at 98%. No visible loss. Recommended.")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Lossless" }), { detail: 0 });
        expect(useSettingsStore.getState().pdfImageQuality).toBe("lossless");
        expect(screen.getByText("Exact pixels. Files are several times larger.")).toBeInTheDocument();
        fireEvent.pointerUp(screen.getByRole("button", { name: "Smaller file" }));
        expect(useSettingsStore.getState().pdfImageQuality).toBe("smaller");
        expect(screen.getByRole("group", { name: "Image quality" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Smaller file" })).toHaveAttribute("aria-pressed", "true");
    });

    it("shows the stage, a moving bar, time and data written, with a working cancel", () => {
        vi.useFakeTimers();
        const start = Date.now();
        const controller = new AbortController();
        usePdfExportStore.setState({
            controller,
            state: {
                status: "running", startedAt: start - 72_000,
                progress: { phase: "rendering", cardsDone: 11, cardsTotal: 60, pagesWritten: 1, pagesTotal: 7, bytesWritten: 48.2 * 1024 * 1024, fraction: 0.2 },
            },
        });
        render(<PdfExportControls cards={cards} />);
        act(() => { vi.advanceTimersByTime(1000); });
        expect(screen.getByText("Rendering card 12 of 60")).toBeInTheDocument();
        expect(screen.getByRole("progressbar", { name: "Export progress" })).toHaveAttribute("aria-valuenow", "20");
        expect(screen.getByText("48.2 MB written")).toBeInTheDocument();
        expect(screen.getByText(/^1 min 13 s, about 5 min left$/)).toBeInTheDocument();
        expect(screen.getByText("Export to PDF").closest("button")).toBeDisabled();
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
        expect(controller.signal.aborted).toBe(true);
        vi.useRealTimers();
    });

    it("names the later stages in plain words", () => {
        const progress = { cardsDone: 60, cardsTotal: 60, pagesWritten: 7, pagesTotal: 7, bytesWritten: 1, fraction: 0.97 };
        usePdfExportStore.setState({ state: { status: "running", startedAt: Date.now(), progress: { ...progress, phase: "writing" } } });
        const { rerender } = render(<PdfExportControls cards={cards} />);
        expect(screen.getByText("Writing the PDF", { selector: "p" })).toBeInTheDocument();
        act(() => usePdfExportStore.setState({ state: { status: "running", startedAt: Date.now(), progress: { ...progress, phase: "saving" } } }));
        rerender(<PdfExportControls cards={cards} />);
        expect(screen.getByText("Saving the file", { selector: "p" })).toBeInTheDocument();
        act(() => usePdfExportStore.setState({ state: { status: "running", startedAt: Date.now(), progress: null } }));
        rerender(<PdfExportControls cards={cards} />);
        expect(screen.getByText("Preparing")).toBeInTheDocument();
    });

    it("ends with size, pages and time", () => {
        usePdfExportStore.setState({ state: { status: "done", result: result() } });
        render(<PdfExportControls cards={cards} />);
        expect(screen.getByText("PDF saved")).toBeInTheDocument();
        expect(screen.getByText("deckcut_x.pdf")).toBeInTheDocument();
        expect(screen.getByText("12.4 MB, 7 pages, 2 min 14 s")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
        expect(usePdfExportStore.getState().state.status).toBe("idle");
    });

    it("lists cards at a lower resolution and skipped cards, never silently", () => {
        usePdfExportStore.setState({
            state: {
                status: "done",
                result: result({
                    reduced: [{ name: "Island", dpi: 2400, count: 3 }],
                    skipped: [{ name: "Lightning Bolt", reason: "The image server answered 404", count: 1 }],
                }),
            },
        });
        render(<PdfExportControls cards={cards} />);
        expect(screen.getByText("PDF saved, 1 card skipped, 3 at a lower resolution")).toBeInTheDocument();
        expect(screen.getByText("This device could not render these cards at 4400 DPI, so they have the highest resolution it reached:")).toBeInTheDocument();
        expect(screen.getByText("Island")).toBeInTheDocument();
        expect(screen.getByText(/\(3\): 2400 DPI/)).toBeInTheDocument();
        expect(screen.getByText("Skipped, a placeholder marks each one:")).toBeInTheDocument();
        expect(screen.getByText(/The image server answered 404/)).toBeInTheDocument();
    });

    it("titles a lower-resolution-only result", () => {
        usePdfExportStore.setState({ state: { status: "done", result: result({ reduced: [{ name: "Island", dpi: 2400, count: 1 }] }) } });
        render(<PdfExportControls cards={cards} />);
        expect(screen.getByText("PDF saved, 1 card at a lower resolution")).toBeInTheDocument();
        expect(screen.getByText("This device could not render this card at 4400 DPI, so it has the highest resolution it reached:")).toBeInTheDocument();
    });

    it("reports a cancelled or failed export", () => {
        usePdfExportStore.setState({ state: { status: "cancelled" } });
        const { rerender } = render(<PdfExportControls cards={cards} />);
        expect(screen.getByText("Export cancelled", { selector: "p" })).toBeInTheDocument();
        act(() => usePdfExportStore.setState({ state: { status: "failed", message: "Choose a lower resolution and try again." } }));
        rerender(<PdfExportControls cards={cards} />);
        expect(screen.getByText("Export failed")).toBeInTheDocument();
        expect(screen.getByText("Choose a lower resolution and try again.")).toBeInTheDocument();
    });

    it("the mode menu keeps the other modes; its two-sided entry follows the switch", () => {
        render(<PdfExportControls cards={cards} />);
        expect(screen.getByText("Fronts only")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Select mode" }));
        const labels = ["Fronts only", "Fronts and backs, two-sided", "Backs only", "Each front followed by its back", "Each special back after its front", "Visible faces"];
        for (const l of labels) expect(screen.getAllByText(l).length).toBeGreaterThan(0);
        fireEvent.click(screen.getByText("Fronts and backs, two-sided"));
        expect(useSettingsStore.getState().twoSidedPrinting).toBe(true);
    });

    describe("two-sided printing", () => {
        it("not set up: the second line says what is written, and a calm note says backs may shift", () => {
            useSettingsStore.setState({ twoSidedPrinting: true });
            render(<PdfExportControls cards={cards} />);
            expect(screen.getByText("Fronts and backs, 1 file")).toBeInTheDocument();
            expect(screen.getByText("Printer not set up")).toBeInTheDocument();
            expect(screen.getByText(/Backs may land a few millimetres off\./)).toBeInTheDocument();
            expect(screen.getByRole("button", { name: "Set up now" })).toBeInTheDocument();
            expect(screen.getByText("Export to PDF").closest("button")).not.toBeDisabled();
        });

        it("ready: the profile, its status and the print reminder in one quiet row", () => {
            const p = profile({ mode: "automatic", flip: "short" });
            usePrinterProfilesStore.setState({ profiles: [p], loaded: true });
            useSettingsStore.setState({ twoSidedPrinting: true, twoSidedProfileId: p.id });
            render(<PdfExportControls cards={cards} />);
            expect(screen.getByText("Fronts and backs, 1 file")).toBeInTheDocument();
            expect(screen.getByText("Canon TS5050, plain A4")).toBeInTheDocument();
            expect(screen.getByText("Print on both sides, flip on the short edge, at Actual size.")).toBeInTheDocument();
            expect(screen.getByText("Checked")).toBeInTheDocument();
            expect(screen.getByRole("button", { name: "Change" })).toBeInTheDocument();
        });

        it("manual, after the export: 2 PDFs, how to print with the sheet numbers, and a one-line row", async () => {
            const p = profile({ mode: "manual", manual: { feed: "front", backOrder: "same" } });
            usePrinterProfilesStore.setState({ profiles: [p], loaded: true });
            useSettingsStore.setState({ twoSidedPrinting: true, twoSidedProfileId: p.id });
            usePdfExportStore.setState({ state: { status: "done", result: result({ twoSided: manualResult(p, 4) }) } });
            render(<PdfExportControls cards={cards} />);
            expect(screen.getByText("Fronts and backs, 2 files")).toBeInTheDocument();
            expect(screen.getByText("2 PDFs saved")).toBeInTheDocument();
            expect(screen.getByText("Commander-fronts.pdf, Commander-backs.pdf, 4 sheets")).toBeInTheDocument();
            const howto = await screen.findByRole("region", { name: "How to print" });
            const steps = within(howto).getAllByRole("listitem").map((li) => li.textContent);
            expect(steps).toEqual([
                "1Print Commander-fronts.pdf at Actual size.",
                "2Put the pile back in the front tray printed side up, arrows pointing into the printer. Sheet 1 goes in first.",
                "3Print Commander-backs.pdf.",
            ]);
            expect(within(howto).getByText("Sheet numbers are printed in the margin, so you can check the order.")).toBeInTheDocument();
            // The reminder lives in How to print now: the row is one line
            expect(screen.queryByText("Two files: print the fronts, put the pile back, print the backs.")).toBeNull();
        });

        it("the pile comes out the other way round: the profile's back order switches, and the next export follows", async () => {
            const p = profile({ mode: "manual", manual: { feed: "front", backOrder: "same" } });
            usePrinterProfilesStore.setState({ profiles: [p], loaded: true });
            useSettingsStore.setState({ twoSidedPrinting: true, twoSidedProfileId: p.id });
            usePdfExportStore.setState({ state: { status: "done", result: result({ twoSided: manualResult(p, 4) }) } });
            render(<PdfExportControls cards={cards} />);
            expect(await screen.findByText("Sheet 4 on top when you put the pile back?")).toBeInTheDocument();
            fireEvent.click(screen.getByRole("button", { name: "Start the backs from sheet 4" }));
            await waitFor(() => expect(usePrinterProfilesStore.getState().get(p.id)?.duplex.manual?.backOrder).toBe("reverse"));
            expect(await screen.findByText("This backs file still starts from sheet 1. Export again to get the new one.")).toBeInTheDocument();
            fireEvent.click(screen.getByRole("button", { name: "Export again" }));
            expect(mocks.startPdfExport).toHaveBeenCalledTimes(1);
        });

        it("a backs file written from the last sheet says so", async () => {
            const p = profile({ mode: "manual", manual: { feed: "rear", backOrder: "reverse" } });
            usePrinterProfilesStore.setState({ profiles: [p], loaded: true });
            useSettingsStore.setState({ twoSidedPrinting: true, twoSidedProfileId: p.id });
            usePdfExportStore.setState({ state: { status: "done", result: result({ twoSided: { ...manualResult(p, 3, "reverse"), manualFeed: "rear" } }) } });
            render(<PdfExportControls cards={cards} />);
            const step2 = within(await screen.findByRole("region", { name: "How to print" })).getAllByRole("listitem")[1];
            expect(step2).toHaveTextContent("Put the pile back in the rear slot printed side facing away from you, arrows pointing down. Sheet 3 goes in first.");
            expect(screen.getByText("Sheet 1 nearest to you when you put the pile back?")).toBeInTheDocument();
        });
    });
});
