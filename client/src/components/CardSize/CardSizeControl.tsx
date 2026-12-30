import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Select } from "flowbite-react";
import { NumberInput } from "@/components/common/NumberInput";
import { hintClass, labelClass, linkButton } from "@/components/TwoSided/common/styles";
import { revealSettingsSection } from "@/components/TwoSided/panel/reveal";
import { cardSizeOf, holdCardSizeUndoStep, pageSizeMmOf, projectBleedMmOf, useSettingsStore } from "@/store/settings";
import { useProjectStore } from "@/store/projectStore";
import {
    CARD_SIZE_PRESETS, cardSizePreset, matchPreset, maxCardSizeMm, maxCornerRadiusMm, usualCardSize, validateCardSize,
    type CardSize, type CardSizePresetId, type CardSizeProblem, type CardSizeUnit,
} from "@/helpers/cardSize";
import {
    convertTexts, evaluateTexts, fieldSteps, lengthText, limitText, limitsText, pageName, presetLabel, problemField, problemText,
    sizeText, sizeTexts, sizeUnit, textsToSize, type CardSizeField, type FieldTexts,
} from "./format";
import { gameIdentity } from "@/games/descriptions";
import { noticeStillHolds, useGameChangeNoticeStore } from "@/store/gameChangeNotice";
import { useOtherShapeCount } from "./useOtherShapeCount";
import { PICTURE_FIT_FOCUS_SELECTOR } from "./PictureFitChoice";
import { cardSizeStrings as S } from "./strings";

/** Pause in typing after which a custom size is applied, or its problem shown. */
export const CUSTOM_SIZE_DELAY_MS = 800;

const errorClass = "text-xs font-medium text-yellow-800 dark:text-yellow-200";
const invalidFieldClass = "[&_input]:border-yellow-400 dark:[&_input]:border-yellow-500";
// Touch targets are at least 44 px tall
const touchSelect = "pointer-coarse:[&_select]:min-h-11";

/** Identifies the settings the control shows, to detect changes made elsewhere. */
const keyOf = (project: string | null | undefined, preset: CardSizePresetId, size: CardSize, unit: CardSizeUnit) =>
    `${project ?? ""}|${preset}|${size.widthMm}|${size.heightMm}|${size.cornerRadiusMm}|${unit}`;

function currentKey(): string {
    const s = useSettingsStore.getState();
    return keyOf(useProjectStore.getState().currentProjectId, s.cardSizePreset, cardSizeOf(s), s.cardSizeUnit);
}

/**
 * Applies the typed size. Returns the problem (and changes nothing), or null once applied.
 * `beforeSet` receives the key the settings are about to take.
 */
function applyTexts(t: FieldTexts, inUnit: CardSizeUnit, beforeSet?: (key: string) => void): CardSizeProblem | null {
    const s = useSettingsStore.getState();
    const result = evaluateTexts(t, inUnit, cardSizeOf(s), pageSizeMmOf(s), projectBleedMmOf(s));
    if (result.problem) return result.problem;
    const next = result.size;
    beforeSet?.(keyOf(useProjectStore.getState().currentProjectId, matchPreset(next.widthMm, next.heightMm, next.cornerRadiusMm), next, s.cardSizeUnit));
    return s.setCardSize(next);
}

/** Typing not applied yet: the texts, their unit, and the settings they were typed over. */
interface Pending {
    texts: FieldTexts;
    unit: CardSizeUnit;
    key: string;
}

/**
 * The project's card size: a menu of presets, plus Custom with its own fields.
 * A custom size is applied when typing pauses, on blur, on Enter or on unmount. A size that
 * cannot be used stays in its field with the reason, and the cards keep their last good size.
 */
