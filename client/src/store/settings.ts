import { create } from "zustand";
import type { GameId } from "@/games/types";
import { DEFAULT_GAME, gameIdentity } from "@/games/descriptions";
import { projectGameOf } from "@/games/legacy";
import { noticeStillHolds, useGameChangeNoticeStore, type GameChangeNotice } from "./gameChangeNotice";
import { holdSettingGroup, recordPendingSettingGroupNow, recordSettingChange, recordSettingGroupChange } from "../helpers/undoableSettings";
import { useUndoRedoStore } from "./undoRedo";
import { CONSTANTS } from "@/constants/commonConstants";
import { DarkenMode, type BleedFill } from '../../../shared/types';
import { DEFAULT_BLEED_FILL, isBleedFill, normaliseHexColor, type BleedSolidMode } from "@/helpers/bleedFill";
import { DEFAULT_RESAMPLE, isResampleMethod, type ResampleMethod } from "@/helpers/resample/kernel";
import { DEFAULT_RENDER_PARAMS } from "../components/CardCanvas/types";
import type { PrinterProfile } from "@/helpers/duplex/types";
import {
  STANDARD_CARD_SIZE, cardSizePreset, gridAfterCardSizeChange, isCardSizePresetId, matchPreset, maxGrid, sameCardSize,
  sanitiseCardSize, validateCardSize,
  type CardSize, type CardSizePresetId, type CardSizeProblem, type CardSizeUnit, type Grid, type PageSizeMm, type PictureFit,
} from "@/helpers/cardSize";
import { usualPaper } from "@/helpers/usualPaper";
import { usePrinterProfilesStore } from "./printerProfiles";

export type LayoutPreset = "A4" | "A3" | "Letter" | "Tabloid" | "Legal" | "ArchA" | "ArchB" | "SuperB" | "A2" | "A1" | "Custom";
export type PageOrientation = "portrait" | "landscape";

/** "own": each card's own back; "same": the default cardback for all; "blank": nothing. */
export type TwoSidedBacks = "own" | "same" | "blank";
/** Which sides get cut guides in two-sided printing. "hide": fronts only; "show": both sides; "only": backs only. */
export type TwoSidedBackGuides = "hide" | "show" | "only";

