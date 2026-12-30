import { describe, it, expect, beforeEach } from "vitest";
import { PDFDocument, PDFDict, PDFName, PDFRef, decodePDFRawStream, type PDFRawStream } from "pdf-lib";
import { addIdentityForTests } from "@/games/descriptions";
import { inventedIdentity } from "@/games/invented/description.testutil";
import type { CardOption } from "../../../../shared/types";
import type { WorkerPdfSettings } from "../serializeSettingsForWorker";
import { MissingPartError } from "../missingPart";
import { exportPdf, planFaces, PdfExportError, type PdfExportProgress, type PdfExportRequest } from "./exportPdf";
import { downloadOutput } from "./pdfOutput";
import { FakeRenderWorker, createFakeWorker } from "./testWorker";

const settings: WorkerPdfSettings = {
    cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5, bleedEdge: true, bleedEdgeWidthMm: 1,
    sourceSettings: { withBleedTargetMode: "global", withBleedTargetAmount: 3.175, noBleedTargetMode: "global", noBleedTargetAmount: 1 },
    withBleedSourceAmount: 3.175, darkenMode: "none", darkenThreshold: 30, darkenContrast: 2, darkenEdgeWidth: 0.1,
    darkenAmount: 1, darkenBrightness: -50, darkenAutoDetect: true, darkenApplyToScryfall: true, darkenApplyToMpc: false,
    darkenApplyToUploads: false, darkenApplyToCardbacks: false, dpi: 300,
    pageWidth: 8.5, pageHeight: 11, pageSizeUnit: "in", columns: 3, rows: 3, cardSpacingMm: 0, cardPositionX: 0, cardPositionY: 0,
    useCustomBackOffset: false, cardBackPositionX: 0, cardBackPositionY: 0, perCardBackOffsets: {},
    guideColor: "#39FF14", guideWidthCssPx: 1, cutLineStyle: "full", perCardGuideStyle: "corners", guidePlacement: "outside",
    cutGuideLengthMm: 6.25, registrationMarks: "none", registrationMarksPortrait: false,
};

const card = (id: string, imageId = `img-${id}`, extra: Partial<CardOption> = {}): CardOption =>
    ({ uuid: id, name: `Card ${id}`, order: 0, isUserUpload: false, imageId, ...extra });

interface Run { files: Array<{ name: string; blob: Blob }>; progress: PdfExportProgress[] }

function request(fronts: CardOption[], extra: Partial<PdfExportRequest> = {}, run: Run = { files: [], progress: [] }): PdfExportRequest {
    return {
        mode: "fronts",
        cards: { fronts, backOf: () => undefined, isFlipped: () => false },
        imageFor: (id) => (id.startsWith("missing") ? undefined : { originalBlob: new Blob(["x"]) }),
        settings,
        quality: "high",
        output: downloadOutput((blob, name) => run.files.push({ name, blob })),
        fileBaseName: "deckcut_test",
        apiBase: "",
        serverAvailable: false,
        createWorker: createFakeWorker,
        concurrency: 2,
        onProgress: (p) => run.progress.push(p),
        ...extra,
    };
}

async function load(blob: Blob): Promise<PDFDocument> {
    return PDFDocument.load(new Uint8Array(await blob.arrayBuffer()), { updateMetadata: false });
}

/** The lines of text on a file's first page, in order. */
async function textOf(blob: Blob): Promise<string[]> {
    const stream = (await load(blob)).getPage(0).node.Contents() as PDFRawStream;
    const content = new TextDecoder("latin1").decode(decodePDFRawStream(stream).decode());
    return [...content.matchAll(/ Tm \((.*)\) Tj/g)].map(([, text]) => text);
}

function xobjectRefs(doc: PDFDocument, page: number): PDFRef[] {
    const xo = doc.getPage(page).node.Resources()!.lookupMaybe(PDFName.of("XObject"), PDFDict);
    return xo ? xo.values().map((v) => v as PDFRef) : [];
}

