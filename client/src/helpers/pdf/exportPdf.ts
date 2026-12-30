/**
 * PDF export: plans the pages, renders each distinct card face once in workers, and streams the
 * document page by page. Memory stays bounded: few renders at once, images dropped with their page.
 */
import type { CardOption } from "../../../../shared/types";
import type { Image } from "@/db";
import type { ClearAreas } from "../clearAreas";
import { MissingPartError } from "../missingPart";
import type { WorkerPdfSettings } from "../serializeSettingsForWorker";
import {
    DEFAULT_TWO_SIDED, toLayoutSettings, cardPixelSize,
    type ExportMode, type ExportSourceCards, type PlannedDocument, type PlannedPage, type PlannedSlot, type PrintPlan,
    type TwoSidedLayout,
} from "./pageLayout";
import { planExportPages } from "./backPages";
import { withSheetMentions } from "./sheetMentions";
import { faceKey, pickFaceImage, type FaceJob, type FaceRenderSettings, type ImageEncoding } from "./cardFace";
import { buildPageContent, pageNeedsFont, PT_PER_MM, type SlotPaint } from "./pageContent";
import type { FlipEdge, MirrorAxis } from "../duplex/geometry";
import type { BackOrder, Correction, ManualFeed, ProfileStatus } from "../duplex/types";
import type { CorrectionSkipped } from "../duplex/profile";
import { PdfWriter, deflate, type PdfImage } from "./pdfWriter";
import { RenderPool, RenderFailure, bytesPerPixelAt, planConcurrency, stallTimeoutMs, type ConcurrencyEnv } from "./renderPool";
import type { PdfOutput, PdfPart } from "./pdfOutput";
import { noPictureStrings, pictureFailureStrings } from "../../components/Games/strings";

export type ImageQuality = "smaller" | "high" | "lossless";

export const IMAGE_QUALITY_ENCODING: Record<ImageQuality, ImageEncoding> = {
    smaller: { kind: "jpeg", quality: 0.9 },
    high: { kind: "jpeg", quality: 0.98 },
    lossless: { kind: "lossless" },
};

export interface PdfExportProgress {
    /** preparing: before the first card; rendering: cards; writing: closing the PDF; saving: handing the file over */
    phase: "preparing" | "rendering" | "writing" | "saving";
    cardsDone: number;
    cardsTotal: number;
    pagesWritten: number;
    pagesTotal: number;
    bytesWritten: number;
    /** Share of the whole export done, 0..1 */
    fraction: number;
}

export interface SkippedCard {
    name: string;
    reason: string;
    /** Printed slots that show a placeholder for it */
    count: number;
}

/** A card exported below the chosen resolution, at the best this device reached. */
export interface ReducedCard {
    name: string;
    dpi: number;
    /** Printed slots that show it */
    count: number;
}

/** Measured during the run, to estimate the next export on this device. */
export interface PdfExportStats {
    /** Output pixels rendered and encoded */
    pixels: number;
    /** Bytes of the encoded card images */
    imageBytes: number;
    /** Wall time spent while cards were rendering */
    renderMs: number;
    concurrency: number;
    /** Cards filtered on the CPU because the GPU could not, and why */
    processorFaces?: number;
    processorReasons?: string[];
}

export interface TwoSidedResult {
    mode: "automatic" | "manual";
    /** The print-dialog flip to use (manual: always long) */
    flip: FlipEdge;
    mirror: MirrorAxis;
    backOrder: BackOrder;
    /** Sheets of paper */
    sheets: number;
    /** automatic: one "both" document; manual: "fronts" then "backs". Each may be split in parts */
    documents: Array<{ role: "both" | "fronts" | "backs"; files: string[] }>;
    correction: Correction | null;
    /** Null when a correction was applied, or when the profile's is zero */
    correctionSkipped: CorrectionSkipped | null;
    profile: TwoSidedProfileInfo | null;
    /** Manual: which tray the pile goes back into */
    manualFeed: ManualFeed | null;
    backs: TwoSidedLayout["backs"];
    backGuides: boolean;
    /** false: the cut guides were printed on the backs only */
    frontGuides: boolean;
}

export interface TwoSidedProfileInfo {
    id: string;
    name: string;
    status: ProfileStatus;
    editedByHand: boolean;
    checkedAt: string | null;
}