export type Store = {
  pageSizeUnit: "mm" | "in";
  pageOrientation: PageOrientation;
  pageSizePreset: LayoutPreset;
  setPageSizePreset: (value: LayoutPreset) => void;
  pageWidth: number;
  pageHeight: number;
  customPageWidth: number;
  customPageHeight: number;
  customPageUnit: "mm" | "in";
  setPageWidth: (value: number) => void;
  setPageHeight: (value: number) => void;
  setPageSizeUnit: (value: "mm" | "in") => void;
  swapPageOrientation: () => void;
  columns: number;
  setColumns: (value: number) => void;
  rows: number;
  setRows: (value: number) => void;
  /** Name of the matching preset, or "custom". Only a label: the size is read from the three values below */
  cardSizePreset: CardSizePresetId;
  cardWidthMm: number;
  cardHeightMm: number;
  cardCornerRadiusMm: number;
  /** Unit of the custom size fields; the stored values are always millimetres */
  cardSizeUnit: CardSizeUnit;
  /** How a picture whose shape differs from the card's is fitted (helpers/cardDimensions.ts) */
  pictureFit: PictureFit;
  /** The grid set by the last card-size change, for the interface to report; null once the user edits columns or rows. */
  gridAdjustedForCardSize: Grid | null;
  /** Applies a preset ("custom" keeps the current numbers). Returns why it cannot be used with the page and bleed, or null when set. */
  setCardSizePreset: (id: CardSizePresetId) => CardSizeProblem | null;
  /** Sets the size (mm) and its matching preset. Returns why it cannot be used, changing nothing, or null when set. */
  setCardSize: (size: CardSize) => CardSizeProblem | null;
  setCardSizeUnit: (unit: CardSizeUnit) => void;
  setPictureFit: (fit: PictureFit) => void;
  bleedEdgeWidth: number;
  setBleedEdgeWidth: (value: number) => void;
  bleedEdge: boolean;
  setBleedEdge: (value: boolean) => void;
  bleedEdgeUnit: 'mm' | 'in';
  setBleedEdgeUnit: (value: 'mm' | 'in') => void;
  // Images with built-in bleed (MPC Autofill, etc.)
  withBleedSourceAmount: number;
  setWithBleedSourceAmount: (value: number) => void;
  withBleedTargetMode: 'global' | 'manual' | 'none';
  setWithBleedTargetMode: (value: 'global' | 'manual' | 'none') => void;
  withBleedTargetAmount: number;
  setWithBleedTargetAmount: (value: number) => void;
  // Images without built-in bleed
  noBleedTargetMode: 'global' | 'manual' | 'none';
  setNoBleedTargetMode: (value: 'global' | 'manual' | 'none') => void;
  noBleedTargetAmount: number;
  setNoBleedTargetAmount: (value: number) => void;
  // How generated bleed is filled (helpers/bleedFill.ts); a card's own bleedFill / bleedFillColor win
  bleedFill: BleedFill;
  setBleedFill: (value: BleedFill) => void;
  /** "border": each card's own border colour; "fixed": bleedSolidColor for all */
  bleedSolidMode: BleedSolidMode;
  setBleedSolidMode: (value: BleedSolidMode) => void;
  /** "#rrggbb" */
  bleedSolidColor: string;
  setBleedSolidColor: (value: string) => void;
  /** Leaves transparent areas of the user's own pictures unprinted, and the bleed next to them (helpers/imageSpecs.ts keepsClearAreas) */
  keepTransparency: boolean;
  setKeepTransparency: (value: boolean) => void;
  /**
   * How pictures are scaled to print resolution (helpers/resample/kernel.ts): "lanczos-sharp" (halo guard
   * and light sharpening; the default), "lanczos", or "bilinear" (GPU sampling).
   */
  resampleFilter: ResampleMethod;
  setResampleFilter: (value: ResampleMethod) => void;
  darkenMode: DarkenMode;
  setDarkenMode: (value: DarkenMode) => void;
  darkenContrast: number;
  setDarkenContrast: (value: number) => void;
  darkenEdgeWidth: number;
  setDarkenEdgeWidth: (value: number) => void;
  darkenAmount: number;
  setDarkenAmount: (value: number) => void;
  darkenBrightness: number;
  setDarkenBrightness: (value: number) => void;
  darkenAutoDetect: boolean;
  setDarkenAutoDetect: (value: boolean) => void;
  darkenApplyToScryfall: boolean;
  setDarkenApplyToScryfall: (value: boolean) => void;
  darkenApplyToMpc: boolean;
  setDarkenApplyToMpc: (value: boolean) => void;
  darkenApplyToUploads: boolean;
  setDarkenApplyToUploads: (value: boolean) => void;
  darkenApplyToCardbacks: boolean;
  setDarkenApplyToCardbacks: (value: boolean) => void;
  guideColor: string;
  setGuideColor: (value: string) => void;
  guideWidth: number;
  setGuideWidth: (value: number) => void;
  zoom: number;
  setZoom: (value: number) => void;
  resetSettings: () => void;
  cardSpacingMm: number;
  setCardSpacingMm: (mm: number) => void;
  cardPositionX: number;
  setCardPositionX: (mm: number) => void;
  cardPositionY: number;
  setCardPositionY: (mm: number) => void;
  useCustomBackOffset: boolean;
  setUseCustomBackOffset: (value: boolean) => void;
  cardBackPositionX: number;
  setCardBackPositionX: (mm: number) => void;
  cardBackPositionY: number;
  setCardBackPositionY: (mm: number) => void;
  // Indexed by grid position
  perCardBackOffsets: Record<number, { x: number; y: number; rotation: number }>;
  setPerCardBackOffset: (index: number, offset: { x: number; y: number; rotation: number }) => void;
  bulkSetPerCardBackOffsets: (indices: number[], offset: { x: number; y: number; rotation: number }) => void;
  clearPerCardBackOffsets: () => void;
  dpi: number;
  setDpi: (value: number) => void;
  /** JPEG 90 %, JPEG 98 % or lossless */
  pdfImageQuality: "smaller" | "high" | "lossless";
  setPdfImageQuality: (value: "smaller" | "high" | "lossless") => void;
  cutLineStyle: 'none' | 'edges' | 'full';
  setCutLineStyle: (value: 'none' | 'edges' | 'full') => void;
  perCardGuideStyle: 'corners' | 'rounded-corners' | 'dashed-corners' | 'dashed-rounded-corners' | 'solid-squared-rect' | 'dashed-squared-rect' | 'dashed-rounded-rect' | 'solid-rounded-rect' | 'none';
  setPerCardGuideStyle: (value: 'corners' | 'rounded-corners' | 'dashed-corners' | 'dashed-rounded-corners' | 'solid-squared-rect' | 'dashed-squared-rect' | 'dashed-rounded-rect' | 'solid-rounded-rect' | 'none') => void;
  guidePlacement: 'inside' | 'outside' | 'center';
  setGuidePlacement: (value: 'inside' | 'outside' | 'center') => void;
  cutGuideLengthMm: number;
  setCutGuideLengthMm: (value: number) => void;
  // For Silhouette Cameo print & cut
  registrationMarks: 'none' | '3' | '4';
  setRegistrationMarks: (value: 'none' | '3' | '4') => void;
  registrationMarksPortrait: boolean;
  setRegistrationMarksPortrait: (value: boolean) => void;
  globalLanguage: string;
  setGlobalLanguage: (lang: string) => void;

  /** "manual", "name", "type", "cmc", "color", "rarity", or the id of a sort declared by the project's game */
  sortBy: string;
  setSortBy: (value: string) => void;
  sortOrder: "asc" | "desc";
  setSortOrder: (value: "asc" | "desc") => void;
  filterManaCost: number[];
  setFilterManaCost: (value: number[]) => void;
  filterColors: string[];
  setFilterColors: (value: string[]) => void;
  filterTypes: string[];
  setFilterTypes: (value: string[]) => void;
  filterCategories: string[];
  setFilterCategories: (value: string[]) => void;
  filterFeatures: string[];
  setFilterFeatures: (value: string[]) => void;

  filterMatchType: "partial" | "exact";
  setFilterMatchType: (value: "partial" | "exact") => void;
  /**
   * Values chosen in the filters games declare, by "<game>.<filter id>" (helpers/sortAndFilterUtils.ts filterKey).
   * Filters with nothing chosen are absent.
   */
  filterByFacet: Record<string, string[]>;
  setFilterByFacet: (value: Record<string, string[]>) => void;
  decklistSortAlpha: boolean;
  setDecklistSortAlpha: (value: boolean) => void;
  showProcessingToasts: boolean;
  setShowProcessingToasts: (value: boolean) => void;
  defaultCardbackId: string;
  setDefaultCardbackId: (id: string) => void;
  /** Used when two-sided printing is off. Never stores "duplex": setting it turns on twoSidedPrinting instead. */
  exportMode: 'fronts' | 'interleaved-all' | 'interleaved-custom' | 'duplex' | 'backs' | 'visible_faces';
  setExportMode: (value: 'fronts' | 'interleaved-all' | 'interleaved-custom' | 'duplex' | 'backs' | 'visible_faces') => void;

  /** The PDF export prints fronts and backs for two-sided printing */
  twoSidedPrinting: boolean;
  setTwoSidedPrinting: (value: boolean) => void;
  /** Null: the default profile of the project's paper */
  twoSidedProfileId: string | null;
  setTwoSidedProfileId: (id: string | null) => void;
  /** Copy of the chosen profile, stored with the project and its share link; kept in sync automatically */
  twoSidedProfileCopy: PrinterProfile | null;
  twoSidedBacks: TwoSidedBacks;
  setTwoSidedBacks: (value: TwoSidedBacks) => void;
  twoSidedBackGuides: TwoSidedBackGuides;
  setTwoSidedBackGuides: (value: TwoSidedBackGuides) => void;

  autoImportTokens: boolean;
  setAutoImportTokens: (enabled: boolean) => void;
  mpcFuzzySearch: boolean;
  setMpcFuzzySearch: (enabled: boolean) => void;
  // Which printing decklist names without a set get (data/scryfall/printing.ts)
  excludeDigitalPrintings: boolean;
  setExcludeDigitalPrintings: (value: boolean) => void;
  includePromoPrintings: boolean;
  setIncludePromoPrintings: (value: boolean) => void;
  /**
   * The picture source chosen per game; games/pictureSource.ts resolves the one in use.
   * Older projects may hold a single `preferredArtSource` instead, read as the first game's entry (games/legacy.ts).
   */
  pictureSourceByGame: Record<string, string>;
  setPictureSource: (game: string, source: string) => void;
  activeTcg: GameId;
  setActiveTcg: (value: GameId) => void;
  /**
   * Changes the project's game as one undo step; the cards are not touched. If the card size is the old
   * game's usual size, it changes to the new game's usual size when that fits the page, and the grid follows.
   * The outcome is reported through store/gameChangeNotice.ts.
   */
  setGame: (game: GameId) => void;
  /**
   * Undoes the card size and grid change made by setGame, as a card-size undo step.
   * Returns why the earlier size no longer fits, changing nothing, or null. The earlier grid is clamped to what fits.
   */
  keepPreviousSize: () => CardSizeProblem | null;
  /** Applies the saved defaults over the current settings, except the project's game and picture sources. */
  setAllSettings: (settings: Partial<Store>) => void;
  /** Replaces all settings: the defaults, then everything the project stores. Nothing of the previous project remains, unknown keys included. */
  loadProjectSettings: (settings: Partial<Store>) => void;
  hasHydrated: boolean;
  setHasHydrated: (value: boolean) => void;
};

