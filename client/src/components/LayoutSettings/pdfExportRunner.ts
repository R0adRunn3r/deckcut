/**
 * Runs a PDF export from the app's current state and keeps its progress and outcome in the PDF export store.
 * Manual two-sided printing makes two files.
 */
import { ImageSource, type CardOption } from "../../../../shared/types";
import { db, type Image } from "@/db";
import { API_BASE } from "@/constants";
import { CONSTANTS } from "@/constants/commonConstants";
import { useSettingsStore, type Store as SettingsState } from "@/store/settings";
import { usePrinterProfilesStore } from "@/store/printerProfiles";
import { resolveProfile } from "@/helpers/duplex/profile";
import type { TwoSidedLayout } from "@/helpers/pdf/pageLayout";
import { useSelectionStore } from "@/store/selection";
import { isServerAvailable } from "@/store/serverStatus";
import { relayUrlNow } from "@/games/availability";
import { usePdfExportStore } from "@/store/pdfExport";
import { useToastStore } from "@/store/toast";
import { serializePdfSettingsForWorker } from "@/helpers/serializeSettingsForWorker";
import { hasActiveAdjustments } from "@/helpers/adjustmentUtils";
import { getEffectCacheEntry } from "@/helpers/effectCache";
import type { PdfExportProgress, PdfExportRequest } from "@/helpers/pdf/exportPdf";
import {
    canPickFolder, canPickSaveFile, downloadOutput, fileOutput, folderOutput, pickFolder, pickSaveFile, type PdfOutput,
} from "@/helpers/pdf/pdfOutput";
import { PREPARED_EXPORT_MAX_DPI } from "@/helpers/pdf/resolution";
import { rememberReach } from "@/helpers/pdf/exportProbe";
import { cardSizeKey } from "@/helpers/cardSize";
import { tellIfPartMissing } from "@/helpers/missingPart";

const MODE_SUFFIX: Record<string, string> = {
    fronts: "_fronts",
    "interleaved-all": "_interleaved-all",
    "interleaved-custom": "_interleaved-custom",
    visible_faces: "_visible_faces",
    duplex: "_two-sided",
    backs: "_backs",
};

const LEFT_OUT_SHOWN_MS = 12_000;
const noRoomFor = (mention: string) => `There was no room in the page margin for “${mention}”, so it was left out.`;

/** Reports the lines required by a publisher that did not fit on every sheet. */
function tellLeftOut(mentions: readonly string[] | undefined): void {
    if (!mentions?.length) return;
    const toasts = useToastStore.getState();
    toasts.scheduleRemoval(toasts.addToast({ type: "info", message: mentions.map(noRoomFor).join(" "), dismissible: true }), LEFT_OUT_SHOWN_MS);
}

/** Without extension. For manual two-sided printing the export adds -fronts and -backs. */
export function exportFileBaseName(mode: string, now = new Date(), twoSidedMode?: "automatic" | "manual"): string {
    const date = `deckcut_${now.toISOString().slice(0, 10)}`;
    if (twoSidedMode === "manual") return date;
    return `${date}${MODE_SUFFIX[mode] ?? ""}`;
}

/** null when the user closed the dialog. */
async function chooseOutput(baseName: string, files = 1): Promise<PdfOutput | null> {
    if (files > 1) {
        if (!canPickFolder()) return downloadOutput();
        try {
            const dir = await pickFolder();
            return dir ? folderOutput(dir) : null;
        } catch {
            return downloadOutput();
        }
    }
    if (!canPickSaveFile()) return downloadOutput();
    try {
        const handle = await pickSaveFile(`${baseName}.pdf`);
        return handle ? fileOutput(handle) : null;
    } catch {
        // The picker exists but refused (policy, insecure context)
        return downloadOutput();
    }
}

function pageSizeMm(s: Pick<SettingsState, "pageWidth" | "pageHeight" | "pageSizeUnit">): { widthMm: number; heightMm: number } {
    const k = s.pageSizeUnit === "in" ? CONSTANTS.MM_PER_IN : 1;
    return { widthMm: s.pageWidth * k, heightMm: s.pageHeight * k };
}

/**
 * Resolves the printer profile: the project's choice, else the default for its paper.
 * Its correction applies only when it was measured on the project's page.
 */
export function resolveTwoSided(s: SettingsState): { layout: TwoSidedLayout; info: NonNullable<PdfExportRequest["twoSidedInfo"]> } {
    const resolved = resolveProfile({
        chosenId: s.twoSidedProfileId,
        profiles: usePrinterProfilesStore.getState().profiles,
        page: pageSizeMm(s),
    });
    const p = resolved.profile;
    const duplex = p?.duplex ?? { mode: "automatic" as const, flip: "long" as const, manual: null };
    return {
        layout: {
            mode: duplex.mode,
            flip: duplex.mode === "manual" ? "long" : duplex.flip,
            backOrder: duplex.manual?.backOrder ?? "same",
            correction: resolved.correction,
            backs: s.twoSidedBacks,
            backGuides: s.twoSidedBackGuides !== "hide",
            frontGuides: s.twoSidedBackGuides !== "only",
        },
        info: {
            profile: p ? { id: p.id, name: p.name, status: p.status, editedByHand: p.editedByHand, checkedAt: p.checkedAt } : null,
            correctionSkipped: resolved.skipped,
            manualFeed: duplex.manual?.feed ?? null,
        },
    };
}