export interface PdfExportResult {
    status: "done" | "cancelled";
    files: Array<{ name: string; bytes: number }>;
    pages: number;
    cards: number;
    uniqueImages: number;
    skipped: SkippedCard[];
    reduced: ReducedCard[];
    /** The resolution asked for */
    dpi: number;
    elapsedMs: number;
    stats: PdfExportStats;
    twoSided?: TwoSidedResult;
    /** Lines required by publishers that did not fit in the margin */
    mentionsLeftOut?: readonly string[];
}

/** Stops the whole export, unlike a skipped card. */
export class PdfExportError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "PdfExportError";
    }
}

export interface PdfExportRequest {
    mode: ExportMode;
    cards: ExportSourceCards;
    imageFor: (imageId: string) => Partial<Image> | undefined;
    settings: WorkerPdfSettings;
    quality: ImageQuality;
    output: PdfOutput;
    /** File name without extension, e.g. deckcut_2026-12-07_fronts */
    fileBaseName: string;
    apiBase: string;
    serverAvailable: boolean;
    /** Relay address for the sources that need one (see imageUrl.ts) */
    relayUrl?: string | null;
    signal?: AbortSignal;
    onProgress?: (p: PdfExportProgress) => void;
    /** Cached card editor adjustments at this resolution */
    effectBlobFor?: (card: CardOption) => Blob | undefined;
    createWorker?: () => Worker;
    concurrency?: number;
    env?: ConcurrencyEnv;
    /** Silence (ms) after which the whole export counts as stalled */
    stallMs?: number;
    /** Mode "duplex" without it falls back to twoSidedFromSettings */
    twoSided?: TwoSidedLayout | null;
    /** Echoed in the result */
    twoSidedInfo?: { profile: TwoSidedProfileInfo | null; correctionSkipped: CorrectionSkipped | null; manualFeed: ManualFeed | null };
}

export interface FaceEntry {
    key: string;
    job: FaceJob;
    name: string;
}

export type SlotSource = { kind: "face"; face: FaceEntry } | { kind: "missing"; reason: string };

/** `why` is printed on the placeholder; `reason` is the detailed cause shown in the export result. */
type FaceOutcome = { ok: true; image: PdfImage; dpi: number; clear?: ClearAreas } | { ok: false; reason: string; why: string };

function hasAnySource(img: Partial<Image> | undefined): boolean {
    return !!(img && (img.originalBlob || img.sourceUrl || img.exportBlob || img.exportBlobDarkenAll ||
        img.exportBlobContrastEdges || img.exportBlobContrastFull));
}

/** Same wording as the card on screen. */
function whyWithoutPicture(card: CardOption): string {
    if (card.awaitsChoice) return noPictureStrings.waiting;
    if (card.lookupError) {
        const words = noPictureStrings.lookupError(card.lookupError);
        return words.charAt(0).toUpperCase() + words.slice(1);
    }
    return card.imageId ? pictureFailureStrings.onCard : noPictureStrings.none;
}

export function defaultRenderWorker(): Worker {
    return new Worker(new URL("./cardRender.worker.ts", import.meta.url), { type: "module" });
}

function describeFailure(e: unknown): string {
    if (e instanceof RenderFailure) {
        if (e.kind === "crash") return "Ran out of memory while rendering";
        if (e.kind === "stall") return "Rendering stopped responding";
        return e.message;
    }
    return e instanceof Error ? e.message : String(e);
}

/** Two-sided options without a printer profile: automatic, long edge, no correction. */
export function twoSidedFromSettings(s: WorkerPdfSettings): TwoSidedLayout {
    return {
        ...DEFAULT_TWO_SIDED,
        backs: s.twoSidedBacks ?? "own",
        backGuides: (s.twoSidedBackGuides ?? "hide") !== "hide",
        frontGuides: s.twoSidedBackGuides !== "only",
    };
}

export function planExport(req: Pick<PdfExportRequest, "mode" | "cards" | "settings" | "twoSided">): PrintPlan {
    const layout = toLayoutSettings(req.settings);
    const twoSided = req.twoSided ?? (req.mode === "duplex" ? twoSidedFromSettings(req.settings) : null);
    return withSheetMentions(planExportPages(req.mode, req.cards, layout, twoSided));
}

export interface FacePlan {
    plan: PrintPlan;
    /** Distinct faces in order of first use */
    faces: Map<string, FaceEntry>;
    slotSource: Map<PlannedSlot, SlotSource>;
    cardsTotal: number;
    maxPixels: number;
}