/** The card back of new projects. */
export const DEFAULT_CARDBACK_ID = "cardback_builtin_deckcut";

const defaultPageSettings = {
  pageSizeUnit: "in" as "in" | "mm",
  pageOrientation: "portrait" as "portrait" | "landscape",
  pageSizePreset: "Letter" as LayoutPreset,
  pageWidth: 8.5,
  pageHeight: 11,
  customPageWidth: 8.5,
  customPageHeight: 11,
  customPageUnit: "in" as "in" | "mm",
  columns: 3,
  rows: 3,
  cardSizePreset: "standard" as CardSizePresetId,
  cardWidthMm: STANDARD_CARD_SIZE.widthMm as number,
  cardHeightMm: STANDARD_CARD_SIZE.heightMm as number,
  cardCornerRadiusMm: STANDARD_CARD_SIZE.cornerRadiusMm as number,
  cardSizeUnit: "mm" as CardSizeUnit,
  pictureFit: "fill" as PictureFit,
  gridAdjustedForCardSize: null as Grid | null,
  bleedEdgeWidth: 1,
  bleedEdge: true,
  bleedEdgeUnit: "mm" as "mm" | "in",
  // Images with built-in bleed (MPC Autofill, etc.)
  withBleedSourceAmount: 3.175, // 1/8"
  withBleedTargetMode: 'global' as 'global' | 'manual' | 'none',
  withBleedTargetAmount: 3.175, // 1/8"

  // Images without built-in bleed
  noBleedTargetMode: 'global' as 'global' | 'manual' | 'none',
  noBleedTargetAmount: 1,
  bleedFill: DEFAULT_BLEED_FILL.bleedFill as BleedFill,
  bleedSolidMode: DEFAULT_BLEED_FILL.bleedSolidMode as BleedSolidMode,
  bleedSolidColor: DEFAULT_BLEED_FILL.bleedSolidColor,
  keepTransparency: true,
  resampleFilter: DEFAULT_RESAMPLE as ResampleMethod,
  darkenMode: DarkenMode.ContrastEdges,
  darkenContrast: 2.0,
  // Must match the value the cached darkened blobs are rendered with, or exports re-darken every card
  darkenEdgeWidth: DEFAULT_RENDER_PARAMS.darkenEdgeWidth,
  darkenAmount: 1.0,
  darkenBrightness: -50,
  darkenAutoDetect: true,
  darkenApplyToScryfall: true,
  darkenApplyToMpc: false,
  darkenApplyToUploads: false,
  darkenApplyToCardbacks: false,
  guideColor: "#39FF14",
  guideWidth: 1,
  cardSpacingMm: 0,
  cardPositionX: 0,
  cardPositionY: 0,
  useCustomBackOffset: false,
  cardBackPositionX: 0,
  cardBackPositionY: 0,
  perCardBackOffsets: {} as Record<number, { x: number; y: number; rotation: number }>,
  zoom: 1,
  dpi: 900,
  pdfImageQuality: "high" as "smaller" | "high" | "lossless",
  cutLineStyle: "full" as "full" | "edges" | "none",
  perCardGuideStyle: "corners" as "corners" | "rounded-corners" | "solid-rounded-rect" | "dashed-rounded-rect" | "solid-squared-rect" | "dashed-squared-rect" | "none",
  guidePlacement: "outside" as "inside" | "outside",
  cutGuideLengthMm: 6.25,
  registrationMarks: 'none' as 'none' | '3' | '4',
  registrationMarksPortrait: false,
  globalLanguage: "en",

  sortBy: "manual" as string,
  sortOrder: "asc" as "asc" | "desc",
  filterManaCost: [] as number[],
  filterColors: [] as string[],
  filterTypes: [] as string[],
  filterCategories: [] as string[],
  filterFeatures: [] as string[],

  filterMatchType: "partial" as "partial" | "exact",
  filterByFacet: {} as Record<string, string[]>,
  decklistSortAlpha: false,
  showProcessingToasts: true,
  defaultCardbackId: DEFAULT_CARDBACK_ID,
  exportMode: "fronts" as 'fronts' | 'interleaved-all' | 'interleaved-custom' | 'duplex' | 'backs',
  twoSidedPrinting: false,
  twoSidedProfileId: null as string | null,
  twoSidedProfileCopy: null as PrinterProfile | null,
  twoSidedBacks: "own" as TwoSidedBacks,
  twoSidedBackGuides: "hide" as TwoSidedBackGuides,

  autoImportTokens: false,
  mpcFuzzySearch: true,
  excludeDigitalPrintings: true,
  includePromoPrintings: true,
};

const layoutPresetsSizes: Record<
  LayoutPreset,
  { pageWidth: number; pageHeight: number; pageSizeUnit: "in" | "mm" }
> = {
  Letter: { pageWidth: 8.5, pageHeight: 11, pageSizeUnit: "in" },
  Tabloid: { pageWidth: 11, pageHeight: 17, pageSizeUnit: "in" },
  A4: { pageWidth: 210, pageHeight: 297, pageSizeUnit: "mm" },
  A3: { pageWidth: 297, pageHeight: 420, pageSizeUnit: "mm" },
  Legal: { pageWidth: 8.5, pageHeight: 14, pageSizeUnit: "in" },
  ArchA: { pageWidth: 9, pageHeight: 12, pageSizeUnit: "in" },
  ArchB: { pageWidth: 12, pageHeight: 18, pageSizeUnit: "in" },
  SuperB: { pageWidth: 13, pageHeight: 19, pageSizeUnit: "in" },
  A2: { pageWidth: 420, pageHeight: 594, pageSizeUnit: "mm" },
  A1: { pageWidth: 594, pageHeight: 841, pageSizeUnit: "mm" },
  Custom: { pageWidth: 8.5, pageHeight: 11, pageSizeUnit: "in" },
};

/** Page settings of a new browser and after a reset: the usual paper of the user's region, in its own unit. */
export function usualPageSettings(): Partial<Store> {
  const preset = usualPaper();
  const { pageWidth, pageHeight, pageSizeUnit } = layoutPresetsSizes[preset];
  return {
    pageSizePreset: preset, pageWidth, pageHeight, pageSizeUnit,
    customPageWidth: pageWidth, customPageHeight: pageHeight, customPageUnit: pageSizeUnit,
  };
}

/** Obsolete settings, dropped on load so they are not saved again. */
const REMOVED_SETTINGS = [
  "twoSidedBackBleedMm",
] as const;

