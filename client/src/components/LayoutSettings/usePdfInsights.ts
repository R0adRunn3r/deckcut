/**
 * What the export section shows before an export: the images' resolution, the resolution this device reached
 * before, and an estimate of size and time from one card rendered in the background at the chosen settings.
 */
import { useEffect, useMemo, useState } from "react";
import type { CardOption } from "../../../../shared/types";
import { db, type Image } from "@/db";
import { API_BASE } from "@/constants";
import { isServerAvailable } from "@/store/serverStatus";
import { relayUrlNow } from "@/games/availability";
import { usePdfExportStore } from "@/store/pdfExport";
import { cardSizeOf, useSettingsStore } from "@/store/settings";
import { cardSizeKey } from "@/helpers/cardSize";
import { serializePdfSettingsForWorker } from "@/helpers/serializeSettingsForWorker";
import { getEffectiveExistingBleedMm } from "@/helpers/imageSpecs";
import { printedDpi, readImageSize, widthFromKnownUrl } from "@/helpers/pdf/imageSize";
import { estimateFromProbe, knownReach, probeCard, rememberReach, type ProbeResult } from "@/helpers/pdf/exportProbe";
import { bytesPerPixelAt, planConcurrency } from "@/helpers/pdf/renderPool";
import type { ImageQuality } from "@/helpers/pdf/exportPdf";

type ExportMode = "fronts" | "interleaved-all" | "interleaved-custom" | "duplex" | "backs" | "visible_faces";

export interface SourceResolution {
    /** DPI of the sharpest image on the printed card */
    max: number;
    /** The images differ by more than MIXED_SHARE */
    mixed: boolean;
}

export interface PdfInsights {
    source: SourceResolution | null;
    /** DPI this device reached when the chosen resolution was tried; null if never tried */
    reach: number | null;
    estimate: { bytes: number; seconds: number } | null;
}

const widthCache = new Map<string, number | null>();

async function imageWidth(id: string, img: Partial<Image> | undefined): Promise<number | null> {
    if (widthCache.has(id)) return widthCache.get(id)!;
    let width: number | null = null;
    if (img?.originalBlob) width = (await readImageSize(img.originalBlob).catch(() => null))?.width ?? null;
    if (width === null) width = widthFromKnownUrl(img?.sourceUrl);
    widthCache.set(id, width);
    return width;
}

async function imageRecords(ids: string[]): Promise<Map<string, Partial<Image>>> {
    const records = new Map<string, Partial<Image>>();
    (await db.images.bulkGet(ids)).forEach((r, i) => { if (r) records.set(ids[i], r); });
    const rest = ids.filter((id) => !records.has(id));
    (await db.cardbacks.bulkGet(rest)).forEach((r, i) => { if (r) records.set(rest[i], r); });
    return records;
}

function printedCards(cards: CardOption[], fronts: CardOption[], mode: ExportMode): CardOption[] {
    const backs = cards.filter((c) => !!c.linkedFrontId);
    if (mode === "fronts" || mode === "visible_faces") return fronts;
    if (mode === "backs") return backs;
    return [...fronts, ...backs];
}

const MIXED_SHARE = 0.25;

export function summariseSources(dpis: number[]): SourceResolution | null {
    if (dpis.length === 0) return null;
    const max = Math.max(...dpis);
    const min = Math.min(...dpis);
    return { max, mixed: (max - min) / max > MIXED_SHARE };
}

function useSourceResolution(cards: CardOption[]): SourceResolution | null {
    const [result, setResult] = useState<SourceResolution | null>(null);
    const withBleedSourceAmount = useSettingsStore((s) => s.withBleedSourceAmount);
    const cardWidthMm = useSettingsStore((s) => s.cardWidthMm);
    useEffect(() => {
        let alive = true;
        (async () => {
            const byImage = new Map<string, CardOption>();
            for (const c of cards) if (c.imageId && !byImage.has(c.imageId)) byImage.set(c.imageId, c);
            const records = await imageRecords([...byImage.keys()]);
            const dpis: number[] = [];
            for (const [id, card] of byImage) {
                const w = await imageWidth(id, records.get(id));
                if (!w) continue;
                const bleed = card.hasBuiltInBleed ? (getEffectiveExistingBleedMm(card, { withBleedSourceAmount }) ?? 0) : 0;
                dpis.push(printedDpi(w, bleed, cardWidthMm));
            }
            if (alive) setResult(summariseSources(dpis));
        })().catch(() => { if (alive) setResult(null); });
        return () => { alive = false; };
    }, [cards, withBleedSourceAmount, cardWidthMm]);
    return result;
}

