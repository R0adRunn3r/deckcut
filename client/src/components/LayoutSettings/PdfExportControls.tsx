import { useEffect, useMemo, useRef, useState } from "react";
import { Label, Select } from "flowbite-react";
import { FileText, CheckCircle2, AlertTriangle, XCircle, X, Clock } from "lucide-react";
import type { CardOption } from "../../../../shared/types";
import { useSettingsStore } from "@/store/settings";
import { usePdfExportStore, type PdfExportState } from "@/store/pdfExport";
import { useFilteredAndSortedCards } from "@/hooks/useFilteredAndSortedCards";
import { SplitButton, ToggleButtonGroup } from "../common";
import { OnDemand } from "../common/OnDemand";
import { neutralButtonClass } from "../common/buttonStyles";
import { CONSTANTS } from "@/constants/commonConstants";
import {
    aboutDpi, dpiOptions, formatBytes, formatDuration, formatElapsed, formatRemaining, PREPARED_EXPORT_MAX_DPI,
} from "@/helpers/pdf/resolution";
import type { ImageQuality, PdfExportResult } from "@/helpers/pdf/exportPdf";
import { startPdfExport } from "./pdfExportRunner";
import { usePdfInsights } from "./usePdfInsights";
import { TwoSidedExportRow } from "../TwoSided/export/TwoSidedExportRow";
import { useTwoSidedExportSummary } from "../TwoSided/export/useExportSummary";
import { LazyHowToPrint, preloadHowToPrint } from "../TwoSided/lazyParts";
import { exportStrings as TS } from "../TwoSided/export/strings";

type ExportMode = 'fronts' | 'interleaved-all' | 'interleaved-custom' | 'duplex' | 'backs' | 'visible_faces';

// 'duplex' is tied to the Two-Sided Printing switch: choosing it turns the switch on, any other mode turns it off
const EXPORT_MODES: { value: ExportMode; label: string; description: string }[] = [
    { value: 'fronts', label: 'Fronts only', description: 'Front faces only (most common)' },
    { value: 'duplex', label: 'Fronts and backs, two-sided', description: 'Fronts and backs in one PDF, lined up for your printer.' },
    { value: 'backs', label: 'Backs only', description: 'Just the backs, mirrored to print on the other side' },
    { value: 'interleaved-all', label: 'Each front followed by its back', description: 'Front page, then its back page, for print shops' },
    { value: 'interleaved-custom', label: 'Each special back after its front', description: 'As above, only for double-faced cards and custom backs' },
    { value: 'visible_faces', label: 'Visible faces', description: 'Whichever face is showing now (follows flips)' },
];

const QUALITY_OPTIONS: { id: ImageQuality; label: string }[] = [
    { id: "smaller", label: "Smaller file" },
    { id: "high", label: "High" },
    { id: "lossless", label: "Lossless" },
];

const QUALITY_HINTS: Record<ImageQuality, string> = {
    smaller: "JPEG at 90%. Smallest files, fine for most home prints.",
    high: "JPEG at 98%. No visible loss. Recommended.",
    lossless: "Exact pixels. Files are several times larger.",
};

/** The estimate is shown from this size or duration. */
const LARGE_BYTES = 500 * 1024 * 1024;
const LONG_SECONDS = 60;
/** Images count as reaching the chosen resolution within this margin. */
const SOURCE_MARGIN = 1.1;

const hintClass = "mt-1.5 text-xs text-gray-600 dark:text-gray-300";
const warnClass = "mt-1.5 text-xs text-yellow-800 dark:text-yellow-300";

type Props = { cards: CardOption[] };

