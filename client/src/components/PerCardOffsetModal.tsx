import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Download, Eye, Undo2, X } from "lucide-react";
import { useSettingsStore } from "@/store/settings";
import { settingsToCuttingTemplate, downloadCuttingTemplatePDF, generateCuttingTemplatePDFBlob } from "@/helpers/exportCuttingTemplate";
import { CONSTANTS } from "@/constants/commonConstants";
import { Dialog } from "@/components/TwoSided/common/Dialog";
import { NumberField } from "@/components/TwoSided/common/NumberField";
import { revealNearest } from "@/components/common/revealNearest";
import { focusRing, ghostButton, hintClass, labelClass, neutralButton, primaryButton } from "@/components/TwoSided/common/styles";

const S = {
    title: "Adjust single positions",
    close: "Close",
    lead: "Move the back of one position on the sheet, when only that one lands off.",
    positions: "Positions on the sheet",
    pickHint: "Choose a position to move its back.",
    multiHint: "Ctrl+click (⌘+click on a Mac) chooses more than one.",
    position: (n: number) => `Position ${n}`,
    several: (n: number) => `${n} positions`,
    place: (row: number, col: number) => `Row ${row}, column ${col}`,
    severalNote: "They all take these values.",
    positionLabel: (n: number, row: number, col: number, moved: boolean) =>
        `Position ${n}, row ${row}, column ${col}${moved ? ", moved" : ""}`,
    moved: "Moved",
    across: "Across (mm)",
    down: "Down (mm)",
    turn: "Turn (degrees)",
    direction: "Plus moves the back right, down and clockwise, as you look at the back.",
    stepUp: (label: string) => `Increase ${label}`,
    stepDown: (label: string) => `Decrease ${label}`,
    resetSelected: "Put back in place",
    resetAll: "Reset all positions",
    preview: "Preview test PDF",
    backToPositions: "Back to the positions",
    download: "Download test PDF",
    cutGuides: "Cut guides in the test PDF",
    previewTitle: "Test PDF",
    making: "Making the preview…",
    done: "Done",
};

interface PerCardOffsetModalProps {
    isOpen: boolean;
    onClose: () => void;
}

type Offset = { x: number; y: number; rotation: number };
const ZERO: Offset = { x: 0, y: 0, rotation: 0 };

/** A number field and a slider for the same value; a double click on the slider resets it to 0. */
function OffsetControl({ label, value, onChange, sliderMin, sliderMax, fieldLimit }: {
    label: string;
    value: number;
    onChange: (v: number) => void;
    sliderMin: number;
    sliderMax: number;
    fieldLimit: number;
}) {
    return (
        <div className="flex flex-col gap-1.5">
            <NumberField
                label={label}
                value={value}
                onCommit={onChange}
                step={0.1}
                min={-fieldLimit}
                max={fieldLimit}
                increaseLabel={S.stepUp(label)}
                decreaseLabel={S.stepDown(label)}
            />
            <input
                type="range"
                aria-label={label}
                min={sliderMin}
                max={sliderMax}
                step={0.1}
                value={Math.max(sliderMin, Math.min(sliderMax, value))}
                onChange={(e) => onChange(Number(e.target.value))}
                onDoubleClick={() => onChange(0)}
                className="editor-slider w-full"
            />
        </div>
    );
}