/** Converts the "duplex" export mode of old projects and share links to twoSidedPrinting, and drops obsolete settings. */
export function migrateTwoSidedSettings<T extends Partial<Store>>(settings: T): T {
  let out = settings;
  if (REMOVED_SETTINGS.some((k) => k in settings)) {
    const copy: Record<string, unknown> = { ...settings };
    for (const k of REMOVED_SETTINGS) delete copy[k];
    out = copy as T;
  }
  if (out.exportMode !== "duplex") return out;
  return { ...out, exportMode: "fronts", twoSidedPrinting: true };
}

/** Project settings that "Reset" leaves alone; a project that does not store them gets these. */
const defaultProjectSettings = {
  activeTcg: DEFAULT_GAME as GameId,
  pictureSourceByGame: {} as Record<string, string>,
};

/**
 * The value of every setting a project does not store. New projects store their card back: one without it dates from
 * when this was the default, and the fingerprints stored by shareSync leave out this value.
 */
export const PROJECT_SETTINGS_DEFAULTS = { ...defaultPageSettings, ...defaultProjectSettings, defaultCardbackId: "cardback_builtin_mtg" };

export function settingsAsLoaded(settings: Partial<Store>) {
  const { hasHydrated: _notASetting, ...loaded } = normaliseCardSizeSettings({ ...PROJECT_SETTINGS_DEFAULTS, ...migrateTwoSidedSettings(settings) });
  return { ...loaded, twoSidedProfileCopy: profileCopyFor(loaded.twoSidedProfileId ?? null, loaded.twoSidedProfileCopy ?? null) };
}

/** Single picture-source preference of older projects (read by games/legacy.ts). */
const OLD_SOURCE_PREFERENCE = "preferredArtSource";

/** Removes the project's game and picture sources, so "Reset to My Defaults" keeps those of the open project. */
export function withoutProjectOnlyKeys<T extends object>(defaults: T): Omit<T, keyof typeof defaultProjectSettings | typeof OLD_SOURCE_PREFERENCE> {
  const applied = { ...defaults } as Record<string, unknown>;
  for (const key of [...Object.keys(defaultProjectSettings), OLD_SOURCE_PREFERENCE]) delete applied[key];
  return applied as Omit<T, keyof typeof defaultProjectSettings | typeof OLD_SOURCE_PREFERENCE>;
}

/**
 * Applied to defaults when they are saved and when a new project takes them: otherwise every new project
 * would treat the old preference as its own choice and ignore the source last used on this device.
 */
export function withoutOldSourcePreference<T extends object>(settings: T): T {
  if (!(OLD_SOURCE_PREFERENCE in settings)) return settings;
  const kept = { ...settings } as Record<string, unknown>;
  delete kept[OLD_SOURCE_PREFERENCE];
  return kept as T;
}

/** Why the card size replaced by a game change does not fit the current page; null when it fits or there is none. */
export function previousSizeProblem(
  notice: GameChangeNotice | null,
  state: Pick<Store, "pageWidth" | "pageHeight" | "pageSizeUnit" | "bleedEdge" | "bleedEdgeWidth" | "bleedEdgeUnit">,
): CardSizeProblem | null {
  if (!notice || notice.kind !== "size-changed") return null;
  const { widthMm, heightMm, cornerRadiusMm } = notice.previous;
  return validateCardSize({ widthMm, heightMm, cornerRadiusMm }, pageSizeMmOf(state), projectBleedMmOf(state));
}

export function cardSizeOf(s: Pick<Store, "cardWidthMm" | "cardHeightMm" | "cardCornerRadiusMm">): CardSize {
  return { widthMm: s.cardWidthMm, heightMm: s.cardHeightMm, cornerRadiusMm: s.cardCornerRadiusMm };
}

export function pageSizeMmOf(s: Pick<Store, "pageWidth" | "pageHeight" | "pageSizeUnit">): PageSizeMm {
  const k = s.pageSizeUnit === "in" ? CONSTANTS.MM_PER_IN : 1;
  return { widthMm: s.pageWidth * k, heightMm: s.pageHeight * k };
}

/** In millimetres; 0 when bleed is off. */
export function projectBleedMmOf(s: Pick<Store, "bleedEdge" | "bleedEdgeWidth" | "bleedEdgeUnit">): number {
  return s.bleedEdge ? s.bleedEdgeWidth * (s.bleedEdgeUnit === "in" ? CONSTANTS.MM_PER_IN : 1) : 0;
}

/** Spread into every change of page, bleed or spacing: the reported grid was computed for the old values. */
const GRID_NOTE_STALE = { gridAdjustedForCardSize: null } as const;

/** Groups all card-size changes until the returned function is called into one undo step, e.g. while a size is typed. */
export function holdCardSizeUndoStep(): () => void {
  return holdSettingGroup(CARD_SIZE_UNDO_GROUP);
}

const CARD_SIZE_UNDO_GROUP = "cardSize";

/** Undone and redone together. */
const CARD_SIZE_UNDO_KEYS = [
  "cardSizePreset", "cardWidthMm", "cardHeightMm", "cardCornerRadiusMm", "columns", "rows", "gridAdjustedForCardSize",
] as const;

const GAME_UNDO_GROUP = "game";

/** Includes the card size, which can follow the game. */
const GAME_UNDO_KEYS = ["activeTcg", ...CARD_SIZE_UNDO_KEYS] as const;

/** The state after a card-size change: size, preset, and the grid according to gridAfterCardSizeChange. */
function withCardSize(state: Store, size: CardSize, preset: CardSizePresetId): Partial<Store> {
  const current = cardSizeOf(state);
  if (sameCardSize(current, size)) return state.cardSizePreset === preset ? {} : { cardSizePreset: preset };
  const page = pageSizeMmOf(state);
  const bleed = projectBleedMmOf(state);
  const grid = gridAfterCardSizeChange(
    { columns: state.columns, rows: state.rows },
    maxGrid(page, current, bleed, state.cardSpacingMm),
    maxGrid(page, size, bleed, state.cardSpacingMm),
  );
  return {
    cardSizePreset: preset,
    cardWidthMm: size.widthMm,
    cardHeightMm: size.heightMm,
    cardCornerRadiusMm: size.cornerRadiusMm,
    columns: grid.columns,
    rows: grid.rows,
    gridAdjustedForCardSize: grid.adjusted ? { columns: grid.columns, rows: grid.rows } : state.gridAdjustedForCardSize,
  };
}

/**
 * Makes card-size settings from a project, defaults or a share link safe to use: a missing or invalid size
 * becomes the standard one, and the preset is kept only when it matches the size.
 */