export async function startPdfExport(frontCards: CardOption[]): Promise<void> {
    const store = usePdfExportStore.getState();
    if (store.state.status === "running" || frontCards.length === 0) return;
    const settingsState = useSettingsStore.getState();
    const twoSidedOn = settingsState.twoSidedPrinting;
    const mode = twoSidedOn ? "duplex" : settingsState.exportMode;
    let twoSided: ReturnType<typeof resolveTwoSided> | null = null;
    if (twoSidedOn || mode === "duplex") {
        // Fast enough (IndexedDB, once per session) to stay within the click's user gesture
        await usePrinterProfilesStore.getState().ensureLoaded();
        twoSided = resolveTwoSided(settingsState);
    }
    const baseName = exportFileBaseName(mode, new Date(), twoSided?.layout.mode);

    // Before the rest: the picker opens only while the click counts as a user gesture
    const output = await chooseOutput(baseName, twoSided?.layout.mode === "manual" ? 2 : 1);
    if (!output) return;

    const controller = new AbortController();
    store.setController(controller);
    const startedAt = Date.now();
    store.setState({ status: "running", progress: null, startedAt });

    let lastUpdate = 0;
    let lastPhase = "";
    const onProgress = (p: PdfExportProgress) => {
        const now = performance.now();
        // At most ten updates a second, except for a change of phase and the last card
        if (now - lastUpdate < 100 && p.phase === lastPhase && p.cardsDone < p.cardsTotal) return;
        lastUpdate = now;
        lastPhase = p.phase;
        usePdfExportStore.getState().setState({ status: "running", progress: p, startedAt });
    };

    try {
        const settings = serializePdfSettingsForWorker();
        const backIds = frontCards.map((c) => c.linkedBackId).filter((id): id is string => !!id);
        const backs = new Map<string, CardOption>();
        (await db.cards.bulkGet(backIds)).forEach((b, i) => { if (b) backs.set(backIds[i], b); });

        const printed = [...frontCards, ...backs.values()];
        const imageIds = [...new Set(printed.map((c) => c.imageId).filter((id): id is string => !!id))];
        const images = new Map<string, Partial<Image>>();
        (await db.images.bulkGet(imageIds)).forEach((img, i) => { if (img) images.set(imageIds[i], img); });
        const missing = imageIds.filter((id) => !images.has(id));
        (await db.cardbacks.bulkGet(missing)).forEach((cb, i) => { if (cb) images.set(missing[i], cb); });

        if (twoSided?.layout.backs === "same" && settingsState.defaultCardbackId) {
            const id = settingsState.defaultCardbackId;
            const cb = await db.cardbacks.get(id);
            if (cb) {
                images.set(id, cb);
                twoSided.layout.sameBack = {
                    uuid: "same-back",
                    name: cb.displayName ?? "Back",
                    order: 0,
                    imageId: id,
                    isUserUpload: false,
                    hasBuiltInBleed: cb.hasBuiltInBleed,
                    source: ImageSource.Cardback,
                    usesDefaultCardback: true,
                };
            }
        }

        // Adjusted cards rendered ahead in the background, which happens only up to this resolution
        const effects = new Map<string, Blob>();
        if (settings.dpi <= PREPARED_EXPORT_MAX_DPI) {
            for (const c of printed) {
                const source = c.imageId ? images.get(c.imageId)?.exportBlob : undefined;
                if (c.imageId && source && c.overrides && hasActiveAdjustments(c.overrides)) {
                    const blob = await getEffectCacheEntry(c.imageId, c.overrides, source, settings.dpi);
                    if (blob) effects.set(c.uuid, blob);
                }
            }
        }

        const flipped = useSelectionStore.getState().flippedCards;
        const { exportPdf } = await import("@/helpers/pdf/exportPdf");
        const result = await exportPdf({
            mode,
            cards: {
                fronts: frontCards,
                backOf: (f) => (f.linkedBackId ? backs.get(f.linkedBackId) : undefined),
                isFlipped: (f) => flipped.has(f.uuid),
            },
            imageFor: (id) => images.get(id),
            settings,
            quality: settingsState.pdfImageQuality,
            output,
            fileBaseName: baseName,
            apiBase: API_BASE,
            serverAvailable: isServerAvailable(),
            relayUrl: relayUrlNow(),
            signal: controller.signal,
            onProgress,
            effectBlobFor: (c) => effects.get(c.uuid),
            ...(twoSided ? { twoSided: twoSided.layout, twoSidedInfo: twoSided.info } : {}),
        });
        // Feeds the warning before the next export at this resolution
        if (result.status === "done" && result.cards > result.skipped.reduce((n, s) => n + s.count, 0)) {
            rememberReach(
                result.dpi,
                result.reduced.length > 0 ? Math.min(...result.reduced.map((r) => r.dpi)) : result.dpi,
                cardSizeKey({ widthMm: settings.cardWidthMm, heightMm: settings.cardHeightMm, cornerRadiusMm: settings.cardCornerRadiusMm }),
            );
        }
        usePdfExportStore.getState().setState(result.status === "cancelled" ? { status: "cancelled" } : { status: "done", result });
        if (result.status === "done") tellLeftOut(result.mentionsLeftOut);
    } catch (e) {
        console.error("PDF export failed:", e);
        // tellIfPartMissing shows its own message when a chunk of the app did not load
        usePdfExportStore.getState().setState(tellIfPartMissing(e) ? { status: "idle" } : { status: "failed", message: e instanceof Error ? e.message : String(e) });
    } finally {
        usePdfExportStore.getState().setController(null);
    }
}