/** Moves the backs of single positions of the sheet, in addition to the project's back offset. */
export function PerCardOffsetModal({ isOpen, onClose }: PerCardOffsetModalProps) {
    const ids = useId();
    const columns = useSettingsStore((state) => state.columns);
    const rows = useSettingsStore((state) => state.rows);
    const cardWidthMm = useSettingsStore((state) => state.cardWidthMm);
    const cardHeightMm = useSettingsStore((state) => state.cardHeightMm);
    const cardCornerRadiusMm = useSettingsStore((state) => state.cardCornerRadiusMm);
    const bleedEdge = useSettingsStore((state) => state.bleedEdge);
    const bleedEdgeWidth = useSettingsStore((state) => state.bleedEdgeWidth);
    const bleedEdgeUnit = useSettingsStore((state) => state.bleedEdgeUnit);
    const perCardBackOffsets = useSettingsStore((state) => state.perCardBackOffsets);
    const bulkSetPerCardBackOffsets = useSettingsStore((state) => state.bulkSetPerCardBackOffsets);
    const clearPerCardBackOffsets = useSettingsStore((state) => state.clearPerCardBackOffsets);

    // For the test PDF
    const pageWidth = useSettingsStore((state) => state.pageWidth);
    const pageHeight = useSettingsStore((state) => state.pageHeight);
    const pageUnit = useSettingsStore((state) => state.pageSizeUnit);
    const pageOrientation = useSettingsStore((state) => state.pageOrientation);
    const cardSpacingMm = useSettingsStore((state) => state.cardSpacingMm);
    const cardPositionX = useSettingsStore((state) => state.cardPositionX);
    const cardPositionY = useSettingsStore((state) => state.cardPositionY);

    const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
    const [lastSelectedIndex, setLastSelectedIndex] = useState<number | null>(null);
    const [includeCutGuides, setIncludeCutGuides] = useState(true);
    const [previewUrl, setPreviewUrl] = useState<string | null>(null);
    const [viewMode, setViewMode] = useState<"edit" | "preview">("edit");
    const controlsRef = useRef<HTMLElement>(null);
    const gridRef = useRef<HTMLDivElement>(null);

    useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

    const handleClose = useCallback(() => {
        setPreviewUrl(null);
        setViewMode("edit");
        onClose();
    }, [onClose]);

    const bleedMm = bleedEdge ? (bleedEdgeUnit === "in" ? bleedEdgeWidth * CONSTANTS.MM_PER_IN : bleedEdgeWidth) : 0;
    const slotWidthMm = cardWidthMm + 2 * bleedMm;
    const slotHeightMm = cardHeightMm + 2 * bleedMm;

    const gridPositions = useMemo(() => {
        const positions: Array<{ index: number; row: number; col: number }> = [];
        for (let row = 0; row < rows; row++) {
            for (let col = 0; col < columns; col++) positions.push({ index: row * columns + col, row, col });
        }
        return positions;
    }, [rows, columns]);

    const toggleSelection = useCallback((index: number, multiSelect: boolean) => {
        setSelectedIndices((prev) => {
            const next = new Set(prev);
            if (multiSelect) {
                if (next.has(index)) next.delete(index);
                else next.add(index);
            } else {
                next.clear();
                next.add(index);
            }
            return next;
        });
        setLastSelectedIndex(index);
    }, []);

    // The position whose values are shown: the one selected last, if it still is
    const displayIndex = useMemo(() => {
        if (lastSelectedIndex !== null && selectedIndices.has(lastSelectedIndex)) return lastSelectedIndex;
        if (selectedIndices.size > 0) return selectedIndices.values().next().value ?? null;
        return null;
    }, [selectedIndices, lastSelectedIndex]);

    // On mobile the values are below the grid: scrolls to them, keeping the selected position in view
    useEffect(() => {
        if (displayIndex === null) return;
        revealNearest(controlsRef.current, gridRef.current?.querySelector<HTMLElement>(`[data-position="${displayIndex}"]`));
    }, [displayIndex]);

    const selectedOffset: Offset = (displayIndex !== null ? perCardBackOffsets[displayIndex] : null) ?? ZERO;

    // Every selected position takes all the values shown, not only the changed one, in one undo step
    const handleOffsetChange = useCallback((field: keyof Offset, value: number) => {
        if (selectedIndices.size === 0 || displayIndex === null) return;
        const currentBase = perCardBackOffsets[displayIndex] ?? ZERO;
        bulkSetPerCardBackOffsets(Array.from(selectedIndices), { ...currentBase, [field]: value });
    }, [selectedIndices, displayIndex, perCardBackOffsets, bulkSetPerCardBackOffsets]);

    const handleResetCurrent = useCallback(() => {
        if (selectedIndices.size === 0) return;
        bulkSetPerCardBackOffsets(Array.from(selectedIndices), ZERO);
    }, [selectedIndices, bulkSetPerCardBackOffsets]);

    const handleResetAll = useCallback(() => {
        clearPerCardBackOffsets();
        setSelectedIndices(new Set());
        setLastSelectedIndex(null);
    }, [clearPerCardBackOffsets]);

    const templateSettings = useCallback(() => {
        const settings = settingsToCuttingTemplate(
            pageWidth, pageHeight, pageUnit, columns, rows,
            bleedEdge, bleedEdgeWidth, bleedEdgeUnit,
            cardSpacingMm, cardPositionX, cardPositionY,
            pageOrientation === "portrait",
            { widthMm: cardWidthMm, heightMm: cardHeightMm, cornerRadiusMm: cardCornerRadiusMm },
        );
        settings.perCardOffsets = perCardBackOffsets;
        settings.includeCutGuides = includeCutGuides;
        return settings;
    }, [
        pageWidth, pageHeight, pageUnit, pageOrientation, columns, rows,
        bleedEdge, bleedEdgeWidth, bleedEdgeUnit,
        cardSpacingMm, cardPositionX, cardPositionY,
        perCardBackOffsets, includeCutGuides,
        cardWidthMm, cardHeightMm, cardCornerRadiusMm,
    ]);

    const handleExportTemplate = useCallback(async () => {
        await downloadCuttingTemplatePDF(templateSettings());
    }, [templateSettings]);

    const handlePreviewTemplate = useCallback(async () => {
        setViewMode("preview");
        const blob = await generateCuttingTemplatePDFBlob(templateSettings());
        setPreviewUrl(URL.createObjectURL(blob));
    }, [templateSettings]);

    const handleClosePreview = useCallback(() => {
        setPreviewUrl(null);
        setViewMode("edit");
    }, []);

    const titleId = `${ids}-title`;
    const positionsId = `${ids}-positions`;
    const count = selectedIndices.size;
    const single = count === 1 && displayIndex !== null;
    const anyMoved = Object.values(perCardBackOffsets).some((o) => o && (o.x !== 0 || o.y !== 0 || o.rotation !== 0));

    return (
        <Dialog open={isOpen} onClose={handleClose} labelledBy={titleId} fullOnPhone widthClass="max-w-[1000px]">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-gray-200 py-2 pr-2 pl-5 max-sm:pl-4 dark:border-gray-600">
                <h2 id={titleId} className="text-lg font-semibold text-gray-900 dark:text-white">{S.title}</h2>
                <button
                    type="button"
                    aria-label={S.close}
                    onClick={handleClose}
                    className={`inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-600 dark:hover:text-white ${focusRing}`}
                >
                    <X className="size-5" aria-hidden="true" />
                </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                {viewMode === "preview" ? (
                    <div className="flex h-full min-h-[60vh] p-4">
                        {previewUrl ? (
                            <iframe src={`${previewUrl}#navpanes=0&view=Fit`} className="min-h-[60vh] w-full flex-1 rounded bg-white" title={S.previewTitle} />
                        ) : (
                            <p className={`m-auto ${hintClass}`} role="status">{S.making}</p>
                        )}
                    </div>
                ) : (
                    <div className="grid gap-6 p-5 max-sm:gap-5 max-sm:p-4 md:grid-cols-[minmax(0,1fr)_19rem]">
                        <section aria-labelledby={positionsId} className="min-w-0">
                            <h3 id={positionsId} className={labelClass}>{S.positions}</h3>
                            <p className={`mt-0.5 ${hintClass}`}>
                                {S.lead} <span className="pointer-coarse:hidden">{S.multiHint}</span>
                            </p>
                            <div
                                ref={gridRef}
                                className="mx-auto mt-3 grid max-w-(--grid-max) gap-2 max-sm:max-w-(--grid-max-phone)"
                                style={{
                                    gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                                    // Smaller on mobile, so that the values below are in view
                                    ["--grid-max" as string]: `${columns * 150 + (columns - 1) * 8}px`,
                                    ["--grid-max-phone" as string]: `${columns * 88 + (columns - 1) * 8}px`,
                                }}
                            >
                                {gridPositions.map(({ index, row, col }) => {
                                    const offset = perCardBackOffsets[index];
                                    const moved = !!offset && (offset.x !== 0 || offset.y !== 0 || offset.rotation !== 0);
                                    const isSelected = selectedIndices.has(index);
                                    return (
                                        <button
                                            key={index}
                                            type="button"
                                            data-position={index}
                                            aria-pressed={isSelected}
                                            aria-label={S.positionLabel(index + 1, row + 1, col + 1, moved)}
                                            onClick={(e) => toggleSelection(index, e.ctrlKey || e.metaKey)}
                                            className={`relative flex min-h-11 flex-col items-center justify-center rounded-lg border-2 transition-colors ${focusRing} ${isSelected
                                                ? "border-blue-600 bg-blue-50 text-blue-800 ring-2 ring-blue-600/40 dark:border-blue-400 dark:bg-blue-500/20 dark:text-white"
                                                : moved
                                                    ? "border-amber-500 bg-amber-50 text-gray-800 hover:border-amber-600 dark:border-amber-400 dark:bg-amber-400/10 dark:text-gray-100"
                                                    : "border-gray-300 bg-white text-gray-700 hover:border-gray-400 dark:border-gray-500 dark:bg-gray-800 dark:text-gray-200 dark:hover:border-gray-400"
                                            }`}
                                            style={{ aspectRatio: `${slotWidthMm} / ${slotHeightMm}` }}
                                        >
                                            <span aria-hidden="true" className="text-2xl font-semibold tabular-nums">{index + 1}</span>
                                            {moved && (
                                                <span aria-hidden="true" className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                                                    <span className="size-2 rounded-full bg-amber-500" />
                                                    {S.moved}
                                                </span>
                                            )}
                                        </button>
                                    );
                                })}
                            </div>
                        </section>

                        <section ref={controlsRef} aria-live="polite" className="flex min-w-0 flex-col gap-4 md:border-l md:border-gray-200 md:pl-6 md:dark:border-gray-600">
                            {count > 0 ? (
                                <>
                                    <div>
                                        <h3 className="text-base font-semibold text-gray-900 dark:text-white">
                                            {single ? S.position(displayIndex + 1) : S.several(count)}
                                        </h3>
                                        <p className={hintClass}>
                                            {single ? S.place(Math.floor(displayIndex / columns) + 1, (displayIndex % columns) + 1) : S.severalNote}
                                        </p>
                                    </div>
                                    <OffsetControl label={S.across} value={selectedOffset.x} onChange={(v) => handleOffsetChange("x", v)} sliderMin={-10} sliderMax={10} fieldLimit={50} />
                                    <OffsetControl label={S.down} value={selectedOffset.y} onChange={(v) => handleOffsetChange("y", v)} sliderMin={-10} sliderMax={10} fieldLimit={50} />
                                    <OffsetControl label={S.turn} value={selectedOffset.rotation} onChange={(v) => handleOffsetChange("rotation", v)} sliderMin={-360} sliderMax={360} fieldLimit={360} />
                                    <p className={hintClass}>{S.direction}</p>
                                    <button type="button" className={`${ghostButton()} -ml-3 self-start`} onClick={handleResetCurrent}>
                                        <Undo2 className="size-3.5" aria-hidden="true" />
                                        {S.resetSelected}
                                    </button>
                                </>
                            ) : (
                                <p className={`${hintClass} md:mt-7`}>{S.pickHint}</p>
                            )}
                        </section>
                    </div>
                )}
            </div>

            <div className="grid shrink-0 grid-cols-2 items-center gap-2 border-t border-gray-200 px-5 py-3 max-sm:px-4 sm:flex sm:flex-wrap dark:border-gray-600">
                {viewMode === "edit" ? (
                    <>
                        <button type="button" className={neutralButton("sm")} onClick={() => { void handlePreviewTemplate(); }}>
                            <Eye className="size-3.5" aria-hidden="true" />
                            {S.preview}
                        </button>
                        <button type="button" className={neutralButton("sm")} onClick={() => { void handleExportTemplate(); }}>
                            <Download className="size-3.5" aria-hidden="true" />
                            {S.download}
                        </button>
                        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[13px] text-gray-900 select-none sm:min-h-0 dark:text-white">
                            <input
                                type="checkbox"
                                checked={includeCutGuides}
                                onChange={(e) => setIncludeCutGuides(e.target.checked)}
                                className="size-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500 dark:border-gray-500 dark:bg-gray-700"
                            />
                            {S.cutGuides}
                        </label>
                    </>
                ) : (
                    <button type="button" className={`${neutralButton("sm")} col-span-2`} onClick={handleClosePreview}>{S.backToPositions}</button>
                )}
                {viewMode === "edit" && (
                    <button type="button" className={`${ghostButton()} justify-self-end sm:ml-auto`} onClick={handleResetAll} disabled={!anyMoved}>
                        {S.resetAll}
                    </button>
                )}
                <button type="button" className={`${primaryButton("sm")} col-span-2 sm:min-w-24 ${viewMode === "preview" ? "sm:ml-auto" : ""}`} onClick={handleClose}>{S.done}</button>
            </div>
        </Dialog>
    );
}