export function planFaces(req: Pick<PdfExportRequest, "mode" | "cards" | "settings" | "imageFor" | "quality" | "effectBlobFor" | "apiBase" | "serverAvailable" | "relayUrl" | "twoSided">): FacePlan {
    const s = req.settings;
    const dpi = s.dpi;
    const plan = planExport(req);
    const encoding = IMAGE_QUALITY_ENCODING[req.quality];
    const faceSettings: FaceRenderSettings = {
        dpi,
        bleedEdge: s.bleedEdge,
        bleedEdgeWidthMm: s.bleedEdgeWidthMm,
        sourceSettings: s.sourceSettings,
        withBleedSourceAmount: s.withBleedSourceAmount,
        darkenMode: s.darkenMode,
        darkenThreshold: s.darkenThreshold,
        darkenContrast: s.darkenContrast,
        darkenEdgeWidth: s.darkenEdgeWidth,
        darkenAmount: s.darkenAmount,
        darkenBrightness: s.darkenBrightness,
        darkenAutoDetect: s.darkenAutoDetect,
        darkenApplyToScryfall: s.darkenApplyToScryfall,
        darkenApplyToMpc: s.darkenApplyToMpc,
        darkenApplyToUploads: s.darkenApplyToUploads,
        darkenApplyToCardbacks: s.darkenApplyToCardbacks,
        bleedFill: s.bleedFill,
        bleedSolidMode: s.bleedSolidMode,
        bleedSolidColor: s.bleedSolidColor,
        keepTransparency: s.keepTransparency,
        resampleFilter: s.resampleFilter,
        cardWidthMm: s.cardWidthMm,
        cardHeightMm: s.cardHeightMm,
        cardCornerRadiusMm: s.cardCornerRadiusMm,
        pictureFit: s.pictureFit,
        apiBase: req.apiBase,
        serverAvailable: req.serverAvailable,
        relayUrl: req.relayUrl ?? null,
    };

    const faces = new Map<string, FaceEntry>();
    const slotSource = new Map<PlannedSlot, SlotSource>();
    let cardsTotal = 0;
    let maxPixels = 0;
    for (const page of plan.pages) {
        for (const slot of page.slots) {
            if (slot.blank) continue;
            cardsTotal++;
            const card = slot.card;
            const img = card.imageId ? req.imageFor(card.imageId) : undefined;
            if (!hasAnySource(img)) {
                slotSource.set(slot, { kind: "missing", reason: whyWithoutPicture(card) });
                continue;
            }
            const size = cardPixelSize(slot.imageBleedMm, dpi, plan.settings);
            const job: FaceJob = {
                card,
                image: pickFaceImage(img),
                effectBlob: req.effectBlobFor?.(card),
                targetBleedMm: slot.imageBleedMm,
                width: size.width,
                height: size.height,
                settings: faceSettings,
                encoding,
            };
            const key = faceKey(job);
            let face = faces.get(key);
            if (!face) {
                face = { key, job, name: card.name };
                faces.set(key, face);
                maxPixels = Math.max(maxPixels, size.width * size.height);
            }
            slotSource.set(slot, { kind: "face", face });
        }
    }
    return { plan, faces, slotSource, cardsTotal, maxPixels };
}

function twoSidedResult(plan: PrintPlan, documents: PlannedDocument[], docFiles: string[][], info: PdfExportRequest["twoSidedInfo"]): TwoSidedResult {
    const t = plan.twoSided!;
    return {
        mode: t.layout.mode,
        flip: t.layout.flip,
        mirror: t.axis,
        backOrder: t.layout.backOrder,
        sheets: t.sheets,
        documents: documents.map((d, i) => ({ role: d.role === "all" ? "both" : d.role, files: docFiles[i] })),
        correction: t.layout.correction,
        correctionSkipped: info?.correctionSkipped ?? (t.layout.correction ? null : "no-profile"),
        profile: info?.profile ?? null,
        manualFeed: t.layout.mode === "manual" ? (info?.manualFeed ?? "front") : null,
        backs: t.layout.backs,
        backGuides: t.layout.backGuides,
        frontGuides: t.layout.frontGuides !== false,
    };
}