export function PdfExportControls({ cards }: Props) {
    const { filteredAndSortedCards } = useFilteredAndSortedCards(cards);
    const frontCards = useMemo(() => filteredAndSortedCards.filter((c) => !c.linkedFrontId), [filteredAndSortedCards]);

    const storedMode = useSettingsStore((s) => s.exportMode);
    const twoSidedPrinting = useSettingsStore((s) => s.twoSidedPrinting);
    const exportMode: ExportMode = twoSidedPrinting ? 'duplex' : storedMode;
    const setExportMode = useSettingsStore((s) => s.setExportMode);
    const dpi = useSettingsStore((s) => s.dpi);
    const setDpi = useSettingsStore((s) => s.setDpi);
    const quality = useSettingsStore((s) => s.pdfImageQuality);
    const setQuality = useSettingsStore((s) => s.setPdfImageQuality);
    const bleedEdge = useSettingsStore((s) => s.bleedEdge);
    const bleedEdgeWidth = useSettingsStore((s) => s.bleedEdgeWidth);
    const bleedEdgeUnit = useSettingsStore((s) => s.bleedEdgeUnit);

    const exportState = usePdfExportStore((s) => s.state);
    const running = exportState.status === "running";
    const [isModeOpen, setIsModeOpen] = useState(false);
    const twoSided = useTwoSidedExportSummary();
    // After a manual two-sided export the row is one line: "How to print" has the instructions
    const manualDone = exportState.status === "done" && exportState.result.twoSided?.mode === "manual";
    const runExport = () => {
        // Shown when a manual two-sided export ends
        if (twoSided?.files === 2) void preloadHowToPrint();
        void startPdfExport(frontCards);
    };

    const bleedMm = bleedEdge ? (bleedEdgeUnit === "in" ? bleedEdgeWidth * CONSTANTS.MM_PER_IN : bleedEdgeWidth) : 0;
    const insights = usePdfInsights({ cards, frontCards, mode: exportMode, dpi, quality, bleedMm });
    const options = useMemo(() => dpiOptions(dpi), [dpi]);

    const source = insights.source;
    const showSource = dpi > PREPARED_EXPORT_MAX_DPI && source !== null && dpi > source.max * SOURCE_MARGIN;
    const showReach = insights.reach !== null && insights.reach < dpi;
    const estimate = insights.estimate;
    const showEstimate = !running && estimate !== null && (estimate.bytes >= LARGE_BYTES || estimate.seconds >= LONG_SECONDS);

    return (
        <div className="flex flex-col gap-3">
            <SplitButton
                label="Export to PDF"
                sublabel={twoSided?.sublabel ?? EXPORT_MODES.find((m) => m.value === exportMode)?.label}
                color="blue"
                disabled={!frontCards.length || running}
                onClick={runExport}
                isOpen={isModeOpen}
                onToggle={() => setIsModeOpen(!isModeOpen)}
                onClose={() => setIsModeOpen(false)}
                options={EXPORT_MODES}
                value={exportMode}
                onSelect={setExportMode}
                icon={FileText}
            />

            <ExportStatus state={exportState} onExportAgain={runExport} />
            {twoSided && <TwoSidedExportRow summary={twoSided} compact={manualDone} />}

            <div>
                <Label htmlFor="pdf-resolution">Resolution (DPI)</Label>
                <Select
                    id="pdf-resolution"
                    className="mt-1"
                    value={dpi}
                    aria-describedby="pdf-resolution-hint"
                    onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        if (!isNaN(val)) setDpi(val);
                    }}
                >
                    {options.map((opt) => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                </Select>
                <div id="pdf-resolution-hint" aria-live="polite">
                    {showSource && source && (
                        <p className={hintClass}>
                            Your {source.mixed ? "sharpest images reach" : "images reach"} about {aboutDpi(source.max)} DPI.
                            {" "}A higher setting makes the file bigger without adding detail.
                        </p>
                    )}
                    {showReach && (
                        <p className={warnClass}>
                            This device may not manage {dpi} DPI. Some cards may come out at a lower resolution; they will be listed when the export ends.
                        </p>
                    )}
                </div>
            </div>

            <div>
                <Label id="pdf-quality-label">Image quality</Label>
                <ToggleButtonGroup
                    className="mt-1"
                    options={QUALITY_OPTIONS}
                    value={quality}
                    onChange={setQuality}
                    ariaLabelledBy="pdf-quality-label"
                />
                <p className={hintClass}>{QUALITY_HINTS[quality]}</p>
            </div>

            {showEstimate && estimate && (
                <p className="flex items-start gap-1.5 text-xs text-gray-600 dark:text-gray-300">
                    <Clock className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>About {formatBytes(estimate.bytes)} and {formatDuration(estimate.seconds)} on this device.</span>
                </p>
            )}
        </div>
    );
}

function plural(n: number, one: string, many: string): string {
    return `${n} ${n === 1 ? one : many}`;
}

function useNow(active: boolean): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!active) return;
        setNow(Date.now());
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, [active]);
    return now;
}