export function CardSizeControl({ presetId }: { presetId?: string } = {}) {
    const ids = useId();
    const menuId = presetId ?? `${ids}-preset`;
    const projectId = useProjectStore((s) => s.currentProjectId);
    const activeTcg = useSettingsStore((s) => s.activeTcg);
    const preset = useSettingsStore((s) => s.cardSizePreset);
    const widthMm = useSettingsStore((s) => s.cardWidthMm);
    const heightMm = useSettingsStore((s) => s.cardHeightMm);
    const cornerRadiusMm = useSettingsStore((s) => s.cardCornerRadiusMm);
    const unit = useSettingsStore((s) => s.cardSizeUnit);
    const pageWidth = useSettingsStore((s) => s.pageWidth);
    const pageHeight = useSettingsStore((s) => s.pageHeight);
    const pageSizeUnit = useSettingsStore((s) => s.pageSizeUnit);
    const pageSizePreset = useSettingsStore((s) => s.pageSizePreset);
    const bleedMm = useSettingsStore(projectBleedMmOf);
    const setCardSizePreset = useSettingsStore((s) => s.setCardSizePreset);
    const setCardSizeUnit = useSettingsStore((s) => s.setCardSizeUnit);
    const otherShape = useOtherShapeCount();

    const stored = useMemo<CardSize>(() => ({ widthMm, heightMm, cornerRadiusMm }), [widthMm, heightMm, cornerRadiusMm]);
    const page = useMemo(() => pageSizeMmOf({ pageWidth, pageHeight, pageSizeUnit }), [pageWidth, pageHeight, pageSizeUnit]);
    const words = { page: pageName(pageSizePreset), bleedMm };
    const usualId = usualCardSize(activeTcg);
    const usual = cardSizePreset(usualId)!;
    const usualText = sizeText(usual, usual.definedIn);
    const hasUsual = gameIdentity(activeTcg).usualCardSize !== null;
    // The notice after a change of game already says the usual size does not fit, and why
    const notice = useGameChangeNoticeStore((s) => s.notice);
    const noticeSaysUsual = notice?.kind === "does-not-fit" && noticeStillHolds(notice, { activeTcg, cardWidthMm: widthMm, cardHeightMm: heightMm, cardCornerRadiusMm: cornerRadiusMm });
    const isUsual = matchPreset(widthMm, heightMm, cornerRadiusMm) === usualId;
    // A later change of page, orientation or bleed can make the size in use too large
    const storedProblem = validateCardSize(stored, page, bleedMm);
    const usualFits = validateCardSize(usual, page, bleedMm) === null;

    // The custom fields stay open during editing, even when the typed size matches a preset
    const [editing, setEditing] = useState(preset === "custom");
    // null: the fields show the stored size
    const [texts, setTexts] = useState<FieldTexts | null>(null);
    const [problem, setProblem] = useState<CardSizeProblem | null>(null);
    // The problem of a size chosen in the menu, in that size's unit
    const [presetProblem, setPresetProblem] = useState<{ problem: CardSizeProblem; unit: CardSizeUnit } | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const pending = useRef<Pending | null>(null);
    // The settings this control is about to set, to tell them from a change made elsewhere
    const ownKey = useRef<string | null>(null);

    // A change made elsewhere (undo, redo, another project, a reset, a share link) drops the typed text:
    // it belongs to the previous settings
    const storeKey = keyOf(projectId, preset, stored, unit);
    const [seenKey, setSeenKey] = useState(storeKey);
    const [externalChanges, setExternalChanges] = useState(0);
    if (seenKey !== storeKey) {
        setSeenKey(storeKey);
        if (ownKey.current !== storeKey) {
            setTexts(null);
            setProblem(null);
            setPresetProblem(null);
            setEditing(preset === "custom");
            setExternalChanges((n) => n + 1);
        }
    }
    useEffect(() => { ownKey.current = null; }, [storeKey]);

    const cancelTimer = () => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        pending.current = null;
    };

    // One undo step per editing session: from the first value applied at a pause until blur, Enter or unmount
    const undoStep = useRef<(() => void) | null>(null);
    const endUndoStep = () => {
        undoStep.current?.();
        undoStep.current = null;
    };
    useEffect(() => { if (externalChanges > 0) cancelTimer(); }, [externalChanges]);

    // On unmount, a typed size still waiting for the pause is applied
    useEffect(() => () => {
        if (timer.current) clearTimeout(timer.current);
        const p = pending.current;
        pending.current = null;
        if (p && currentKey() === p.key) applyTexts(p.texts, p.unit);
        undoStep.current?.();
        undoStep.current = null;
    }, []);

    const commit = (t: FieldTexts, inUnit: CardSizeUnit) => {
        cancelTimer();
        const refused = applyTexts(t, inUnit, (key) => { ownKey.current = key; });
        if (refused) ownKey.current = null;
        setProblem(refused);
    };

    // Skipped when the settings changed from elsewhere during the pause
    const firePending = () => {
        timer.current = null;
        const p = pending.current;
        pending.current = null;
        if (p && currentKey() === p.key) {
            if (!undoStep.current) undoStep.current = holdCardSizeUndoStep();
            commit(p.texts, p.unit);
        }
    };

    // Another page or bleed can make a refused size fit, so the typed size is checked again
    const pageKey = `${page.widthMm}|${page.heightMm}|${bleedMm}`;
    const firstPageKey = useRef(true);
    useEffect(() => {
        if (firstPageKey.current) {
            firstPageKey.current = false;
            return;
        }
        setPresetProblem(null);
        if (texts && problem) commit(texts, unit);
        // Only a page or bleed change matters here
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pageKey]);

    const shown = texts ?? sizeTexts(stored, unit);

    const change = (field: CardSizeField, value: string) => {
        const next = { ...shown, [field]: value };
        setTexts(next);
        cancelTimer();
        pending.current = { texts: next, unit, key: storeKey };
        timer.current = setTimeout(firePending, CUSTOM_SIZE_DELAY_MS);
    };

    const flush = () => {
        if (texts) commit(texts, unit);
        endUndoStep();
    };

    const onFieldKey = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter") {
            e.preventDefault();
            flush();
        } else if (e.key === "Escape" && texts) {
            e.preventDefault();
            e.stopPropagation();
            cancelTimer();
            setTexts(null);
            setProblem(null);
        }
    };

    const choosePreset = (id: CardSizePresetId) => {
        cancelTimer();
        setPresetProblem(null);
        if (id === "custom") {
            // Custom starts from the current size, in that size's own unit
            const startUnit = sizeUnit(stored, unit);
            if (startUnit !== unit) useSettingsStore.setState({ cardSizeUnit: startUnit });
            ownKey.current = keyOf(projectId, "custom", stored, startUnit);
            setCardSizePreset("custom");
            setTexts(null);
            setProblem(null);
            setEditing(true);
            return;
        }
        const refused = setCardSizePreset(id);
        if (refused) {
            setPresetProblem({ problem: refused, unit: cardSizePreset(id)!.definedIn });
            return;
        }
        setEditing(false);
        setTexts(null);
        setProblem(null);
    };

    // The clicked link disappears, so the focus moves to the menu
    const chooseUsual = () => {
        choosePreset(usualId);
        document.getElementById(menuId)?.focus();
    };

    const changeUnit = (next: CardSizeUnit) => {
        if (next === unit) return;
        // Typed text is applied first, in the unit it was typed in
        if (timer.current && texts) commit(texts, unit);
        const s = useSettingsStore.getState();
        const now = cardSizeOf(s);
        if (texts) setTexts(convertTexts(texts, unit, next, now));
        ownKey.current = keyOf(projectId, s.cardSizePreset, now, next);
        setCardSizeUnit(next);
    };

    // Shown under the fields: the typed size's problem, else that of the size in use
    const fieldProblem = problem
        ? { problem, text: problemText(problem, unit, words) }
        : storedProblem ? { problem: storedProblem, text: problemText(storedProblem, unit, { ...words, inUse: true }) } : null;
    // Shown under the menu: the chosen preset's problem, else (fields closed) that of the size in use
    const menuProblem = presetProblem
        ? problemText(presetProblem.problem, presetProblem.unit, words)
        : !editing && storedProblem ? problemText(storedProblem, sizeUnit(stored, unit), { ...words, inUse: true }) : null;
    const invalid = fieldProblem ? problemField(fieldProblem.problem) : null;
    const max = maxCardSizeMm(page, bleedMm);
    // The corner limit follows the width and height being typed
    const typed = textsToSize(shown, unit, stored);
    const maxCorner = maxCornerRadiusMm(Number.isFinite(typed.widthMm) ? typed.widthMm : widthMm, Number.isFinite(typed.heightMm) ? typed.heightMm : heightMm);
    const fieldMax: Record<CardSizeField, number> = {
        width: Number(limitText(max.widthMm, unit)),
        height: Number(limitText(max.heightMm, unit)),
        cornerRadius: Number(limitText(maxCorner, unit)),
    };
    const steps = fieldSteps(unit);
    const fieldIds: Record<CardSizeField, string> = { width: `${ids}-w`, height: `${ids}-h`, cornerRadius: `${ids}-r` };
    const limitsId = `${ids}-limits`;
    const errorId = `${ids}-error`;
    const usualTagId = `${ids}-usual`;
    const menuErrorId = `${ids}-preset-error`;
    const storedMm: Record<CardSizeField, number> = { width: widthMm, height: heightMm, cornerRadius: cornerRadiusMm };

    const field = (f: CardSizeField) => (
        <NumberInput
            id={fieldIds[f]}
            decimalText
            className={`w-full ${invalid === f ? invalidFieldClass : ""}`}
            value={shown[f]}
            min={f === "cornerRadius" ? 0 : steps.sideMin}
            max={fieldMax[f]}
            emptyValue={lengthText(storedMm[f], unit)}
            step={f === "cornerRadius" ? steps.corner : steps.side}
            autoComplete="off"
            aria-invalid={invalid === f || undefined}
            aria-describedby={[invalid === f ? errorId : null, f === "cornerRadius" ? null : limitsId].filter(Boolean).join(" ") || undefined}
            onChange={(e) => change(f, e.target.value)}
            onBlur={flush}
            onKeyDown={onFieldKey}
        />
    );
    const fieldLabel = (f: CardSizeField, text: string) => (
        <label htmlFor={fieldIds[f]} className={labelClass}>
            {text}
            <span className="sr-only">{S.inUnit(unit)}</span>
        </label>
    );

    return (
        <div>
            <div className="flex items-baseline justify-between gap-2">
                <label htmlFor={menuId} className="font-medium dark:text-white">{S.label}</label>
                {hasUsual && isUsual && <span id={usualTagId} className={hintClass}>{S.usualTag}</span>}
            </div>
            <Select
                id={menuId}
                className={`mt-1 ${touchSelect}`}
                value={preset}
                onChange={(e) => choosePreset(e.target.value as CardSizePresetId)}
                aria-invalid={(!editing && !!storedProblem) || undefined}
                aria-describedby={[hasUsual && isUsual ? usualTagId : null, menuProblem ? menuErrorId : null].filter(Boolean).join(" ") || undefined}
            >
                {CARD_SIZE_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>{presetLabel(p)}</option>
                ))}
                <option value="custom">{S.custom}</option>
            </Select>

            {editing && (
                <>
                    <div className="mt-3 grid grid-cols-[1fr_min-content_1fr] items-center gap-x-2 gap-y-1">
                        {fieldLabel("width", S.width)}
                        <div />
                        {fieldLabel("height", S.height)}
                        {field("width")}
                        <span aria-hidden="true" className="text-gray-500 dark:text-gray-300">×</span>
                        {field("height")}
                    </div>
                    <div className="mt-3 grid grid-cols-2 items-center gap-x-2 gap-y-1">
                        {fieldLabel("cornerRadius", S.cornerRadius)}
                        <label htmlFor={`${ids}-unit`} className={labelClass}>{S.unit}</label>
                        {field("cornerRadius")}
                        <Select id={`${ids}-unit`} className={touchSelect} value={unit} onChange={(e) => changeUnit(e.target.value as CardSizeUnit)}>
                            <option value="mm">mm</option>
                            <option value="in">in</option>
                        </Select>
                    </div>
                    {/* The error overlays the limits, which keep their space so the layout does not jump */}
                    <div className="mt-2 grid text-xs *:[grid-area:1/1]">
                        <p id={limitsId} className={`text-gray-600 dark:text-gray-300 ${fieldProblem ? "invisible" : ""}`}>
                            {limitsText(page, bleedMm, unit, words.page)}
                        </p>
                        <div aria-live="polite">
                            {fieldProblem && <p id={errorId} className={errorClass}>{fieldProblem.text}</p>}
                        </div>
                    </div>
                </>
            )}

            <div aria-live="polite">
                {menuProblem && <p id={menuErrorId} className={`mt-1.5 ${errorClass}`}>{menuProblem}</p>}
                {hasUsual && !isUsual && !noticeSaysUsual && (
                    <p className={`mt-1.5 ${hintClass}`}>
                        {S.notUsual(usualText)}
                        {usualFits && <button type="button" className={linkButton} onClick={chooseUsual}>{S.backToUsual(usualText)}</button>}
                    </p>
                )}
                {otherShape > 0 && (
                    <p className={`mt-1.5 ${hintClass}`}>
                        {S.otherShape(otherShape)}
                        <button type="button" className={linkButton} onClick={() => revealSettingsSection("card", PICTURE_FIT_FOCUS_SELECTOR)}>
                            {S.otherShapeLink(otherShape)}
                        </button>
                    </p>
                )}
            </div>
        </div>
    );
}