export async function exportPdf(req: PdfExportRequest): Promise<PdfExportResult> {
    const started = performance.now();
    const dpi = req.settings.dpi;
    const { plan, faces, slotSource, cardsTotal, maxPixels } = planFaces(req);

    const env: ConcurrencyEnv = req.env ?? {
        deviceMemoryGb: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
        cores: navigator.hardwareConcurrency,
    };
    let lastActivity = performance.now();
    const touch = () => { lastActivity = performance.now(); };
    const pool = new RenderPool({
        concurrency: req.concurrency ?? planConcurrency(maxPixels, env, bytesPerPixelAt(dpi)),
        createWorker: req.createWorker ?? defaultRenderWorker,
        onActivity: touch,
    });

    // Cancel and stall both reject this promise, which every wait races against
    let stop: (e: Error) => void = () => { /* set below */ };
    const stopped = new Promise<never>((_, reject) => { stop = reject; });
    stopped.catch(() => { /* observed through race() */ });
    const onAbort = () => stop(new RenderFailure("cancelled", "Export cancelled"));
    req.signal?.addEventListener("abort", onAbort);
    if (req.signal?.aborted) onAbort();
    const stallLimit = req.stallMs ?? Math.max(120_000, stallTimeoutMs({ width: Math.sqrt(maxPixels), height: Math.sqrt(maxPixels) }) + 30_000);
    const watchdog = setInterval(() => {
        if (performance.now() - lastActivity > stallLimit) {
            stop(new PdfExportError("The export stopped making progress. Try again, or choose a lower resolution."));
        }
    }, 2_000);
    const race = <T>(p: Promise<T>): Promise<T> => Promise.race([p, stopped]);

    // Faces render ahead in first-use order, slightly beyond what the pool runs at once
    const order = [...faces.values()];
    const ahead = pool.concurrency + 2;
    const inFlight = new Map<string, Promise<FaceOutcome>>();
    const startedOnce = new Set<string>();
    let cursor = 0;
    let failures = 0;
    let successes = 0;
    let fatal: Error | null = null;
    // Fraction done of each face still rendering
    const partial = new Map<string, number>();
    let facesFinished = 0;
    let facesToRender = order.length;
    let pixelsRendered = 0;
    let processorFaces = 0;
    const processorReasons = new Set<string>();
    let imageBytes = 0;
    let renderStart = 0;
    let renderEnd = 0;
    let onPartial: () => void = () => { /* set below */ };

    // A bad image is skipped, but when nothing renders at all the resolution is beyond this
    // device: the export stops instead of writing a PDF of placeholders
    const renderFace = async (face: FaceEntry): Promise<FaceOutcome> => {
        let last: unknown;
        if (!renderStart) renderStart = performance.now();
        try {
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                const rendered = await pool.render(face.job, (f) => { partial.set(face.key, f); onPartial(); });
                successes++;
                if (rendered.processor) {
                    processorFaces++;
                    processorReasons.add(rendered.processor);
                }
                pixelsRendered += rendered.image.width * rendered.image.height;
                imageBytes += rendered.image.color.data.byteLength + (rendered.image.alpha?.data.byteLength ?? 0);
                return { ok: true, image: rendered.image, dpi: rendered.dpi, clear: rendered.clear };
            } catch (e) {
                if (e instanceof RenderFailure && e.kind === "cancelled") throw e;
                if (e instanceof RenderFailure && e.kind === "missing") {
                    fatal = new MissingPartError();
                    throw fatal;
                }
                last = e;
                if (!(e instanceof RenderFailure && e.kind === "source")) {
                    failures++;
                    if (successes === 0 && failures >= Math.min(3, faces.size * 2)) {
                        const memory = e instanceof RenderFailure && (e.kind === "crash" || e.kind === "stall");
                        fatal = new PdfExportError(memory
                            ? `This device ran out of memory rendering cards at ${dpi} DPI. Choose a lower resolution and try again.`
                            : `Cards could not be rendered at ${dpi} DPI on this device (${describeFailure(e)}). Choose a lower resolution and try again.`);
                        throw fatal;
                    }
                }
            }
        }
        const isSource = last instanceof RenderFailure && last.kind === "source";
        return { ok: false, reason: describeFailure(last), why: isSource ? pictureFailureStrings.onCard : noPictureStrings.notRendered };
        } finally {
            partial.delete(face.key);
            facesFinished++;
            renderEnd = performance.now();
            onPartial();
        }
    };
    const start = (face: FaceEntry) => {
        startedOnce.add(face.key);
        const p = renderFace(face);
        p.catch(() => { /* handled by the consumer */ });
        inFlight.set(face.key, p);
    };
    const topUp = () => {
        while (inFlight.size < ahead && cursor < order.length) {
            const face = order[cursor++];
            if (!startedOnce.has(face.key)) start(face);
        }
    };
    const take = async (face: FaceEntry): Promise<FaceOutcome> => {
        if (!inFlight.has(face.key)) {
            // Each part is self-contained, so a face is rendered again for a new file
            if (startedOnce.has(face.key)) facesToRender++;
            start(face);
        }
        topUp();
        try {
            return await race(inFlight.get(face.key)!);
        } finally {
            inFlight.delete(face.key);
            topUp();
        }
    };

    const progress: PdfExportProgress = {
        phase: "preparing", cardsDone: 0, cardsTotal, pagesWritten: 0, pagesTotal: plan.pages.length, bytesWritten: 0, fraction: 0,
    };
    let bytesBefore = 0;
    let currentWriter: PdfWriter | undefined;
    const RENDER_SHARE = 0.97;
    const renderFraction = () => {
        if (facesToRender === 0) return progress.pagesWritten / Math.max(1, plan.pages.length);
        let inFlightShare = 0;
        for (const f of partial.values()) inFlightShare += f;
        return Math.min(1, (facesFinished + inFlightShare) / facesToRender);
    };
    const report = (phase: PdfExportProgress["phase"], writer?: PdfWriter) => {
        progress.phase = phase;
        if (writer) currentWriter = writer;
        progress.bytesWritten = bytesBefore + (writer?.bytesWritten ?? 0);
        progress.fraction = phase === "preparing" ? 0
            : phase === "rendering" ? renderFraction() * RENDER_SHARE
                : phase === "writing" ? RENDER_SHARE : 0.99;
        req.onProgress?.({ ...progress });
    };
    onPartial = () => { if (progress.phase === "rendering") report("rendering", currentWriter); };
    report("preparing");

    const files: Array<{ name: string; bytes: number }> = [];
    const skipped = new Map<string, SkippedCard>();
    const failed = new Map<string, { reason: string; why: string }>();
    // Face key to the lower resolution it was rendered at
    const reducedFaces = new Map<string, number>();
    const clearFaces = new Map<string, ClearAreas>();
    const reduced = new Map<string, ReducedCard>();
    const noteReduced = (name: string, at: number) => {
        const k = `${name} ${at}`;
        const entry = reduced.get(k) ?? { name: name || "Unnamed card", dpi: at, count: 0 };
        entry.count++;
        reduced.set(k, entry);
    };
    const skip = (name: string, reason: string) => {
        const k = `${name}\u0000${reason}`;
        const entry = skipped.get(k) ?? { name: name || "Unnamed card", reason, count: 0 };
        entry.count++;
        skipped.set(k, entry);
    };
    const encoder = new TextEncoder();
    let part: PdfPart | null = null;
    const documents: PlannedDocument[] = plan.documents ?? [{ role: "all", suffix: "", pages: plan.pages }];
    const docFiles: string[][] = documents.map(() => []);

    try {
        if (documents.length > (req.output.maxFiles ?? Infinity)) {
            throw new PdfExportError(`This export makes ${documents.length} files; choose a folder or download them.`);
        }
        if (req.signal?.aborted) throw new RenderFailure("cancelled", "Export cancelled");
        let fileCount = 0;
        for (let d = 0; d < documents.length; d++) {
            const doc = documents[d];
            const base = `${req.fileBaseName}${doc.suffix}`;
            const lastDoc = d === documents.length - 1;
            let multiPart = false;
            const fileName = (n: number) => `${base}${multiPart ? `_part${n}` : ""}.pdf`;
            part = await req.output.openPart(fileCount++, fileName(1));
            let writer = new PdfWriter(part, { title: base });
            let written = new Map<string, number>();
            let partIndex = 0;
            report("rendering", writer);

            for (let p = 0; p < doc.pages.length; p++) {
                const page: PlannedPage = doc.pages[p];
                const images = new Map<string, number>();
                const paints = new Map<PlannedSlot, SlotPaint>();
                let placeholder = false;
                for (const slot of page.slots) {
                    if (slot.blank) continue;
                    const source = slotSource.get(slot)!;
                    if (source.kind === "missing") {
                        paints.set(slot, { kind: "placeholder", label: slot.card.name, why: source.reason });
                        skip(slot.card.name, source.reason);
                        placeholder = true;
                    } else {
                        const face = source.face;
                        let obj = written.get(face.key);
                        if (obj === undefined && !failed.has(face.key)) {
                            const outcome = await take(face);
                            if (fatal) throw fatal;
                            if (outcome.ok) {
                                obj = await race(writer.addImage(outcome.image));
                                written.set(face.key, obj);
                                if (outcome.dpi < dpi) reducedFaces.set(face.key, outcome.dpi);
                                if (outcome.clear) clearFaces.set(face.key, outcome.clear);
                            } else {
                                failed.set(face.key, outcome);
                            }
                        }
                        if (obj !== undefined) {
                            const name = `Im${obj}`;
                            images.set(name, obj);
                            paints.set(slot, { kind: "image", name, clear: clearFaces.get(face.key) });
                            const lower = reducedFaces.get(face.key);
                            if (lower !== undefined) noteReduced(slot.card.name, lower);
                        } else {
                            const { reason, why } = failed.get(face.key) ?? { reason: noPictureStrings.notRendered, why: noPictureStrings.notRendered };
                            paints.set(slot, { kind: "placeholder", label: slot.card.name, why });
                            skip(slot.card.name, reason);
                            placeholder = true;
                        }
                    }
                    progress.cardsDone++;
                    touch();
                    report("rendering", writer);
                }
                const fonts = pageNeedsFont(page, placeholder) ? new Map([["F1", await race(writer.helveticaFont())]]) : undefined;
                const content = await deflate(encoder.encode(buildPageContent(page, (sl) => paints.get(sl) ?? { kind: "none" }, "F1")));
                await race(writer.addPage({
                    widthPt: page.widthMm * PT_PER_MM,
                    heightPt: page.heightMm * PT_PER_MM,
                    content,
                    contentFlate: true,
                    images,
                    fonts,
                }));
                progress.pagesWritten++;
                touch();
                report("rendering", writer);

                const more = p < doc.pages.length - 1;
                if (more && writer.bytesWritten >= req.output.splitBytes) {
                    multiPart = true;
                    await race(writer.finish());
                    bytesBefore += writer.bytesWritten;
                    const closed = await race(part.close(fileName(partIndex + 1)));
                    files.push(closed);
                    docFiles[d].push(closed.name);
                    part = null;
                    partIndex++;
                    part = await req.output.openPart(fileCount++, fileName(partIndex + 1));
                    writer = new PdfWriter(part, { title: base });
                    written = new Map();
                }
            }

            if (lastDoc) report("writing", writer);
            await race(writer.finish());
            bytesBefore += writer.bytesWritten;
            const closing = part;
            part = null;
            if (lastDoc) report("saving");
            const closed = await race(closing.close(fileName(partIndex + 1)));
            files.push(closed);
            docFiles[d].push(closed.name);
        }
        progress.bytesWritten = bytesBefore;
        return {
            status: "done",
            files,
            pages: plan.pages.length,
            cards: cardsTotal,
            uniqueImages: faces.size,
            skipped: [...skipped.values()],
            reduced: [...reduced.values()],
            dpi,
            elapsedMs: Math.round(performance.now() - started),
            stats: { pixels: pixelsRendered, imageBytes, renderMs: Math.round(renderEnd - renderStart), concurrency: pool.concurrency, ...(processorFaces ? { processorFaces, processorReasons: [...processorReasons] } : {}) },
            ...(plan.twoSided ? { twoSided: twoSidedResult(plan, documents, docFiles, req.twoSidedInfo) } : {}),
            ...(plan.mentionsLeftOut ? { mentionsLeftOut: plan.mentionsLeftOut } : {}),
        };
    } catch (e) {
        pool.terminate();
        if (part) await part.abort().catch(() => { /* nothing to keep */ });
        part = null;
        if (e instanceof RenderFailure && e.kind === "cancelled") {
            return {
                status: "cancelled", files, pages: progress.pagesWritten, cards: progress.cardsDone,
                uniqueImages: faces.size, skipped: [...skipped.values()], reduced: [...reduced.values()], dpi,
                elapsedMs: Math.round(performance.now() - started),
                stats: { pixels: pixelsRendered, imageBytes, renderMs: Math.round(renderEnd - renderStart), concurrency: pool.concurrency, ...(processorFaces ? { processorFaces, processorReasons: [...processorReasons] } : {}) },
            };
        }
        throw e;
    } finally {
        clearInterval(watchdog);
        req.signal?.removeEventListener("abort", onAbort);
        pool.terminate();
        inFlight.clear();
    }
}