/** Seconds left, smoothed; null until enough of the export is done to estimate it. */
function useRemaining(state: PdfExportState, now: number): number | null {
    const [remaining, setRemaining] = useState<number | null>(null);
    const running = state.status === "running";
    const fraction = running && state.progress ? state.progress.fraction : 0;
    const startedAt = running ? state.startedAt : 0;
    useEffect(() => {
        if (!running) {
            setRemaining(null);
            return;
        }
        const elapsed = (now - startedAt) / 1000;
        if (fraction < 0.03 || elapsed < 3) return;
        const raw = (elapsed * (1 - fraction)) / fraction;
        setRemaining((prev) => Math.max(0, prev === null ? raw : prev * 0.7 + raw * 0.3));
    }, [running, now, fraction, startedAt]);
    return running ? remaining : null;
}

function stageTitle(state: Extract<PdfExportState, { status: "running" }>): string {
    const p = state.progress;
    if (!p || p.phase === "preparing") return "Preparing";
    if (p.phase === "writing") return "Writing the PDF";
    if (p.phase === "saving") return "Saving the file";
    return `Rendering card ${Math.min(p.cardsTotal, p.cardsDone + 1)} of ${p.cardsTotal}`;
}

function DoneDetail({ r }: { r: PdfExportResult }) {
    const total = r.files.reduce((n, f) => n + f.bytes, 0);
    const skippedCount = r.skipped.reduce((n, s) => n + s.count, 0);
    const reducedCount = r.reduced.reduce((n, s) => n + s.count, 0);
    const t = r.twoSided;
    const docFiles = (role: "fronts" | "backs") => t?.documents.find((d) => d.role === role)?.files.join(", ") ?? "";
    const where = t?.mode === "manual"
        ? TS.done.files(docFiles("fronts"), docFiles("backs"), t.sheets)
        : r.files.length === 1 ? r.files[0].name : `${r.files.length} files`;
    const listClass = "mt-1 max-h-32 space-y-0.5 overflow-y-auto text-xs text-gray-700 dark:text-gray-300";
    return (
        <>
            <p className="mt-1 text-xs text-gray-600 [overflow-wrap:anywhere] dark:text-gray-300">{where}</p>
            <p className="text-xs text-gray-600 dark:text-gray-300">
                {formatBytes(total)}, {plural(r.pages, "page", "pages")}, {formatElapsed(r.elapsedMs)}
            </p>
            {reducedCount > 0 && (
                <>
                    <p className="mt-2 text-xs text-gray-700 dark:text-gray-300">
                        This device could not render {reducedCount === 1 ? "this card" : "these cards"} at {r.dpi} DPI, so {reducedCount === 1 ? "it has" : "they have"} the highest resolution it reached:
                    </p>
                    <ul className={listClass}>
                        {r.reduced.map((s) => (
                            <li key={`${s.name}|${s.dpi}`}>
                                <span className="font-medium">{s.name}</span>
                                {s.count > 1 ? ` (${s.count})` : ""}: {s.dpi} DPI
                            </li>
                        ))}
                    </ul>
                </>
            )}
            {skippedCount > 0 && (
                <>
                    <p className="mt-2 text-xs text-gray-700 dark:text-gray-300">
                        {reducedCount > 0 ? "Skipped, a placeholder marks each one:" : "A placeholder marks each one:"}
                    </p>
                    <ul className={listClass}>
                        {r.skipped.map((s) => (
                            <li key={`${s.name}|${s.reason}`}>
                                <span className="font-medium">{s.name}</span>
                                {s.count > 1 ? ` (${s.count})` : ""}: {s.reason}
                            </li>
                        ))}
                    </ul>
                </>
            )}
        </>
    );
}

function doneTitle(r: PdfExportResult): string {
    const skipped = r.skipped.reduce((n, s) => n + s.count, 0);
    const reduced = r.reduced.reduce((n, s) => n + s.count, 0);
    const parts: string[] = [];
    if (skipped > 0) parts.push(`${plural(skipped, "card", "cards")} skipped`);
    if (reduced > 0) parts.push(`${skipped > 0 ? reduced : plural(reduced, "card", "cards")} at a lower resolution`);
    const saved = r.twoSided?.mode === "manual" ? TS.done.two : "PDF saved";
    return parts.length ? `${saved}, ${parts.join(", ")}` : saved;
}