describe("planFaces", () => {
    it("hands every face what this site has for loading its picture", () => {
        const faceSettings = (extra: Partial<PdfExportRequest>) => [...planFaces(request([card("a")], extra)).faces.values()][0].job.settings;
        expect(faceSettings({})).toMatchObject({ apiBase: "", serverAvailable: false, relayUrl: null });
        expect(faceSettings({ relayUrl: "https://relay.example/?url=" }).relayUrl).toBe("https://relay.example/?url=");
    });
});

describe("exportPdf", () => {
    beforeEach(() => FakeRenderWorker.reset());

    it("prints the line a publisher asks for on the sheets with its cards, and says when it found no room", async () => {
        const remove = addIdentityForTests(inventedIdentity);
        try {
            const run: Run = { files: [], progress: [] };
            const cards = [card("a", undefined, { game: inventedIdentity.id })];
            const result = await exportPdf(request(cards, {}, run));
            expect("mentionsLeftOut" in result).toBe(false);
            const stream = (await load(run.files[0].blob)).getPage(0).node.Contents() as PDFRawStream;
            const content = new TextDecoder("latin1").decode(decodePDFRawStream(stream).decode());
            expect(content.match(/Card pictures \\\(c\\\) Lantern Tide/g)).toHaveLength(1);

            const full = { ...settings, pageWidth: 63, pageHeight: 88, pageSizeUnit: "mm" as const, columns: 1, rows: 1, bleedEdge: false };
            expect((await exportPdf(request(cards, { settings: full }))).mentionsLeftOut).toEqual(["Card pictures (c) Lantern Tide"]);
        } finally {
            remove();
        }
    });

    it("writes one image per distinct face and places it wherever it repeats", async () => {
        const run: Run = { files: [], progress: [] };
        const cards = [
            ...Array.from({ length: 8 }, (_, i) => card(`u${i}`)),
            ...Array.from({ length: 5 }, (_, i) => card(`swamp${i}`, "img-swamp")),
        ];
        const result = await exportPdf(request(cards, {}, run));
        expect(result.status).toBe("done");
        expect(result.pages).toBe(2);
        expect(result.cards).toBe(13);
        expect(result.uniqueImages).toBe(9);
        expect(result.skipped).toEqual([]);
        expect(run.files.map((f) => f.name)).toEqual(["deckcut_test.pdf"]);
        expect(result.files[0].bytes).toBe(run.files[0].blob.size);

        const doc = await load(run.files[0].blob);
        expect(doc.getPageCount()).toBe(2);
        const all = [...xobjectRefs(doc, 0), ...xobjectRefs(doc, 1)].map((r) => r.objectNumber);
        expect(new Set(all).size).toBe(9);
        // The swamp appears on both pages as the same object
        const p0 = new Set(xobjectRefs(doc, 0).map((r) => r.objectNumber));
        expect(xobjectRefs(doc, 1).some((r) => p0.has(r.objectNumber))).toBe(true);
        // Each distinct face was rendered once
        expect(FakeRenderWorker.attempts.get("img-swamp")).toBe(1);

        const last = run.progress[run.progress.length - 1];
        expect(last.cardsDone).toBe(13);
        expect(last.pagesWritten).toBe(2);
        expect(run.progress.map((p) => p.phase).filter((p, i, a) => a.indexOf(p) === i)).toEqual(["preparing", "rendering", "writing", "saving"]);
        expect(run.progress.map((p) => p.cardsDone)).toEqual([...run.progress.map((p) => p.cardsDone)].sort((a, b) => a - b));
        // The bar moves within cards (the fake worker reports half way), never backwards
        const fractions = run.progress.map((p) => p.fraction);
        expect(fractions).toEqual([...fractions].sort((a, b) => a - b));
        expect(fractions.some((f) => f > 0 && f < 1 / 9)).toBe(true);
        expect(last.fraction).toBeGreaterThanOrEqual(0.97);
        expect(result.reduced).toEqual([]);
        expect(result.dpi).toBe(300);
        expect(result.stats.pixels).toBe(9 * 4 * 6);
        expect(result.stats.imageBytes).toBe(9 * 5);
    });

    it("puts a visible placeholder for a card without an image and lists it", async () => {
        const run: Run = { files: [], progress: [] };
        const result = await exportPdf(request([card("a"), card("b", "missing-1")], {}, run));
        expect(result.status).toBe("done");
        expect(result.skipped).toEqual([{ name: "Card b", reason: "The picture could not be loaded", count: 1 }]);
        const doc = await load(run.files[0].blob);
        const fonts = doc.getPage(0).node.Resources()!.lookupMaybe(PDFName.of("Font"), PDFDict);
        expect(fonts?.has(PDFName.of("F1"))).toBe(true);
    });

    it("says of each card without a picture what the page says of it, in its place on the sheet too", async () => {
        FakeRenderWorker.reset((job) => (job.card.imageId === "img-gone" ? "source-error" : job.card.imageId === "img-broken" ? "error" : "ok"));
        const without = (name: string, more: Partial<CardOption>): CardOption => ({ ...card(name), imageId: undefined, ...more });
        const run: Run = { files: [], progress: [] };
        const result = await exportPdf(request([
            card("a"), card("gone"), card("broken"),
            without("choose", { awaitsChoice: true, lookupError: "3 cards have this name" }),
            without("nobody", { lookupError: "Card not found at Lantern Tide." }),
            without("unreached", { lookupError: "Could not reach Lantern Tide. Check your connection." }),
            without("coming", {}),
        ], {}, run));
        expect(result.skipped).toEqual([
            { name: "Card gone", reason: "The image server answered 404", count: 1 },
            { name: "Card broken", reason: "boom", count: 1 },
            { name: "Card choose", reason: "Waiting for your choice", count: 1 },
            { name: "Card nobody", reason: "Not found", count: 1 },
            { name: "Card unreached", reason: "Could not reach Lantern Tide. Check your connection.", count: 1 },
            { name: "Card coming", reason: "No picture yet", count: 1 },
        ]);
        // (long sentences are over more than one line)
        const printed = (await textOf(run.files[0].blob)).join(" ");
        for (const words of ["The picture could not be loaded Card gone", "The card could not be rendered Card broken", "Waiting for your choice Card choose", "Not found Card nobody", "Could not reach Lantern Tide. Check your connection. Card unreached", "No picture yet Card coming"]) {
            expect(printed).toContain(words);
        }
    });

    it("retries a failed image once, then skips it without failing the export", async () => {
        FakeRenderWorker.reset((job) => (job.card.imageId === "img-bad" ? "source-error" : "ok"));
        const run: Run = { files: [], progress: [] };
        const result = await exportPdf(request([card("bad"), card("good"), card("bad2", "img-bad")], {}, run));
        expect(result.status).toBe("done");
        expect(FakeRenderWorker.attempts.get("img-bad")).toBe(2);
        expect(result.skipped).toEqual([
            { name: "Card bad", reason: "The image server answered 404", count: 1 },
            { name: "Card bad2", reason: "The image server answered 404", count: 1 },
        ]);
        expect((await load(run.files[0].blob)).getPageCount()).toBe(1);
    });

    it("stops with a clear message when every render runs out of memory", async () => {
        FakeRenderWorker.reset(() => "crash");
        const run: Run = { files: [], progress: [] };
        await expect(exportPdf(request([card("a"), card("b"), card("c")], {}, run))).rejects.toBeInstanceOf(PdfExportError);
        expect(run.files).toEqual([]);
        expect(FakeRenderWorker.created.every((w) => w.terminated)).toBe(true);
    });

    it("says that a part of the app is missing, not that memory ran out, when the workers' file does not load", async () => {
        FakeRenderWorker.reset(() => "no-file");
        const run: Run = { files: [], progress: [] };
        await expect(exportPdf(request([card("a"), card("b")], {}, run))).rejects.toBeInstanceOf(MissingPartError);
        expect(run.files).toEqual([]);
        expect(FakeRenderWorker.created.every((w) => w.terminated)).toBe(true);
    });

    it("lists cards the device rendered at a lower resolution, and keeps them in the PDF", async () => {
        FakeRenderWorker.reset((job) => (job.card.imageId === "img-big" ? "reduced" : "ok"));
        const run: Run = { files: [], progress: [] };
        const cards = [card("a"), card("big"), card("big2", "img-big")];
        const result = await exportPdf(request(cards, { settings: { ...settings, dpi: 4400 } }, run));
        expect(result.status).toBe("done");
        expect(result.skipped).toEqual([]);
        expect(result.reduced).toEqual([
            { name: "Card big", dpi: 2200, count: 1 },
            { name: "Card big2", dpi: 2200, count: 1 },
        ]);
        const doc = await load(run.files[0].blob);
        expect(xobjectRefs(doc, 0)).toHaveLength(2);
    });

    it("stops instead of writing a PDF of placeholders when no card renders at all", async () => {
        FakeRenderWorker.reset(() => "error");
        const failure = await exportPdf(request([card("a"), card("b")])).catch((e) => e);
        expect(failure).toBeInstanceOf(PdfExportError);
        expect(failure.message).toMatch(/could not be rendered at 300 DPI/);
    });

    it("keeps going when only some cards fail to render", async () => {
        FakeRenderWorker.reset((job) => (job.card.imageId === "img-x" ? "error" : "ok"));
        const run: Run = { files: [], progress: [] };
        const result = await exportPdf(request([card("a"), card("b"), card("x")], {}, run));
        expect(result.status).toBe("done");
        expect(result.skipped).toEqual([{ name: "Card x", reason: "boom", count: 1 }]);
    });

    it("cancels at once, stops the workers and keeps no file", async () => {
        FakeRenderWorker.reset(() => "silent");
        const run: Run = { files: [], progress: [] };
        const controller = new AbortController();
        const pending = exportPdf(request(Array.from({ length: 9 }, (_, i) => card(`c${i}`)), { signal: controller.signal }, run));
        await new Promise((r) => setTimeout(r, 20));
        controller.abort();
        const result = await pending;
        expect(result.status).toBe("cancelled");
        expect(run.files).toEqual([]);
        expect(FakeRenderWorker.created.length).toBeGreaterThan(0);
        expect(FakeRenderWorker.created.every((w) => w.terminated)).toBe(true);
    });

    it("reports a stalled export", async () => {
        FakeRenderWorker.reset(() => "silent");
        await expect(exportPdf(request([card("a")], { stallMs: 50 }))).rejects.toThrow(/stopped making progress/);
    }, 10_000);

    it("continues in numbered files past the split size, each one complete", async () => {
        const run: Run = { files: [], progress: [] };
        const cards = Array.from({ length: 20 }, (_, i) => card(`p${i}`, i % 2 ? "img-shared" : `img-${i}`));
        const result = await exportPdf(request(cards, { output: downloadOutput((blob, name) => run.files.push({ name, blob }), 1) }, run));
        expect(result.pages).toBe(3);
        expect(run.files.map((f) => f.name)).toEqual(["deckcut_test_part1.pdf", "deckcut_test_part2.pdf", "deckcut_test_part3.pdf"]);
        for (const f of run.files) {
            const doc = await load(f.blob);
            expect(doc.getPageCount()).toBe(1);
            expect(xobjectRefs(doc, 0).length).toBeGreaterThan(0);
        }
        // The shared face is rendered again for each file that needs it
        expect(FakeRenderWorker.attempts.get("img-shared")).toBe(3);
    });

    it("two-sided automatic: one file, each front followed by its mirrored back", async () => {
        const run: Run = { files: [], progress: [] };
        const fronts = Array.from({ length: 13 }, (_, i) => card(`f${i}`, `img-f${i}`, { linkedBackId: `b${i}` }));
        const backs = new Map(fronts.map((f, i) => [`b${i}`, card(`b${i}`, `img-b${i}`, { linkedFrontId: f.uuid })]));
        const cards = { fronts, backOf: (f: CardOption) => backs.get(f.linkedBackId!), isFlipped: () => false };
        const result = await exportPdf(request(fronts, { mode: "duplex", cards }, run));
        expect(result.pages).toBe(4);
        expect(result.cards).toBe(26);
        expect(run.files.map((f) => f.name)).toEqual(["deckcut_test.pdf"]);
        expect(result.twoSided).toMatchObject({
            mode: "automatic", flip: "long", mirror: "x", sheets: 2, correction: null, correctionSkipped: "no-profile",
            documents: [{ role: "both", files: ["deckcut_test.pdf"] }],
        });
        const plan = planFaces(request(fronts, { mode: "duplex", cards })).plan;
        expect(plan.pages.map((p) => p.side)).toEqual(["front", "back", "front", "back"]);
        // The first row's backs are right to left; the last sheet's lone back is on the right
        expect(plan.pages[1].slots.slice(0, 3).map((s) => [s.card.uuid, s.col])).toEqual([["b0", 2], ["b1", 1], ["b2", 0]]);
        expect(plan.pages[3].slots[3]).toMatchObject({ col: 2, row: 1 });
        expect((await load(run.files[0].blob)).getPageCount()).toBe(4);
    });

    it("two-sided manual: a fronts file and a backs file, sheet numbers on every page, backs in reverse when asked", async () => {
        const run: Run = { files: [], progress: [] };
        const fronts = Array.from({ length: 10 }, (_, i) => card(`f${i}`));
        const twoSided = { mode: "manual" as const, flip: "long" as const, backOrder: "reverse" as const, correction: null, backs: "blank" as const, backGuides: false };
        const result = await exportPdf(request(fronts, { mode: "duplex", twoSided, fileBaseName: "deckcut_2026-12-08" }, run));
        expect(run.files.map((f) => f.name)).toEqual(["deckcut_2026-12-08-fronts.pdf", "deckcut_2026-12-08-backs.pdf"]);
        expect(result.twoSided?.documents).toEqual([
            { role: "fronts", files: ["deckcut_2026-12-08-fronts.pdf"] },
            { role: "backs", files: ["deckcut_2026-12-08-backs.pdf"] },
        ]);
        expect(result.twoSided?.manualFeed).toBe("front");
        const plan = planFaces(request(fronts, { mode: "duplex", twoSided })).plan;
        expect(plan.pages.map((p) => p.labels?.[0].text)).toEqual([
            "Sheet 1 of 2, front", "Sheet 2 of 2, front", "Sheet 2 of 2, back", "Sheet 1 of 2, back",
        ]);
        // Blank backs print nothing but the label
        expect(plan.pages[2].slots.every((s) => s.blank)).toBe(true);
        const doc = await load(run.files[1].blob);
        expect(doc.getPageCount()).toBe(2);
        const fonts = doc.getPage(0).node.Resources()!.lookupMaybe(PDFName.of("Font"), PDFDict);
        expect(fonts?.has(PDFName.of("F1"))).toBe(true);
    });

    it("refuses two files into one picked file", async () => {
        const fronts = [card("a")];
        const one = { ...downloadOutput(), maxFiles: 1 };
        const twoSided = { mode: "manual" as const, flip: "long" as const, backOrder: "same" as const, correction: null, backs: "own" as const, backGuides: false };
        await expect(exportPdf(request(fronts, { mode: "duplex", twoSided, output: one }))).rejects.toThrow(/makes 2 files/);
    });
});
