import { Blob as NodeBlob } from "node:buffer";
import { describe, it, expect, beforeEach, afterEach, vi, type MockInstance } from "vitest";
import type { CardOption } from "../../../../shared/types";
import type { PdfExportRequest, PdfExportResult } from "@/helpers/pdf/exportPdf";

const mocks = vi.hoisted(() => ({
    exportPdf: vi.fn<(req: PdfExportRequest) => Promise<PdfExportResult>>(),
}));
vi.mock("@/helpers/pdf/exportPdf", () => ({ exportPdf: mocks.exportPdf }));

import { startPdfExport, exportFileBaseName } from "./pdfExportRunner";
import { useMissingPartStore } from "@/helpers/missingPart";
import { usePdfExportStore } from "@/store/pdfExport";
import { useToastStore } from "@/store/toast";
import { useSettingsStore } from "@/store/settings";
import { db } from "@/db";
import { knownReach } from "@/helpers/pdf/exportProbe";
import { usePrinterProfilesStore } from "@/store/printerProfiles";
import { setServerStatusForTests } from "@/store/serverStatus";
import { createDraftProfile, finishSetup, withReadings } from "@/helpers/duplex/profile";
import { computeCacheKey, getEffectProcessor, preRenderEffect } from "@/helpers/effectCache";

const done = (extra: Partial<PdfExportResult> = {}): PdfExportResult => ({
    status: "done", files: [{ name: "x.pdf", bytes: 10 }], pages: 1, cards: 2, uniqueImages: 2, skipped: [], reduced: [], dpi: 600,
    elapsedMs: 5, stats: { pixels: 1, imageBytes: 1, renderMs: 1, concurrency: 1 }, ...extra,
});

const front: CardOption = { uuid: "f1", name: "Delver", order: 1, isUserUpload: false, imageId: "img-f1", linkedBackId: "b1", projectId: "p" };
const back: CardOption = { uuid: "b1", name: "Aberration", order: 1, isUserUpload: false, imageId: "cardback_x", linkedFrontId: "f1", projectId: "p" };