function ExportStatus({ state, onExportAgain }: { state: PdfExportState; onExportAgain: () => void }) {
    const cancel = usePdfExportStore((s) => s.cancel);
    const dismiss = usePdfExportStore((s) => s.dismiss);
    const cancelRef = useRef<HTMLButtonElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);
    const running = state.status === "running";
    const now = useNow(running);
    const remaining = useRemaining(state, now);

    // Focus goes to Cancel when the export starts, and back to the panel when it ends
    const wasRunning = useRef(false);
    useEffect(() => {
        if (running && !wasRunning.current) cancelRef.current?.focus();
        if (!running && wasRunning.current && panelRef.current?.contains(document.activeElement) === false) {
            const active = document.activeElement;
            if (!active || active === document.body) panelRef.current?.querySelector<HTMLElement>("button")?.focus();
        }
        wasRunning.current = running;
    }, [running]);

    let icon: React.ReactNode = null;
    let title = "";
    let detail: React.ReactNode = null;
    let announce = "";

    if (state.status === "idle") {
        // Empty, but the live region stays mounted: later messages must be announced
    } else if (state.status === "running") {
        const p = state.progress;
        const pct = p ? Math.round(p.fraction * 100) : null;
        title = stageTitle(state);
        announce = p?.phase === "saving" ? "Saving the file" : p?.phase === "writing" ? "Writing the PDF" : "Export started";
        const elapsed = formatElapsed(now - state.startedAt);
        detail = (
            <>
                <div
                    className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-gray-300 dark:bg-gray-600"
                    role="progressbar"
                    aria-label="Export progress"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={pct ?? undefined}
                >
                    {pct === null || p?.phase === "preparing"
                        ? <div key="waiting" className="h-full w-full animate-pulse rounded-full bg-blue-600/60" />
                        : <div key="share" className="h-full rounded-full bg-blue-600 transition-[width] duration-300" style={{ width: `${Math.max(1, pct)}%` }} />}
                </div>
                <div className="mt-1.5 flex justify-between gap-2 text-xs text-gray-600 tabular-nums dark:text-gray-300">
                    <span>{remaining === null ? elapsed : `${elapsed}, ${formatRemaining(remaining)}`}</span>
                    {p && p.bytesWritten > 0 && <span className="shrink-0">{formatBytes(p.bytesWritten)} written</span>}
                </div>
            </>
        );
    } else if (state.status === "done") {
        const r = state.result;
        const flagged = r.skipped.length > 0 || r.reduced.length > 0;
        icon = flagged
            ? <AlertTriangle className="h-4 w-4 shrink-0 text-yellow-600 dark:text-yellow-400" aria-hidden="true" />
            : <CheckCircle2 className="h-4 w-4 shrink-0 text-green-600 dark:text-green-400" aria-hidden="true" />;
        title = doneTitle(r);
        announce = `${title}. ${formatBytes(r.files.reduce((n, f) => n + f.bytes, 0))}.`;
        detail = (
            <>
                <DoneDetail r={r} />
                {r.twoSided?.mode === "manual" && (
                    <OnDemand>
                        <LazyHowToPrint result={r.twoSided} onExportAgain={onExportAgain} />
                    </OnDemand>
                )}
            </>
        );
    } else if (state.status === "cancelled") {
        title = "Export cancelled";
        announce = title;
    } else {
        icon = <XCircle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />;
        title = "Export failed";
        announce = `Export failed. ${state.message}`;
        detail = <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">{state.message}</p>;
    }

    return (
        <>
            <div role="status" aria-live="polite" className="sr-only">{announce}</div>
            {state.status !== "idle" && (
                <div ref={panelRef} className="rounded-md bg-gray-100 px-3 py-2.5 dark:bg-gray-700/60">
                    <div className="flex items-center gap-2">
                        {icon}
                        <p className="min-w-0 flex-1 text-sm font-medium text-gray-900 dark:text-white">{title}</p>
                        {running ? (
                            <button
                                ref={cancelRef}
                                type="button"
                                onClick={cancel}
                                className={`rounded-md px-2.5 py-1 text-xs font-medium focus:outline-none focus-visible:ring-2 ${neutralButtonClass}`}
                            >
                                Cancel
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={dismiss}
                                aria-label="Dismiss"
                                className="rounded-md p-1 text-gray-500 hover:bg-gray-200 hover:text-gray-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 dark:text-gray-400 dark:hover:bg-gray-600 dark:hover:text-white"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        )}
                    </div>
                    {detail}
                </div>
            )}
        </>
    );
}
