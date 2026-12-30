/** Undo for settings. Quick successive changes are one step, from the first value to the last. */

import { useUndoRedoStore } from "../store/undoRedo";
import { useSettingsStore } from "../store/settings";
import { gameModule } from "@/games/registry";
import { projectGameOf } from "@/games/legacy";
import { filterKey } from "./sortAndFilterUtils";

// Interface state, such as panel widths, is not undoable
export type UndoableSettingKey =
    | "pageSizePreset"
    | "pageOrientation"
    | "columns"
    | "rows"
    | "bleedEdgeWidth"
    | "bleedEdge"
    | "darkenMode"
    | "guideColor"
    | "guideWidth"
    | "cardSpacingMm"
    | "cardPositionX"
    | "cardPositionY"
    | "useCustomBackOffset"
    | "cardBackPositionX"
    | "cardBackPositionY"
    | "dpi"
    | "pdfImageQuality"
    | "cutLineStyle"
    | "perCardGuideStyle"
    | "guidePlacement"
    | "globalLanguage"
    | "sortBy"
    | "sortOrder"
    | "filterManaCost"
    | "filterColors"
    | "filterTypes"
    | "filterCategories"
    | "filterFeatures"
    | "filterMatchType"
    | "filterByFacet"
    | "bleedEdgeUnit"
    | "withBleedSourceAmount"
    | "withBleedTargetMode"
    | "withBleedTargetAmount"
    | "noBleedTargetMode"
    | "noBleedTargetAmount"
    | "bleedFill"
    | "bleedSolidMode"
    | "bleedSolidColor"
    | "keepTransparency"
    | "resampleFilter"
    | "cardSizeUnit"
    | "pictureFit"
    | "darkenContrast"
    | "darkenEdgeWidth"
    | "darkenAmount"
    | "darkenBrightness"
    | "darkenAutoDetect"
    | "cutGuideLengthMm"
    | "perCardBackOffsets"
    | "registrationMarks"
    | "registrationMarksPortrait"
    | "darkenApplyToScryfall"
    | "darkenApplyToMpc"
    | "darkenApplyToUploads"
    | "darkenApplyToCardbacks"
    | "twoSidedPrinting"
    | "twoSidedProfileId"
    | "twoSidedBacks"
    | "twoSidedBackGuides";

/** Ids of the game filters stored in each setting. */
const GAME_FILTER_OF_SETTING: Partial<Record<UndoableSettingKey, readonly string[]>> = {
    filterManaCost: ["manaValue"],
    filterColors: ["colors", "energyType"],
};

/** Named after the filter of the project's game ("mana value filter", "energy type filter"); undefined for other settings. */
function filterDescription(key: UndoableSettingKey): string | undefined {
    const ids = GAME_FILTER_OF_SETTING[key];
    if (!ids) return undefined;
    const filters = gameModule(projectGameOf(useSettingsStore.getState())).pageFilters;
    const label = filters.find((filter) => ids.includes(filter.id))?.label;
    return label ? `${label.toLowerCase()} filter` : undefined;
}