export function normaliseCardSizeSettings<T extends Partial<Store>>(settings: T): T & Pick<Store,
  "cardSizePreset" | "cardWidthMm" | "cardHeightMm" | "cardCornerRadiusMm" | "cardSizeUnit" | "pictureFit" | "gridAdjustedForCardSize"> {
  const size = sanitiseCardSize({ widthMm: settings.cardWidthMm, heightMm: settings.cardHeightMm, cornerRadiusMm: settings.cardCornerRadiusMm });
  const matched = matchPreset(size.widthMm, size.heightMm, size.cornerRadiusMm);
  const stored = settings.cardSizePreset;
  const grid = settings.gridAdjustedForCardSize;
  const gridOk = !!grid && Number.isInteger(grid.columns) && Number.isInteger(grid.rows) && grid.columns >= 1 && grid.rows >= 1;
  return {
    ...settings,
    cardSizePreset: isCardSizePresetId(stored) && (stored === "custom" || stored === matched) ? stored : matched,
    cardWidthMm: size.widthMm,
    cardHeightMm: size.heightMm,
    cardCornerRadiusMm: size.cornerRadiusMm,
    cardSizeUnit: settings.cardSizeUnit === "in" ? "in" : "mm",
    pictureFit: settings.pictureFit === "whole" ? "whole" : "fill",
    gridAdjustedForCardSize: gridOk ? { columns: grid.columns, rows: grid.rows } : null,
  };
}

/** This device's version of the profile when it has one, else the project's copy. */
function profileCopyFor(id: string | null, current: PrinterProfile | null): PrinterProfile | null {
  if (!id) return null;
  const local = usePrinterProfilesStore.getState().get(id);
  if (local) return local;
  return current?.id === id ? current : null;
}

