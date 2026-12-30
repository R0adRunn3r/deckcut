/**
 * Measures what this device can do by rendering one card through the full export path, and
 * remembers the resolution reached (from probes and exports) in this browser.
 */
import type { FaceJob } from "./cardFace";
import { RenderPool } from "./renderPool";

export interface ProbeResult {
    /** Resolution asked for */
    dpi: number;
    /** Resolution the card was rendered at */
    reached: number;
    /** Time for one card, worker start-up excluded */
    msPerCard: number;
    /** Encoded size of the card image */
    bytesPerCard: number;
}

export async function probeCard(job: FaceJob, createWorker: () => Worker, signal?: AbortSignal): Promise<ProbeResult> {
    let firstActivity = 0;
    const pool = new RenderPool({
        concurrency: 1,
        createWorker,
        onActivity: () => { if (!firstActivity) firstActivity = performance.now(); },
    });
    const abort = () => pool.terminate();
    signal?.addEventListener("abort", abort);
    try {
        const t0 = performance.now();
        const { image, dpi } = await pool.render(job);
        const end = performance.now();
        return {
            dpi: job.settings.dpi,
            reached: dpi,
            msPerCard: Math.max(1, end - (firstActivity || t0)),
            bytesPerCard: image.color.data.byteLength + (image.alpha?.data.byteLength ?? 0),
        };
    } finally {
        signal?.removeEventListener("abort", abort);
        pool.terminate();
    }
}

export function estimateFromProbe(probe: ProbeResult, faces: number, concurrency: number): { bytes: number; seconds: number } {
    // Parallel renders share the GPU and the encoder, so they overlap only partly
    const overlap = Math.max(1, Math.min(concurrency, 1 + (concurrency - 1) * 0.5));
    return {
        bytes: Math.round(probe.bytesPerCard * faces * 1.01),
        seconds: Math.round((probe.msPerCard * faces) / overlap / 1000),
    };
}

const KEY = "deckcut.exportReach.v1";

interface Stored { fp: string; reached: Record<string, number> }

function fingerprint(): string {
    return typeof navigator !== "undefined" ? navigator.userAgent : "";
}

function read(): Stored {
    try {
        const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as Stored | null;
        if (s && s.fp === fingerprint() && s.reached) return s;
    } catch { /* start over */ }
    return { fp: fingerprint(), reached: {} };
}

/** `cardKey` is cardSizeKey (empty for the standard size): a larger card is more pixels at the same resolution. */
function reachKey(dpi: number, cardKey: string): string {
    return cardKey ? `${dpi}|${cardKey}` : String(dpi);
}

/** Resolution this browser reached when asked for `dpi` with this card size; null when never tried. */
export function knownReach(dpi: number, cardKey: string): number | null {
    const v = read().reached[reachKey(dpi, cardKey)];
    return typeof v === "number" ? v : null;
}

/** `reached` is the lowest resolution among the cards of a probe or an export. */
export function rememberReach(dpi: number, reached: number, cardKey: string): void {
    const s = read();
    s.reached[reachKey(dpi, cardKey)] = Math.min(dpi, reached);
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ }
}
