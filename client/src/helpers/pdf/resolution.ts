/**
 * Export resolutions, and the wording of sizes and times. Every resolution is offered on every
 * device; what the device reaches is measured (exportProbe.ts), never used to hide a choice.
 */

export const DPI_STEPS = [300, 600, 900, 1200, 1800, 2400, 3600, 4400] as const;
export const DEFAULT_DPI = 900;
export const MAX_DPI = 4400;

/**
 * Highest resolution of the images prepared in the background, and of cards rendered in one GPU
 * pass. Above it cards render in tiles during the export, so high resolutions do not fill storage.
 */
export const PREPARED_EXPORT_MAX_DPI = 1200;

/**
 * Largest face rendered in one piece; larger ones render in tiles. The bleed generator holds about
 * 28 bytes of video memory per pixel. A standard card at 1200 dpi with 10 mm bleed is 20 million.
 * Past about 33 million pixels Chrome silently returns a smaller picture than was asked for.
 */
export const WHOLE_FACE_MAX_PIXELS = 25_000_000;

/** The widest bleed the project setting allows (each side), assumed when choosing the prepared resolution. */
export const PREPARED_BLEED_ALLOWANCE_MM = 10;

/**
 * Most face pixels prepared at the same time, over all workers: eight standard faces at 1200 DPI.
 * Preparing holds about 40 bytes of video memory per pixel, so this is about 4 GB (measured in Chrome).
 */
export const PREPARED_PIXELS_AT_ONCE = 105_000_000;

export function mayPrepareAlso(runningFaces: number, runningPixels: number, facePixels: number): boolean {
    return runningFaces === 0 || runningPixels + facePixels <= PREPARED_PIXELS_AT_ONCE;
}

/** Resolution of the on-screen picture, never above that of the prepared one. */
export function displayDpiFor(preparedDpi: number, asked = 300): number {
    return preparedDpi > 0 ? Math.min(asked, preparedDpi) : asked;
}

/** `face` includes the bleed. */
export function facePixelsAt(dpi: number, face: { widthMm: number; heightMm: number }): number {
    return Math.round((face.widthMm / 25.4) * dpi) * Math.round((face.heightMm / 25.4) * dpi);
}

export function rendersWhole(width: number, height: number): boolean {
    return width * height <= WHOLE_FACE_MAX_PIXELS;
}

/**
 * For cards too large for one piece even at 300 DPI (A2 and up). Affects only the page and the
 * image export; the PDF renders such cards in tiles at the resolution asked for.
 */
const PREPARED_LOW_DPI_STEPS = [250, 200, 150, 125, 100, 75, 50, 25] as const;

/**
 * Resolution pictures are prepared at: the export's own up to PREPARED_EXPORT_MAX_DPI, or the
 * highest step at which `face` (the card with its bleed) still renders in one piece.
 */
export function preparedExportDpi(dpi: number, face?: { widthMm: number; heightMm: number }): number {
    const top = Math.min(dpi, PREPARED_EXPORT_MAX_DPI);
    if (!face || facePixelsAt(top, face) <= WHOLE_FACE_MAX_PIXELS) return top;
    const lowest = PREPARED_LOW_DPI_STEPS[PREPARED_LOW_DPI_STEPS.length - 1];
    for (const step of [...[...DPI_STEPS].reverse(), ...PREPARED_LOW_DPI_STEPS]) {
        if (step < top && facePixelsAt(step, face) <= WHOLE_FACE_MAX_PIXELS) return step;
    }
    return Math.min(top, lowest);
}

export function projectPreparedDpi(project: { dpi: number; cardWidthMm: number; cardHeightMm: number }): number {
    return preparedExportDpi(project.dpi, {
        widthMm: project.cardWidthMm + 2 * PREPARED_BLEED_ALLOWANCE_MM,
        heightMm: project.cardHeightMm + 2 * PREPARED_BLEED_ALLOWANCE_MM,
    });
}

/**
 * Resolutions to try for the bleed fill of a tiled face, best first, limited to those at which the
 * face renders in one piece. The fill holds no detail, so a low one loses nothing.
 */
export function fillWorkingDpis(face: { widthMm: number; heightMm: number }): number[] {
    const fits = (d: number) => facePixelsAt(d, face) <= WHOLE_FACE_MAX_PIXELS;
    const usual = [PREPARED_EXPORT_MAX_DPI, 900, 600].filter(fits);
    return usual.length > 0 ? usual : [300, 150, 75].filter(fits);
}

/** The resolution asked for, then each lower step as a fallback. */
export function resolutionsToTry(dpi: number): number[] {
    return [dpi, ...[...DPI_STEPS].reverse().filter((d) => d < dpi)];
}

export interface DpiOption {
    value: number;
    label: string;
}

const STEP_LABELS: Record<number, string> = {
    300: "300 (Fastest)",
    600: "600 (Fast)",
    900: "900 (Sharp)",
    1200: "1200 (High quality)",
};

/** The steps, plus the current value when a saved project has another one. */
export function dpiOptions(current: number): DpiOption[] {
    const options: DpiOption[] = DPI_STEPS.map((v) => ({ value: v, label: STEP_LABELS[v] ?? String(v) }));
    if (!options.some((o) => o.value === current)) options.push({ value: current, label: String(current) });
    return options.sort((a, b) => a.value - b.value);
}

/** Rounded for display: to the nearest 50 below 1000 DPI, 100 above. */
export function aboutDpi(dpi: number): number {
    const step = dpi < 1000 ? 50 : 100;
    return Math.max(step, Math.round(dpi / step) * step);
}

/** "820 KB", "14.2 MB", "1.3 GB" */
export function formatBytes(bytes: number): string {
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    if (bytes < 1024 * 1024 * 1024) {
        const mb = bytes / (1024 * 1024);
        return `${mb < 100 ? mb.toFixed(1) : Math.round(mb)} MB`;
    }
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

/** For an estimate: "40 seconds", "4 minutes", "1.5 hours" */
export function formatDuration(seconds: number): string {
    if (seconds < 90) return `${Math.max(5, Math.round(seconds / 5) * 5)} seconds`;
    const minutes = Math.round(seconds / 60);
    return minutes < 90 ? `${minutes} minutes` : `${(seconds / 3600).toFixed(1)} hours`;
}

/** Time spent: "8 s", "1 min 12 s", "1 h 5 min" */
export function formatElapsed(ms: number): string {
    const s = Math.floor(ms / 1000);
    if (s < 60) return `${s} s`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m} min ${s % 60} s`;
    return `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** Time to go: "a few seconds left", "about 40 s left", "about 3 min left" */
export function formatRemaining(seconds: number): string {
    if (seconds < 10) return "a few seconds left";
    if (seconds < 60) return `about ${Math.round(seconds / 5) * 5} s left`;
    const m = Math.round(seconds / 60);
    if (m < 60) return `about ${m} min left`;
    return `about ${Math.floor(m / 60)} h ${m % 60} min left`;
}