/** By settings, for the session: each combination is measured once. */
const probeCache = new Map<string, ProbeResult>();

/** Smaller exports are quick enough to need no estimate. */
const PROBE_FROM_MEGAPIXELS = 1500;
const PROBE_DELAY_MS = 1200;

export function usePdfInsights(args: {
    cards: CardOption[];
    frontCards: CardOption[];
    mode: ExportMode;
    dpi: number;
    quality: ImageQuality;
    bleedMm: number;
}): PdfInsights {
    const { cards, frontCards, mode, dpi, quality, bleedMm } = args;
    const printed = useMemo(() => printedCards(cards, frontCards, mode), [cards, frontCards, mode]);
    const source = useSourceResolution(printed);
    const exportStatus = usePdfExportStore((s) => s.state.status);
    const cardKey = useSettingsStore((s) => cardSizeKey(cardSizeOf(s)));
    const cardWidthMm = useSettingsStore((s) => s.cardWidthMm);
    const cardHeightMm = useSettingsStore((s) => s.cardHeightMm);
    const [reach, setReach] = useState<number | null>(() => knownReach(dpi, cardKey));
    const [probe, setProbe] = useState<ProbeResult | null>(null);

    const faces = useMemo(() => new Set(printed.map((c) => c.imageId ?? c.uuid)).size, [printed]);
    const sample = useMemo(() => printed.find((c) => c.imageId) ?? null, [printed]);
    const cardPixels = Math.round(((cardWidthMm + 2 * bleedMm) / 25.4) * dpi * ((cardHeightMm + 2 * bleedMm) / 25.4) * dpi);
    const worthProbing = !!sample && (dpi > 1200 || (faces * cardPixels) / 1e6 >= PROBE_FROM_MEGAPIXELS);
    const probeKey = sample ? `${dpi}|${quality}|${bleedMm}|${sample.imageId}${cardKey ? `|${cardKey}` : ""}` : "";

    useEffect(() => {
        setReach(knownReach(dpi, cardKey));
    }, [dpi, exportStatus, cardKey]);

    useEffect(() => {
        setProbe(probeCache.get(probeKey) ?? null);
        if (!worthProbing || !sample || probeCache.has(probeKey) || exportStatus === "running") return;
        const controller = new AbortController();
        let alive = true;
        const timer = setTimeout(async () => {
            try {
                const { planFaces, defaultRenderWorker } = await import("@/helpers/pdf/exportPdf");
                const image = (await imageRecords([sample.imageId!])).get(sample.imageId!);
                const plan = planFaces({
                    mode: "fronts",
                    cards: { fronts: [sample], backOf: () => undefined, isFlipped: () => false },
                    imageFor: () => image,
                    settings: serializePdfSettingsForWorker(),
                    quality,
                    apiBase: API_BASE,
                    serverAvailable: isServerAvailable(),
                    relayUrl: relayUrlNow(),
                });
                const face = [...plan.faces.values()][0];
                if (!face || !alive) return;
                const result = await probeCard(face.job, defaultRenderWorker, controller.signal);
                probeCache.set(probeKey, result);
                rememberReach(result.dpi, result.reached, cardKey);
                if (!alive) return;
                setProbe(result);
                setReach(knownReach(dpi, cardKey));
            } catch {
                // The export itself reports its errors
            }
        }, PROBE_DELAY_MS);
        return () => { alive = false; clearTimeout(timer); controller.abort(); };
    }, [probeKey, worthProbing, sample, quality, dpi, exportStatus, cardKey]);

    const estimate = useMemo(() => {
        if (!worthProbing || !probe) return null;
        const env = { deviceMemoryGb: (navigator as Navigator & { deviceMemory?: number }).deviceMemory, cores: navigator.hardwareConcurrency };
        return estimateFromProbe(probe, faces, planConcurrency(cardPixels, env, bytesPerPixelAt(dpi)));
    }, [worthProbing, probe, faces, cardPixels, dpi]);

    return { source, reach, estimate };
}