const settingDescriptions: Record<UndoableSettingKey, string> = {
    pageSizePreset: "page size",
    pageOrientation: "page orientation",
    columns: "columns",
    rows: "rows",
    bleedEdgeWidth: "bleed width",
    bleedEdge: "bleed edge",
    darkenMode: "darken mode",
    guideColor: "guide color",
    guideWidth: "guide width",
    cardSpacingMm: "card spacing",
    cardPositionX: "card position X",
    cardPositionY: "card position Y",
    useCustomBackOffset: "separate back offset",
    cardBackPositionX: "back card position X",
    cardBackPositionY: "back card position Y",
    dpi: "DPI",
    pdfImageQuality: "PDF image quality",
    cutLineStyle: "cut line style",
    perCardGuideStyle: "per-card guide style",
    guidePlacement: "guide placement",
    globalLanguage: "language",
    sortBy: "sort by",
    sortOrder: "sort order",
    filterManaCost: "cost filter",
    filterColors: "colour group filter",
    filterTypes: "type filter",
    filterCategories: "category filter",
    filterFeatures: "feature filter",
    filterMatchType: "filter match type",
    filterByFacet: "filters",
    bleedEdgeUnit: "bleed unit",
    withBleedSourceAmount: "provided bleed amount",
    withBleedTargetMode: "bleed generation mode",
    withBleedTargetAmount: "target bleed width",
    noBleedTargetMode: "bleed generation mode",
    noBleedTargetAmount: "target bleed width",
    bleedFill: "bleed fill",
    bleedSolidMode: "bleed colour source",
    bleedSolidColor: "bleed colour",
    keepTransparency: "transparent areas",
    resampleFilter: "picture filter",
    cardSizeUnit: "card size unit",
    pictureFit: "picture fit",
    darkenContrast: "darken contrast",
    darkenEdgeWidth: "darken edge width",
    darkenAmount: "darken amount",
    darkenBrightness: "darken brightness",
    darkenAutoDetect: "auto detect darkness",
    cutGuideLengthMm: "cut guide length",
    perCardBackOffsets: "card back offsets",
    registrationMarks: "registration marks",
    registrationMarksPortrait: "registration marks (portrait)",
    darkenApplyToScryfall: "darken on catalogue pictures",
    darkenApplyToMpc: "darken on community pictures",
    darkenApplyToUploads: "darken apply to User Uploads",
    darkenApplyToCardbacks: "darken apply to Cardbacks",
    twoSidedPrinting: "two-sided printing",
    twoSidedProfileId: "printer profile",
    twoSidedBacks: "card backs",
    twoSidedBackGuides: "cut guide sides",
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SettingValue = any;

/** The same for the filters in `filterByFacet` ("type filter"); undefined unless exactly one changed. */
function ownFilterDescription(key: UndoableSettingKey, before: SettingValue, after: SettingValue): string | undefined {
    if (key !== "filterByFacet") return undefined;
    const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((filter) => JSON.stringify(before[filter]) !== JSON.stringify(after[filter]));
    if (changed.length !== 1) return undefined;
    const game = gameModule(projectGameOf(useSettingsStore.getState()));
    const label = game.pageFilters.find((filter) => filterKey(game.id, filter.id) === changed[0])?.label;
    return label ? `${label.toLowerCase()} filter` : undefined;
}

interface PendingChange {
    initialValue: SettingValue;
    timeoutId: ReturnType<typeof setTimeout>;
}

const pendingChanges = new Map<UndoableSettingKey, PendingChange>();

const DEBOUNCE_DELAY = 500; // ms

function commitPendingChange(key: UndoableSettingKey): void {
    const pending = pendingChanges.get(key);
    if (!pending) return;

    pendingChanges.delete(key);

    const currentValue = useSettingsStore.getState()[key];

    if (JSON.stringify(pending.initialValue) === JSON.stringify(currentValue)) return;

    const description = filterDescription(key) ?? ownFilterDescription(key, pending.initialValue, currentValue) ?? settingDescriptions[key] ?? key;
    const setterName = `set${key.charAt(0).toUpperCase()}${key.slice(1)}` as keyof ReturnType<typeof useSettingsStore.getState>;

    useUndoRedoStore.getState().pushAction({
        type: "CHANGE_SETTING",
        description: `Change ${description}`,
        undo: async () => {
            const setter = useSettingsStore.getState()[setterName];
            if (typeof setter === "function") {
                (setter as (value: SettingValue) => void)(pending.initialValue);
            }
        },
        redo: async () => {
            const setter = useSettingsStore.getState()[setterName];
            if (typeof setter === "function") {
                (setter as (value: SettingValue) => void)(currentValue);
            }
        },
    });
}

export function recordSettingChange(
    key: UndoableSettingKey,
    oldValue: SettingValue
): void {
    if (useUndoRedoStore.getState().isPerformingAction) return;
    followTheHistory();

    const existing = pendingChanges.get(key);

    if (existing) {
        clearTimeout(existing.timeoutId);
        existing.timeoutId = setTimeout(() => commitPendingChange(key), DEBOUNCE_DELAY);
    } else {
        const timeoutId = setTimeout(() => commitPendingChange(key), DEBOUNCE_DELAY);
        pendingChanges.set(key, {
            initialValue: oldValue,
            timeoutId,
        });
    }
}

type SettingsState = ReturnType<typeof useSettingsStore.getState>;

interface PendingGroup {
    keys: readonly (keyof SettingsState)[];
    description: string;
    initial: Record<string, SettingValue>;
    /** Absent while the group is held open: the step is recorded on release */
    timeoutId?: ReturnType<typeof setTimeout>;
}

const pendingGroups = new Map<string, PendingGroup>();
/** Number of holds on each group (holdSettingGroup) */
const heldGroups = new Map<string, number>();

function pickSettings(keys: readonly (keyof SettingsState)[]): Record<string, SettingValue> {
    const state = useSettingsStore.getState();
    return Object.fromEntries(keys.map((k) => [k, state[k]]));
}

/** The history needs the number of pending groups because Undo is enabled for them too. */
function tellHistory(): void {
    useUndoRedoStore.getState().setPendingSteps?.(pendingGroups.size);
}

function commitPendingGroup(group: string): void {
    const pending = pendingGroups.get(group);
    if (!pending) return;
    pendingGroups.delete(group);
    tellHistory();
    const final = pickSettings(pending.keys);
    if (JSON.stringify(pending.initial) === JSON.stringify(final)) return;
    useUndoRedoStore.getState().pushAction({
        type: "CHANGE_SETTING",
        description: `Change ${pending.description}`,
        undo: async () => {
            useSettingsStore.setState(pending.initial as Partial<SettingsState>);
        },
        redo: async () => {
            useSettingsStore.setState(final as Partial<SettingsState>);
        },
    });
}

/**
 * Records a change of several settings (the card size and the grid it affects) as one undo step,
 * debounced like a single one. Call it before the store changes: it reads the old values of `keys`.
 */
export function recordSettingGroupChange(group: string, description: string, keys: readonly (keyof SettingsState)[]): void {
    if (useUndoRedoStore.getState().isPerformingAction) return;
    followTheHistory();
    const held = heldGroups.has(group);
    const existing = pendingGroups.get(group);
    if (existing) {
        clearTimeout(existing.timeoutId);
        existing.timeoutId = held ? undefined : setTimeout(() => commitPendingGroup(group), DEBOUNCE_DELAY);
        return;
    }
    pendingGroups.set(group, {
        keys,
        description,
        initial: pickSettings(keys),
        timeoutId: held ? undefined : setTimeout(() => commitPendingGroup(group), DEBOUNCE_DELAY),
    });
    tellHistory();
}

function commitGroupNow(group: string): void {
    const pending = pendingGroups.get(group);
    if (!pending) return;
    clearTimeout(pending.timeoutId);
    commitPendingGroup(group);
}

/** Call it before a change of the same settings that must be a separate undo step (a change of game after one of card size). */
export function recordPendingSettingGroupNow(group: string): void {
    commitGroupNow(group);
}

/**
 * Makes every change of the group until the returned function is called one undo step, whatever the
 * pauses between them (a size typed digit by digit). A change already pending is recorded first, as a
 * separate step. Holds can nest: the step is recorded at the last release. Releasing twice is safe.
 */
export function holdSettingGroup(group: string): () => void {
    followTheHistory();
    if (!heldGroups.has(group)) commitGroupNow(group);
    heldGroups.set(group, (heldGroups.get(group) ?? 0) + 1);
    let released = false;
    return () => {
        if (released) return;
        released = true;
        const left = (heldGroups.get(group) ?? 1) - 1;
        if (left > 0) {
            heldGroups.set(group, left);
            return;
        }
        heldGroups.delete(group);
        commitGroupNow(group);
    };
}

/**
 * Registers with the history, once:
 * - before an undo or redo, pending groups are recorded, so that the undo reverts them; held groups stay open
 * - when the history is cleared (another project is opened), pending changes are dropped with it
 */
let followingHistory = false;
function followTheHistory(): void {
    if (followingHistory) return;
    const history = useUndoRedoStore.getState();
    if (!history.onBeforeRun || !history.onClear) return;
    followingHistory = true;
    history.onBeforeRun(() => {
        for (const group of [...pendingGroups.keys()]) commitGroupNow(group);
    });
    history.onClear(dropPendingSettingChanges);
}

/** Discards all pending changes and holds without recording them. */
export function dropPendingSettingChanges(): void {
    for (const pending of pendingChanges.values()) clearTimeout(pending.timeoutId);
    pendingChanges.clear();
    for (const pending of pendingGroups.values()) clearTimeout(pending.timeoutId);
    pendingGroups.clear();
    heldGroups.clear();
    tellHistory();
}