export const useSettingsStore = create<Store>()((set, get) => ({
  setAllSettings: (settings) => set((state) => {
    const next = normaliseCardSizeSettings({ ...state, ...migrateTwoSidedSettings(withoutProjectOnlyKeys(settings)) });
    return { ...next, twoSidedProfileCopy: profileCopyFor(next.twoSidedProfileId ?? null, next.twoSidedProfileCopy ?? null) };
  }),

  loadProjectSettings: (settings) => {
    // The notice is about the project being left
    useGameChangeNoticeStore.getState().dismiss();
    set((state) => {
      const actions = Object.fromEntries(Object.entries(state).filter(([, value]) => typeof value === "function"));
      return { ...actions, ...settingsAsLoaded(settings), hasHydrated: state.hasHydrated } as Store;
    }, true);
  },

  ...defaultPageSettings,

  setPageSizePreset: (value) =>
    set((state) => {
      if (value === "Custom") {
        return {
          pageSizePreset: value,
          pageWidth: state.customPageWidth,
          pageHeight: state.customPageHeight,
          pageSizeUnit: state.customPageUnit,
          ...GRID_NOTE_STALE,
        };
      }

      const { pageWidth, pageHeight, pageSizeUnit } = layoutPresetsSizes[value];
      return {
        pageSizePreset: value,
        pageOrientation: "portrait",
        pageWidth,
        pageHeight,
        pageSizeUnit,
        ...GRID_NOTE_STALE,
      };
    }),

  setPageWidth: (value) =>
    set((state) => ({
      pageWidth: value,
      customPageWidth: value,
      customPageHeight: state.pageHeight,
      pageSizePreset: "Custom",
      customPageUnit: state.pageSizeUnit,
      ...GRID_NOTE_STALE,
    })),

  setPageHeight: (value) =>
    set((state) => ({
      pageHeight: value,
      customPageHeight: value,
      customPageWidth: state.pageWidth,
      pageSizePreset: "Custom",
      customPageUnit: state.pageSizeUnit,
      ...GRID_NOTE_STALE,
    })),

  setPageSizeUnit: (newUnit) =>
    set((state) => {
      if (state.pageSizeUnit === newUnit) {
        return {};
      }

      const conversionFactor = newUnit === "mm" ? CONSTANTS.MM_PER_IN : 1 / CONSTANTS.MM_PER_IN;
      return {
        pageSizeUnit: newUnit,
        pageWidth: state.pageWidth * conversionFactor,
        pageHeight: state.pageHeight * conversionFactor,
        customPageWidth: state.pageWidth * conversionFactor,
        customPageHeight: state.pageHeight * conversionFactor,
        customPageUnit: newUnit,
        pageSizePreset: "Custom",
      };
    }),

  swapPageOrientation: () =>
    set((state) => {
      const isCustom = state.pageSizePreset === "Custom";
      return {
        pageOrientation:
          state.pageOrientation === "portrait" ? "landscape" : "portrait",
        pageWidth: state.pageHeight,
        pageHeight: state.pageWidth,
        customPageWidth: isCustom ? state.customPageHeight : state.customPageWidth,
        customPageHeight: isCustom ? state.customPageWidth : state.customPageHeight,
        ...GRID_NOTE_STALE,
      };
    }),

  setColumns: (columns) => set((state) => {
    recordSettingChange("columns", state.columns);
    return { columns, gridAdjustedForCardSize: null };
  }),
  setRows: (rows) => set((state) => {
    recordSettingChange("rows", state.rows);
    return { rows, gridAdjustedForCardSize: null };
  }),
  setCardSizePreset: (id) => {
    if (!isCardSizePresetId(id)) return { reason: "not-a-number", field: "width" };
    const state = get();
    if (id === "custom") {
      if (state.cardSizePreset !== "custom") {
        recordSettingGroupChange(CARD_SIZE_UNDO_GROUP, "card size", CARD_SIZE_UNDO_KEYS);
        set({ cardSizePreset: "custom" });
      }
      return null;
    }
    const preset = cardSizePreset(id)!;
    const size: CardSize = { widthMm: preset.widthMm, heightMm: preset.heightMm, cornerRadiusMm: preset.cornerRadiusMm };
    const problem = validateCardSize(size, pageSizeMmOf(state), projectBleedMmOf(state));
    if (problem) return problem;
    const next = withCardSize(state, size, id);
    if (Object.keys(next).length > 0) {
      recordSettingGroupChange(CARD_SIZE_UNDO_GROUP, "card size", CARD_SIZE_UNDO_KEYS);
      set(next);
    }
    return null;
  },
  setCardSize: (size) => {
    const state = get();
    const problem = validateCardSize(size, pageSizeMmOf(state), projectBleedMmOf(state));
    if (problem) return problem;
    const exact: CardSize = { widthMm: size.widthMm, heightMm: size.heightMm, cornerRadiusMm: size.cornerRadiusMm };
    const next = withCardSize(state, exact, matchPreset(exact.widthMm, exact.heightMm, exact.cornerRadiusMm));
    if (Object.keys(next).length > 0) {
      recordSettingGroupChange(CARD_SIZE_UNDO_GROUP, "card size", CARD_SIZE_UNDO_KEYS);
      set(next);
    }
    return null;
  },
  setCardSizeUnit: (unit) => set((state) => {
    if ((unit !== "mm" && unit !== "in") || unit === state.cardSizeUnit) return {};
    recordSettingChange("cardSizeUnit", state.cardSizeUnit);
    return { cardSizeUnit: unit };
  }),
  setPictureFit: (fit) => set((state) => {
    if ((fit !== "fill" && fit !== "whole") || fit === state.pictureFit) return {};
    recordSettingChange("pictureFit", state.pictureFit);
    return { pictureFit: fit };
  }),
  setBleedEdgeWidth: (value) => set((state) => {
    recordSettingChange("bleedEdgeWidth", state.bleedEdgeWidth);
    return { bleedEdgeWidth: value, ...GRID_NOTE_STALE };
  }),
  setBleedEdge: (value) => set((state) => {
    recordSettingChange("bleedEdge", state.bleedEdge);
    return { bleedEdge: value, ...GRID_NOTE_STALE };
  }),
  setBleedEdgeUnit: (value) => set((state) => {
    recordSettingChange("bleedEdgeUnit", state.bleedEdgeUnit);
    return { bleedEdgeUnit: value, ...GRID_NOTE_STALE };
  }),
  setWithBleedSourceAmount: (value) => set((state) => {
    recordSettingChange("withBleedSourceAmount", state.withBleedSourceAmount);
    return { withBleedSourceAmount: value };
  }),
  setWithBleedTargetMode: (value) => set((state) => {
    recordSettingChange("withBleedTargetMode", state.withBleedTargetMode);
    return { withBleedTargetMode: value };
  }),
  setWithBleedTargetAmount: (value) => set((state) => {
    recordSettingChange("withBleedTargetAmount", state.withBleedTargetAmount);
    return { withBleedTargetAmount: value };
  }),

  setNoBleedTargetMode: (value) => set((state) => {
    recordSettingChange("noBleedTargetMode", state.noBleedTargetMode);
    return { noBleedTargetMode: value };
  }),
  setNoBleedTargetAmount: (value) => set((state) => {
    recordSettingChange("noBleedTargetAmount", state.noBleedTargetAmount);
    return { noBleedTargetAmount: value };
  }),
  setBleedFill: (value) => set((state) => {
    if (!isBleedFill(value) || value === state.bleedFill) return {};
    recordSettingChange("bleedFill", state.bleedFill);
    return { bleedFill: value };
  }),
  setBleedSolidMode: (value) => set((state) => {
    if ((value !== "border" && value !== "fixed") || value === state.bleedSolidMode) return {};
    recordSettingChange("bleedSolidMode", state.bleedSolidMode);
    return { bleedSolidMode: value };
  }),
  setBleedSolidColor: (value) => set((state) => {
    const color = normaliseHexColor(value);
    if (!color || color === state.bleedSolidColor) return {};
    recordSettingChange("bleedSolidColor", state.bleedSolidColor);
    return { bleedSolidColor: color };
  }),
  setKeepTransparency: (value) => set((state) => {
    if (value === state.keepTransparency) return {};
    recordSettingChange("keepTransparency", state.keepTransparency);
    return { keepTransparency: value };
  }),
  setResampleFilter: (value) => set((state) => {
    if (!isResampleMethod(value) || value === state.resampleFilter) return {};
    recordSettingChange("resampleFilter", state.resampleFilter);
    return { resampleFilter: value };
  }),
  setDarkenMode: (value) => set((state) => {
    recordSettingChange("darkenMode", state.darkenMode);
    return { darkenMode: value };
  }),
  setDarkenContrast: (value) => set((state) => {
    recordSettingChange("darkenContrast", state.darkenContrast);
    return { darkenContrast: value };
  }),
  setDarkenEdgeWidth: (value) => set((state) => {
    recordSettingChange("darkenEdgeWidth", state.darkenEdgeWidth);
    return { darkenEdgeWidth: value };
  }),
  setDarkenAmount: (value) => set((state) => {
    recordSettingChange("darkenAmount", state.darkenAmount);
    return { darkenAmount: value };
  }),
  setDarkenBrightness: (value) => set((state) => {
    recordSettingChange("darkenBrightness", state.darkenBrightness);
    return { darkenBrightness: value };
  }),
  setDarkenAutoDetect: (value) => set((state) => {
    recordSettingChange("darkenAutoDetect", state.darkenAutoDetect);
    return { darkenAutoDetect: value };
  }),
  setDarkenApplyToScryfall: (value) => set((state) => {
    recordSettingChange("darkenApplyToScryfall", state.darkenApplyToScryfall);
    return { darkenApplyToScryfall: value };
  }),
  setDarkenApplyToMpc: (value) => set((state) => {
    recordSettingChange("darkenApplyToMpc", state.darkenApplyToMpc);
    return { darkenApplyToMpc: value };
  }),
  setDarkenApplyToUploads: (value: boolean) => set((state) => {
    recordSettingChange("darkenApplyToUploads", state.darkenApplyToUploads);
    return { darkenApplyToUploads: value };
  }),
  setDarkenApplyToCardbacks: (value: boolean) => set((state) => {
    recordSettingChange("darkenApplyToCardbacks", state.darkenApplyToCardbacks);
    return { darkenApplyToCardbacks: value };
  }),
  setGuideColor: (value) => set((state) => {
    recordSettingChange("guideColor", state.guideColor);
    return { guideColor: value };
  }),
  setGuideWidth: (value) => set((state) => {
    recordSettingChange("guideWidth", state.guideWidth);
    return { guideWidth: value };
  }),
  setZoom: (value) => set({ zoom: value }), // not undoable: changes too often
  setCardSpacingMm: (mm) => set((state) => {
    const value = Math.max(0, mm);
    recordSettingChange("cardSpacingMm", state.cardSpacingMm);
    return { cardSpacingMm: value, ...GRID_NOTE_STALE };
  }),
  setCardPositionX: (mm) => set((state) => {
    recordSettingChange("cardPositionX", state.cardPositionX);
    return { cardPositionX: mm };
  }),
  setCardPositionY: (mm) => set((state) => {
    recordSettingChange("cardPositionY", state.cardPositionY);
    return { cardPositionY: mm };
  }),
  setUseCustomBackOffset: (value) => set((state) => {
    recordSettingChange("useCustomBackOffset", state.useCustomBackOffset);
    return { useCustomBackOffset: value };
  }),
  setCardBackPositionX: (mm) => set((state) => {
    recordSettingChange("cardBackPositionX", state.cardBackPositionX);
    return { cardBackPositionX: mm };
  }),
  setCardBackPositionY: (mm) => set((state) => {
    recordSettingChange("cardBackPositionY", state.cardBackPositionY);
    return { cardBackPositionY: mm };
  }),
  setPerCardBackOffset: (index, offset) => set((state) => {
    recordSettingChange("perCardBackOffsets", state.perCardBackOffsets);
    return {
      perCardBackOffsets: {
        ...state.perCardBackOffsets,
        [index]: offset,
      },
    };
  }),
  bulkSetPerCardBackOffsets: (indices, offset) => set((state) => {
    recordSettingChange("perCardBackOffsets", state.perCardBackOffsets);
    const newOffsets = { ...state.perCardBackOffsets };
    indices.forEach((index) => {
      newOffsets[index] = offset;
    });
    return { perCardBackOffsets: newOffsets };
  }),
  clearPerCardBackOffsets: () => set((state) => {
    recordSettingChange("perCardBackOffsets", state.perCardBackOffsets);
    return { perCardBackOffsets: {} };
  }),
  setDpi: (dpi) => set((state) => {
    recordSettingChange("dpi", state.dpi);
    return { dpi };
  }),
  setPdfImageQuality: (pdfImageQuality) => set((state) => {
    recordSettingChange("pdfImageQuality", state.pdfImageQuality);
    return { pdfImageQuality };
  }),
  setCutLineStyle: (value) => set((state) => {
    recordSettingChange("cutLineStyle", state.cutLineStyle);
    return { cutLineStyle: value };
  }),
  setPerCardGuideStyle: (value) => set((state) => {
    recordSettingChange("perCardGuideStyle", state.perCardGuideStyle);
    return { perCardGuideStyle: value };
  }),
  setGuidePlacement: (value) => set((state) => {
    recordSettingChange("guidePlacement", state.guidePlacement);
    return { guidePlacement: value };
  }),
  setCutGuideLengthMm: (value) => set((state) => {
    recordSettingChange("cutGuideLengthMm", state.cutGuideLengthMm);
    return { cutGuideLengthMm: value };
  }),
  setRegistrationMarks: (value) => set((state) => {
    recordSettingChange("registrationMarks", state.registrationMarks);
    return { registrationMarks: value };
  }),
  setRegistrationMarksPortrait: (value) => set((state) => {
    recordSettingChange("registrationMarksPortrait", state.registrationMarksPortrait);
    return { registrationMarksPortrait: value };
  }),
  setGlobalLanguage: (lang) => set((state) => {
    recordSettingChange("globalLanguage", state.globalLanguage);
    return { globalLanguage: lang };
  }),

  sortBy: "manual",
  setSortBy: (value) => set((state) => {
    recordSettingChange("sortBy", state.sortBy);
    return { sortBy: value };
  }),
  sortOrder: "asc",
  setSortOrder: (value) => set((state) => {
    recordSettingChange("sortOrder", state.sortOrder);
    return { sortOrder: value };
  }),
  filterManaCost: [],
  setFilterManaCost: (value) => set((state) => {
    recordSettingChange("filterManaCost", state.filterManaCost);
    return { filterManaCost: value };
  }),
  filterColors: [],
  setFilterColors: (value) => set((state) => {
    recordSettingChange("filterColors", state.filterColors);
    return { filterColors: value };
  }),
  filterTypes: [],
  setFilterTypes: (value) => set((state) => {
    recordSettingChange("filterTypes", state.filterTypes);
    return { filterTypes: value };
  }),
  filterCategories: [],
  setFilterCategories: (value) => set((state) => {
    recordSettingChange("filterCategories", state.filterCategories);
    return { filterCategories: value };
  }),
  setFilterFeatures: (value) => set((state) => {
    recordSettingChange("filterFeatures", state.filterFeatures);
    return { filterFeatures: value };
  }),

  filterMatchType: "partial",
  setFilterMatchType: (value) => set((state) => {
    recordSettingChange("filterMatchType", state.filterMatchType);
    return { filterMatchType: value };
  }),
  filterByFacet: {},
  setFilterByFacet: (value) => set((state) => {
    recordSettingChange("filterByFacet", state.filterByFacet);
    return { filterByFacet: Object.fromEntries(Object.entries(value).filter(([, chosen]) => chosen.length > 0)) };
  }),
  decklistSortAlpha: false,
  setDecklistSortAlpha: (value) => set({ decklistSortAlpha: value }),
  showProcessingToasts: true,
  setShowProcessingToasts: (value) => set({ showProcessingToasts: value }),
  defaultCardbackId: DEFAULT_CARDBACK_ID,
  setDefaultCardbackId: (id) => set({ defaultCardbackId: id }),
  exportMode: "fronts",
  setExportMode: (value) => set((state) => {
    // "duplex" is the two-sided switch; any other mode turns it off
    if (value === "duplex") {
      if (!state.twoSidedPrinting) recordSettingChange("twoSidedPrinting", state.twoSidedPrinting);
      return { twoSidedPrinting: true };
    }
    if (state.twoSidedPrinting) recordSettingChange("twoSidedPrinting", state.twoSidedPrinting);
    return { exportMode: value, twoSidedPrinting: false };
  }),

  twoSidedPrinting: false,
  setTwoSidedPrinting: (value) => set((state) => {
    recordSettingChange("twoSidedPrinting", state.twoSidedPrinting);
    return { twoSidedPrinting: value };
  }),
  twoSidedProfileId: null,
  twoSidedProfileCopy: null,
  setTwoSidedProfileId: (id) => set((state) => {
    recordSettingChange("twoSidedProfileId", state.twoSidedProfileId);
    return { twoSidedProfileId: id, twoSidedProfileCopy: profileCopyFor(id, state.twoSidedProfileCopy) };
  }),
  twoSidedBacks: "own",
  setTwoSidedBacks: (value) => set((state) => {
    recordSettingChange("twoSidedBacks", state.twoSidedBacks);
    return { twoSidedBacks: value };
  }),
  twoSidedBackGuides: "hide",
  setTwoSidedBackGuides: (value) => set((state) => {
    recordSettingChange("twoSidedBackGuides", state.twoSidedBackGuides);
    return { twoSidedBackGuides: value };
  }),

  autoImportTokens: false,
  setAutoImportTokens: (enabled) => set({ autoImportTokens: enabled }),
  mpcFuzzySearch: true,
  setMpcFuzzySearch: (enabled) => set({ mpcFuzzySearch: enabled }),
  excludeDigitalPrintings: true,
  setExcludeDigitalPrintings: (value) => set({ excludeDigitalPrintings: value }),
  includePromoPrintings: true,
  setIncludePromoPrintings: (value) => set({ includePromoPrintings: value }),
  ...defaultProjectSettings,
  setGame: (game) => {
    const state = get();
    const previous = projectGameOf(state);
    if (!game || game === previous) return;

    // A pending card-size change becomes its own undo step, before this one
    recordPendingSettingGroupNow(CARD_SIZE_UNDO_GROUP);
    recordSettingGroupChange(GAME_UNDO_GROUP, "game", GAME_UNDO_KEYS);

    const current = cardSizeOf(state);
    const usualBefore = gameIdentity(previous).usualCardSize;
    const usualNow = gameIdentity(game).usualCardSize;
    const follows = usualBefore !== null && matchPreset(current.widthMm, current.heightMm, current.cornerRadiusMm) === usualBefore;

    let sizeChange: Partial<Store> = {};
    let notice: Parameters<ReturnType<typeof useGameChangeNoticeStore.getState>["show"]>[0] = null;
    if (follows && usualNow !== null && usualNow !== usualBefore) {
      const preset = cardSizePreset(usualNow)!;
      const size: CardSize = { widthMm: preset.widthMm, heightMm: preset.heightMm, cornerRadiusMm: preset.cornerRadiusMm };
      const problem = validateCardSize(size, pageSizeMmOf(state), projectBleedMmOf(state));
      if (problem) {
        notice = { kind: "does-not-fit", game, size: current, wanted: usualNow, problem };
      } else {
        sizeChange = withCardSize(state, size, usualNow);
        notice = {
          kind: "size-changed",
          game,
          size,
          previous: {
            ...current,
            preset: state.cardSizePreset,
            columns: state.columns,
            rows: state.rows,
            gridAdjustedForCardSize: state.gridAdjustedForCardSize,
          },
        };
      }
    }

    set({ ...sizeChange, activeTcg: game });
    useGameChangeNoticeStore.getState().show(notice);
  },
  keepPreviousSize: () => {
    const { notice, dismiss } = useGameChangeNoticeStore.getState();
    const state = get();
    if (!noticeStillHolds(notice, state) || notice.kind !== "size-changed") {
      dismiss();
      return null;
    }
    const problem = previousSizeProblem(notice, state);
    if (problem) return problem;
    recordPendingSettingGroupNow(GAME_UNDO_GROUP);
    recordSettingGroupChange(CARD_SIZE_UNDO_GROUP, "card size", CARD_SIZE_UNDO_KEYS);
    const { preset, columns, rows, gridAdjustedForCardSize, ...size } = notice.previous;
    // The page, bleed or spacing may have changed since: clamp the earlier grid to what still fits
    const most = maxGrid(pageSizeMmOf(state), size, projectBleedMmOf(state), state.cardSpacingMm);
    const grid = { columns: Math.max(1, Math.min(columns, most.columns)), rows: Math.max(1, Math.min(rows, most.rows)) };
    const fits = grid.columns === columns && grid.rows === rows;
    set({
      cardSizePreset: preset,
      cardWidthMm: size.widthMm,
      cardHeightMm: size.heightMm,
      cardCornerRadiusMm: size.cornerRadiusMm,
      columns: grid.columns,
      rows: grid.rows,
      gridAdjustedForCardSize: fits ? gridAdjustedForCardSize : grid,
    });
    dismiss();
    return null;
  },
  setPictureSource: (game, source) => set((state) => ({
    pictureSourceByGame: { ...state.pictureSourceByGame, [game]: source },
  })),
  setActiveTcg: (value) => set({ activeTcg: value }),

  hasHydrated: false,
  setHasHydrated: (value) => set({ hasHydrated: value }),

  resetSettings: () => {
    const currentState = useSettingsStore.getState();
    const oldSettings = Object.fromEntries(
      (Object.keys(defaultPageSettings) as Array<keyof typeof defaultPageSettings>).map((key) => [key, currentState[key]]),
    ) as Partial<Store>;

    const defaults = { ...defaultPageSettings, ...usualPageSettings() };
    set(defaults);

    useUndoRedoStore.getState().pushAction({
      type: "CHANGE_SETTING",
      description: "Reset settings",
      undo: async () => {
        useSettingsStore.setState(oldSettings);
      },
      redo: async () => {
        useSettingsStore.setState(defaults);
      },
    });
  },
}));