describe("startPdfExport", () => {
    beforeEach(async () => {
        vi.clearAllMocks();
        usePdfExportStore.setState({ state: { status: "idle" }, controller: null });
        useSettingsStore.setState({ exportMode: "fronts", twoSidedPrinting: true, twoSidedProfileId: null, pdfImageQuality: "lossless", dpi: 600 });
        await db.cards.clear();
        await db.images.clear();
        await db.cardbacks.clear();
        await db.cards.bulkAdd([front, back]);
        await db.images.put({ id: "img-f1", refCount: 1, sourceUrl: "https://example.test/f1.png" });
        await db.cardbacks.put({ id: "cardback_x", originalBlob: new Blob(["x"]) });
    });
    afterEach(() => {
        delete (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker;
        delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker;
    });

    it("gathers backs and images, runs the export and keeps the outcome", async () => {
        mocks.exportPdf.mockImplementation(async (req) => {
            expect(usePdfExportStore.getState().state.status).toBe("running");
            req.onProgress?.({ phase: "rendering", cardsDone: 1, cardsTotal: 2, pagesWritten: 0, pagesTotal: 2, bytesWritten: 0, fraction: 0.5 });
            const running = usePdfExportStore.getState().state;
            expect(running.status === "running" && running.progress?.fraction).toBe(0.5);
            expect(running.status === "running" && running.startedAt).toBeGreaterThan(0);
            return done();
        });
        await startPdfExport([front]);
        const req = mocks.exportPdf.mock.calls[0][0];
        expect(req.mode).toBe("duplex");
        expect(req.quality).toBe("lossless");
        expect(req.settings.dpi).toBe(600);
        expect(req.cards.backOf(front)?.uuid).toBe("b1");
        expect(req.imageFor("img-f1")?.sourceUrl).toBe("https://example.test/f1.png");
        expect(req.imageFor("cardback_x")?.originalBlob).toBeDefined();
        expect(req.output.kind).toBe("download");
        expect(req.fileBaseName).toMatch(/^deckcut_\d{4}-\d{2}-\d{2}_two-sided$/);
        // No printer profile: automatic, long edge, no correction
        expect(req.twoSided).toMatchObject({ mode: "automatic", flip: "long", correction: null, backs: "own", backGuides: false });
        expect(req.twoSidedInfo).toEqual({ profile: null, correctionSkipped: "no-profile", manualFeed: null });
        expect(usePdfExportStore.getState().state).toEqual({ status: "done", result: done() });
        expect(usePdfExportStore.getState().controller).toBeNull();
    });

    it("tells the export what this site has for loading pictures: its workers cannot look", async () => {
        mocks.exportPdf.mockResolvedValue(done());
        for (const [status, relayUrl] of [["unavailable", null], ["available", "/api/relay?url="]] as const) {
            setServerStatusForTests(status);
            await startPdfExport([front]);
            expect(mocks.exportPdf.mock.lastCall![0]).toMatchObject({ apiBase: "", serverAvailable: status === "available", relayUrl });
        }
        setServerStatusForTests("checking");
    });

    it("says which line a publisher asks for found no room in the margin, once the file is there", async () => {
        const messages = () => useToastStore.getState().toasts.map((toast) => toast.message);
        useToastStore.setState({ toasts: [] });
        mocks.exportPdf.mockResolvedValueOnce(done());
        await startPdfExport([front]);
        mocks.exportPdf.mockResolvedValueOnce(done({ status: "cancelled", mentionsLeftOut: ["Card pictures (c) Lantern Tide"] }));
        await startPdfExport([front]);
        expect(messages()).toEqual([]);
        mocks.exportPdf.mockResolvedValueOnce(done({ mentionsLeftOut: ["Card pictures (c) Lantern Tide"] }));
        await startPdfExport([front]);
        expect(messages()).toEqual(["There was no room in the page margin for “Card pictures (c) Lantern Tide”, so it was left out."]);
    });

    it("cancel reaches the export through its signal", async () => {
        mocks.exportPdf.mockImplementation(async (req) => {
            usePdfExportStore.getState().cancel();
            expect(req.signal?.aborted).toBe(true);
            return done({ status: "cancelled" });
        });
        await startPdfExport([front]);
        expect(usePdfExportStore.getState().state).toEqual({ status: "cancelled" });
    });

    it("shows a failure with its message", async () => {
        mocks.exportPdf.mockRejectedValue(new Error("Choose a lower resolution and try again."));
        vi.spyOn(console, "error").mockImplementation(() => { /* expected */ });
        await startPdfExport([front]);
        expect(usePdfExportStore.getState().state).toEqual({ status: "failed", message: "Choose a lower resolution and try again." });
    });

    it("has the message of a missing part shown, and no failure of its own, when a part of the app does not load", async () => {
        mocks.exportPdf.mockRejectedValue(new TypeError("Failed to fetch dynamically imported module: https://deckcut.example/assets/exportPdf-abc.js"));
        vi.spyOn(console, "error").mockImplementation(() => { /* expected */ });
        await startPdfExport([front]);
        expect(usePdfExportStore.getState().state).toEqual({ status: "idle" });
        expect(useMissingPartStore.getState().shown).toBe(true);
        useMissingPartStore.getState().close();
    });

    it("does nothing when the save dialog is closed, and streams to the picked file otherwise", async () => {
        const picker = vi.fn(async () => { throw new DOMException("closed", "AbortError"); });
        (window as unknown as { showSaveFilePicker: unknown }).showSaveFilePicker = picker;
        await startPdfExport([front]);
        expect(mocks.exportPdf).not.toHaveBeenCalled();
        expect(usePdfExportStore.getState().state.status).toBe("idle");

        picker.mockImplementation(async () => ({ name: "deck.pdf", createWritable: vi.fn() }) as never);
        mocks.exportPdf.mockResolvedValue(done());
        await startPdfExport([front]);
        expect(mocks.exportPdf.mock.calls[0][0].output.kind).toBe("file");
    });

    it("ignores a second start while one is running", async () => {
        usePdfExportStore.setState({ state: { status: "running", progress: null, startedAt: Date.now() } });
        await startPdfExport([front]);
        expect(mocks.exportPdf).not.toHaveBeenCalled();
    });
});

describe("adjustments rendered ahead", () => {
    const card: CardOption = { ...front, linkedBackId: undefined, overrides: { sharpness: 2 } };
    const picture = (content: string) => new NodeBlob([content]) as unknown as Blob;
    const prepared = async (exportBlob: Blob) => { await db.images.put({ id: "img-f1", refCount: 1, exportBlob, exportDpi: 600, exportBleedWidth: 1 }); };
    const taken = async () => {
        await startPdfExport([card]);
        return mocks.exportPdf.mock.lastCall![0].effectBlobFor!(card);
    };
    let process: MockInstance<ReturnType<typeof getEffectProcessor>["process"]>;

    beforeEach(async () => {
        vi.clearAllMocks();
        mocks.exportPdf.mockResolvedValue(done());
        usePdfExportStore.setState({ state: { status: "idle" }, controller: null });
        useSettingsStore.setState({ exportMode: "fronts", twoSidedPrinting: false, dpi: 600 });
        await Promise.all([db.cards.clear(), db.images.clear(), db.effectCache.clear()]);
        process = vi.spyOn(getEffectProcessor(), "process").mockImplementation(async () => picture("adjusted"));
    });
    afterEach(() => process.mockRestore());

    it("are taken for the picture they were rendered from", async () => {
        await prepared(picture("as prepared"));
        await preRenderEffect(card, picture("as prepared"));
        expect(await taken()).toBeDefined();
    });

    it("are not taken once the picture is prepared differently, as with another crop of the same size in pixels", async () => {
        await preRenderEffect(card, picture("as prepared"));
        await prepared(picture("as prepared with another crop"));
        expect(await taken()).toBeUndefined();
    });

    it("are not taken from an entry that does not say what it was rendered from: it may be darkened", async () => {
        await prepared(picture("as prepared"));
        await preRenderEffect(card, picture("as prepared"));
        const [key] = await db.effectCache.toCollection().primaryKeys();
        await db.effectCache.clear();
        await db.effectCache.put({ key: `img-f1:600:${key.split(":").at(-1)}`, blob: picture("darkened"), size: 8, cachedAt: 1 });
        expect(await taken()).toBeUndefined();
    });

    it("are not taken with the holo effect once the card disables it for export", async () => {
        const holo = { sharpness: 2, holoEffect: "stars" } as const;
        await prepared(picture("as prepared"));
        await preRenderEffect({ ...card, overrides: { ...holo, holoExportMode: "none" } }, picture("as prepared"));
        expect(process.mock.calls[0][1]).toMatchObject({ holoEffect: "none", sharpness: 2 });

        const key = (overrides: NonNullable<CardOption["overrides"]>) => computeCacheKey("img-f1", overrides, 600, 11);
        expect(key({ ...holo, holoExportMode: "none" })).not.toBe(key(holo));
        // The key follows what is rendered, so an entry rendered with the effect has another one
        expect(key({ ...holo, holoExportMode: "none" })).toBe(key({ sharpness: 2, holoExportMode: "none" }));
    });

    it("sharpen as far around each point as the export and the page do", async () => {
        await preRenderEffect(card, picture("as prepared"));
        expect(process.mock.calls[0][1]).toMatchObject({ sharpness: 2, dpi: 600 });
    });
});

describe("remembering what the device reached", () => {
    beforeEach(async () => {
        vi.clearAllMocks();
        localStorage.clear();
        usePdfExportStore.setState({ state: { status: "idle" }, controller: null });
        useSettingsStore.setState({ exportMode: "fronts", dpi: 4400 });
        await db.cards.clear();
    });

    it("keeps the lowest resolution any card came out at", async () => {
        mocks.exportPdf.mockResolvedValue(done({ dpi: 4400, reduced: [{ name: "a", dpi: 2400, count: 1 }, { name: "b", dpi: 3600, count: 1 }] }));
        await startPdfExport([{ ...front, linkedBackId: undefined }]);
        expect(knownReach(4400, "")).toBe(2400);
        mocks.exportPdf.mockResolvedValue(done({ dpi: 4400 }));
        await startPdfExport([{ ...front, linkedBackId: undefined }]);
        expect(knownReach(4400, "")).toBe(4400);
    });
});

describe("exportFileBaseName", () => {
    it("keeps the established names", () => {
        const d = new Date("2026-12-07T10:00:00Z");
        expect(exportFileBaseName("fronts", d)).toBe("deckcut_2026-12-07_fronts");
        expect(exportFileBaseName("visible_faces", d)).toBe("deckcut_2026-12-07_visible_faces");
        expect(exportFileBaseName("duplex", d)).toBe("deckcut_2026-12-07_two-sided");
        expect(exportFileBaseName("duplex", d, "manual")).toBe("deckcut_2026-12-07");
    });
});

describe("two-sided export with a printer profile", () => {
    const READ = { A: [1.5, -1.0], B: [2.0, -0.5], C: [1.0, -1.5] } as const;
    async function profile(widthMm: number, heightMm: number, manual = false) {
        const draft = createDraftProfile({
            widthMm, heightMm,
            duplex: manual ? { mode: "manual", manual: { feed: "rear", backOrder: "reverse" } } : { mode: "automatic", flip: "short" },
        });
        const p = finishSetup(withReadings(draft, { A: [...READ.A], B: [...READ.B], C: [...READ.C] }), "Laser");
        await db.printerProfiles.put(p);
        usePrinterProfilesStore.setState({ profiles: [], loaded: false });
        return p;
    }

    beforeEach(async () => {
        vi.clearAllMocks();
        usePdfExportStore.setState({ state: { status: "idle" }, controller: null });
        await db.printerProfiles.clear();
        await db.cards.clear();
        await db.cardbacks.clear();
        await db.cardbacks.put({ id: "cardback_builtin_mtg", originalBlob: new Blob(["x"]), displayName: "Magic", hasBuiltInBleed: false });
        useSettingsStore.setState({
            twoSidedPrinting: true, exportMode: "fronts", pageWidth: 210, pageHeight: 297, pageSizeUnit: "mm",
            twoSidedBacks: "own", twoSidedBackGuides: "hide", defaultCardbackId: "cardback_builtin_mtg",
        });
        mocks.exportPdf.mockResolvedValue(done());
    });
    afterEach(() => {
        delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker;
        useSettingsStore.setState({ twoSidedPrinting: false, twoSidedProfileId: null, twoSidedProfileCopy: null, pageWidth: 8.5, pageHeight: 11, pageSizeUnit: "in" });
    });

    it("cut guides on fronts, both sides or backs only", async () => {
        const cases = [["hide", false, true], ["show", true, true], ["only", true, false]] as const;
        for (const [value, backGuides, frontGuides] of cases) {
            mocks.exportPdf.mockClear();
            useSettingsStore.setState({ twoSidedBackGuides: value });
            await startPdfExport([front]);
            expect(mocks.exportPdf.mock.calls[0][0].twoSided).toMatchObject({ backGuides, frontGuides });
        }
        useSettingsStore.setState({ twoSidedBackGuides: "hide" });
    });

    it("applies the profile's correction when it was measured on the project's page", async () => {
        const p = await profile(210, 297);
        useSettingsStore.setState({ twoSidedProfileId: p.id, twoSidedBacks: "same", twoSidedBackGuides: "show" });
        await startPdfExport([front]);
        const req = mocks.exportPdf.mock.calls[0][0];
        expect(req.twoSided).toMatchObject({ mode: "automatic", flip: "short", correction: p.correction, backs: "same", backGuides: true });
        expect(req.twoSided).not.toHaveProperty("backExtraBleedMm");
        expect(req.twoSided?.sameBack).toMatchObject({ imageId: "cardback_builtin_mtg", name: "Magic" });
        expect(req.imageFor("cardback_builtin_mtg")).toBeDefined();
        expect(req.twoSidedInfo).toMatchObject({ profile: { id: p.id, name: "Laser", status: "measured" }, correctionSkipped: null });
    });

    it("prints without correction, and says why, on another page size or orientation", async () => {
        const p = await profile(210, 297);
        useSettingsStore.setState({ twoSidedProfileId: p.id, pageWidth: 297, pageHeight: 210 });
        await startPdfExport([front]);
        const req = mocks.exportPdf.mock.calls[0][0];
        expect(req.twoSided?.correction).toBeNull();
        expect(req.twoSidedInfo?.correctionSkipped).toBe("paper-mismatch");
    });

    it("uses the default profile of the paper when the project has none", async () => {
        const p = await profile(210, 297);
        await db.printerProfiles.put({ ...p, defaultFor: ["A4"] });
        useSettingsStore.setState({ twoSidedProfileId: null });
        await startPdfExport([front]);
        expect(mocks.exportPdf.mock.calls[0][0].twoSidedInfo?.profile?.id).toBe(p.id);
    });

    it("manual two-sided asks for a folder and makes -fronts and -backs files", async () => {
        const p = await profile(210, 297, true);
        useSettingsStore.setState({ twoSidedProfileId: p.id });
        const dir = { name: "Prints", getFileHandle: vi.fn() };
        (window as unknown as { showDirectoryPicker: unknown }).showDirectoryPicker = vi.fn(async () => dir);
        await startPdfExport([front]);
        const req = mocks.exportPdf.mock.calls[0][0];
        expect(req.output.kind).toBe("folder");
        expect(req.fileBaseName).toMatch(/^deckcut_\d{4}-\d{2}-\d{2}$/);
        expect(req.twoSided).toMatchObject({ mode: "manual", flip: "long", backOrder: "reverse" });
        expect(req.twoSidedInfo?.manualFeed).toBe("rear");
    });

    it("manual two-sided without a folder picker downloads both files", async () => {
        const p = await profile(210, 297, true);
        useSettingsStore.setState({ twoSidedProfileId: p.id });
        await startPdfExport([front]);
        expect(mocks.exportPdf.mock.calls[0][0].output.kind).toBe("download");
    });
});