/** Settings saved by older versions, with property names that have since changed. */
export interface LegacySettingsState extends Partial<Store> {
  // Before v8
  withBleedAmount?: number;
  overrideWithBleedGenerate?: boolean;
  withBleedGenerateAmount?: number;
  withBleedMode?: 'trim' | 'keep' | 'none';
  overrideNoBleedGenerate?: boolean;
  noBleedGenerateAmount?: number;
  noBleedMode?: 'generate' | 'none';
  // Before v10
  settingsPanelState?: { order?: string[]; collapsed?: Record<string, boolean> };
}

export function migrateLegacySettings(persistedState: LegacySettingsState, version = 10): Partial<Store> {
  return migrateTwoSidedSettings(migrateLegacySettingsBase(persistedState, version));
}

function migrateLegacySettingsBase(persistedState: LegacySettingsState, version: number): Partial<Store> {
  if (!persistedState || typeof persistedState !== "object") {
    return defaultPageSettings;
  }

  if (version < 2) {
    const { pageWidth: _pageWidth, pageHeight: _pageHeight, pageSizeUnit: _pageSizeUnit, ...rest } =
      persistedState as Partial<Store>;
    return { ...defaultPageSettings, ...rest };
  }

  if (version < 3) {
    return { ...defaultPageSettings, ...(persistedState as Partial<Store>) };
  }

  if (version < 4) {
    return {
      ...defaultPageSettings,
      ...(persistedState as Partial<Store>),
      sortBy: "manual",
    };
  }

  if (version < 7) {
    return {
      ...defaultPageSettings,
      ...(persistedState as Partial<Store>),
      perCardGuideStyle: 'corners',
    };
  }

  if (version < 8) {
    const old = persistedState;
    const newState: Partial<Store> = {
      ...defaultPageSettings,
      ...(persistedState as Partial<Store>),
    };

    newState.withBleedSourceAmount = old.withBleedAmount ?? 3.175;

    if (old.overrideWithBleedGenerate) {
      newState.withBleedTargetMode = 'manual';
      newState.withBleedTargetAmount = old.withBleedGenerateAmount ?? 3.175;
    } else if (old.withBleedMode === 'none') {
      newState.withBleedTargetMode = 'none';
    } else {
      newState.withBleedTargetMode = 'global';
    }

    if (old.overrideNoBleedGenerate) {
      newState.noBleedTargetMode = 'manual';
      newState.noBleedTargetAmount = old.noBleedGenerateAmount ?? 3.175;
    } else if (old.noBleedMode === 'none') {
      newState.noBleedTargetMode = 'none';
    } else {
      newState.noBleedTargetMode = 'global';
    }

    return newState;
  }

  if (version < 10) {
    const state = persistedState;
    if (state.settingsPanelState?.order) {
      const order = state.settingsPanelState.order;
      if (!order.includes('export')) {
        const appIndex = order.indexOf('application');
        if (appIndex !== -1) {
          order.splice(appIndex, 0, 'export');
        } else {
          order.push('export');
        }
      }
    }
    return {
      ...defaultPageSettings,
      ...(persistedState as Partial<Store>),
    };
  }

  return persistedState as Partial<Store>;
}

// Keeps the project's profile copy in sync with this device's profiles
usePrinterProfilesStore.subscribe((profiles) => {
  const state = useSettingsStore.getState();
  const id = state.twoSidedProfileId;
  if (!id) return;
  const local = profiles.profiles.find((p) => p.id === id);
  if (!local) return;
  const copy = state.twoSidedProfileCopy;
  if (copy && copy.id === local.id && copy.updatedAt === local.updatedAt) return;
  useSettingsStore.setState({ twoSidedProfileCopy: local });
});
