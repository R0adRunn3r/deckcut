import { API_BASE } from '../constants';
import { whenServerKnown } from '../store/serverStatus';
import type { CardOption, CardOverrides } from '@/types';
import { extractMpcIdentifierFromImageId } from './mpcAutofillApi';
import type { PrinterProfile } from './duplex/types';
import { DEFAULT_BLEED_FILL, normaliseHexColor } from './bleedFill';
import { DEFAULT_RESAMPLE } from './resample/kernel';
import {
    STANDARD_CARD_SIZE, isCardSizePresetId, isStandardCardSize, matchPreset, sanitiseCardSize,
    type CardSizePresetId, type CardSizeUnit, type PictureFit,
} from './cardSize';
import { useSettingsStore } from '../store/settings';
import { DEFAULT_GAME, gameIdentity, ownerOfPicture } from '@/games/descriptions';
import { isEarlyGame, projectGameOf, projectGameOfCards, sourceOfCard, storedPictureSource } from '@/games/legacy';

/**
 * [type, id, order, category?, overrides?, name?, imageId?], where type and id are:
 * - "s": a card of the default game, "set/number". Also one of an early game (games/legacy.ts) whose imageId shows its game
 * - "m": a community picture, by its file id
 * - "b": a card back, by its image id
 * - "g": a card of any other game, "game:source:set/number"
 * A back has an imageId only when set and number do not identify its picture: the card has a `ref`,
 * or belongs to a game that is not an early one.
 * Any change to how existing projects are written changes the hash of links already shared.
 */
export type ShareCard = ['s' | 'm' | 'b' | 'g', string, number, string | null, Record<string, unknown> | null, string?, string?];

export interface ShareData {
    v: 1;                         // Schema version
    c: ShareCard[];
    dfc?: [number, number][];     // [frontIndex, backIndex]
    st?: ShareSettings;
    skipped?: number;             // Uploads left out
    pp?: PrinterProfile;          // The project's printer profile
}

/**
 * Settings under short keys, to keep the payload small. Keys marked "not default" are written only
 * when the value is not the default one, so that older links keep their hash.
 */
export interface ShareSettings {
    // Layout
    pr?: string;   // pageSizePreset
    c?: number;    // columns
    r?: number;    // rows
    dpi?: number;  // dpi

    // Bleed
    bl?: boolean;  // bleedEdge
    blMm?: number; // bleedEdgeWidth
    wbSrc?: number;  // withBleedSourceAmount
    wbTm?: string;   // withBleedTargetMode
    wbTa?: number;   // withBleedTargetAmount
    nbTm?: string;   // noBleedTargetMode
    nbTa?: number;   // noBleedTargetAmount
    // Bleed fill (not default)
    bf?: string;     // bleedFill
    bsm?: string;    // bleedSolidMode
    bsc?: string;    // bleedSolidColor
    kt?: boolean;    // keepTransparency (only when off)
    rf?: string;     // resampleFilter

    // Card size (not default)
    cs?: string;     // cardSizePreset
    cw?: number;     // cardWidthMm
    ch?: number;     // cardHeightMm
    cr?: number;     // cardCornerRadiusMm
    csu?: string;    // cardSizeUnit (only "in")
    pf?: string;     // pictureFit (only "whole")

    // Darken
    dk?: string;   // darkenMode
    dkC?: number;  // darkenContrast
    dkE?: number;  // darkenEdgeWidth
    dkA?: number;  // darkenAmount
    dkB?: number;  // darkenBrightness
    dkAd?: boolean; // darkenAutoDetect

    // Guide/Cut lines
    gs?: string;   // perCardGuideStyle
    gc?: string;   // guideColor
    gw?: number;   // guideWidth
    gp?: string;   // guidePlacement
    cgL?: number;  // cutGuideLengthMm
    cls?: string;  // cutLineStyle
    rm?: string;   // registrationMarks
    rmp?: boolean; // registrationMarksPortrait
    dci?: string;  // defaultCardbackId

    // Spacing/Position
    spc?: number;  // cardSpacingMm
    pX?: number;   // cardPositionX
    pY?: number;   // cardPositionY
    ucbo?: boolean; // useCustomBackOffset
    bpX?: number;  // cardBackPositionX
    bpY?: number;  // cardBackPositionY

    // Game and picture sources
    g?: string;    // activeTcg (not default, and only when the cards do not show it)
    pas?: string;  // pictureSourceByGame of the default game
    ps?: Record<string, string>; // pictureSourceByGame of the other games, when not their first source
    gl?: string;   // globalLanguage
    ait?: boolean; // autoImportTokens
    mfs?: boolean; // mpcFuzzySearch
    spt?: boolean; // showProcessingToasts

    // Sort & Filter
    sb?: string;   // sortBy
    so?: string;   // sortOrder
    fmc?: number[]; // filterManaCost
    fcol?: string[]; // filterColors
    ftyp?: string[]; // filterTypes
    fcat?: string[]; // filterCategories
    ffeat?: string[]; // filterFeatures
    fmt?: string;  // filterMatchType
    ff?: Record<string, string[]>; // filterByFacet (not default)

    // Export
    em?: string;   // exportMode
    dsa?: boolean; // decklistSortAlpha

    // Two-sided printing (not default)
    tsp?: boolean; // twoSidedPrinting
    tpi?: string;  // twoSidedProfileId
    tbk?: string;  // twoSidedBacks
    tbg?: string;  // twoSidedBackGuides
    // "tbb" is reserved: old links can still have it, and it is ignored
    pcbo?: Record<number, { x: number; y: number; rotation: number }>; // perCardBackOffsets
}

export interface SettingsInput {
    pageSizePreset?: string;
    columns?: number;
    rows?: number;
    dpi?: number;
    bleedEdge?: boolean;
    bleedEdgeWidth?: number;
    withBleedSourceAmount?: number;
    withBleedTargetMode?: string;
    withBleedTargetAmount?: number;
    noBleedTargetMode?: string;
    noBleedTargetAmount?: number;
    cardSizePreset?: string;
    cardWidthMm?: number;
    cardHeightMm?: number;
    cardCornerRadiusMm?: number;
    cardSizeUnit?: string;
    pictureFit?: string;
    bleedFill?: string;
    bleedSolidMode?: string;
    bleedSolidColor?: string;
    keepTransparency?: boolean;
    resampleFilter?: string;
    darkenMode?: string;
    darkenContrast?: number;
    darkenEdgeWidth?: number;
    darkenAmount?: number;
    darkenBrightness?: number;
    darkenAutoDetect?: boolean;
    perCardGuideStyle?: string;
    guideColor?: string;
    guideWidth?: number;
    guidePlacement?: string;
    cutGuideLengthMm?: number;
    cutLineStyle?: string;
    registrationMarks?: string;
    registrationMarksPortrait?: boolean;
    defaultCardbackId?: string;
    cardSpacingMm?: number;
    cardPositionX?: number;
    cardPositionY?: number;
    useCustomBackOffset?: boolean;
    cardBackPositionX?: number;
    cardBackPositionY?: number;
    /** Legacy: a single source for the whole project */
    preferredArtSource?: string;
    activeTcg?: string;
    pictureSourceByGame?: Record<string, string>;
    globalLanguage?: string;
    autoImportTokens?: boolean;
    mpcFuzzySearch?: boolean;
    showProcessingToasts?: boolean;
    sortBy?: string;
    sortOrder?: string;
    filterManaCost?: number[];
    filterColors?: string[];
    filterTypes?: string[];
    filterCategories?: string[];
    filterFeatures?: string[];
    filterMatchType?: string;
    filterByFacet?: Record<string, readonly string[]>;
    exportMode?: string;
    decklistSortAlpha?: boolean;
    twoSidedPrinting?: boolean;
    twoSidedProfileId?: string | null;
    twoSidedProfileCopy?: PrinterProfile | null;
    twoSidedBacks?: string;
    twoSidedBackGuides?: string;
    perCardBackOffsets?: Record<number, { x: number; y: number; rotation: number }>;
}

interface CreateShareResponse {
    id: string;
    expiresAt: number;
}

interface LoadShareResponse {
    data: ShareData;
    expiresAt: number;
}

const OVERRIDE_KEY_MAP: Record<string, string> = {
    brightness: 'br',
    contrast: 'ct',
    saturation: 'sa',
    darkenMode: 'dm',
    darkenThreshold: 'dt',
    darkenContrast: 'dc',
    darkenEdgeWidth: 'dew',
    darkenAmount: 'da',
    darkenBrightness: 'db',
    darkenUseGlobalSettings: 'dug',
    darkenAutoDetect: 'dad',
    sharpness: 'sh',
    pop: 'po',
    hueShift: 'hs',
    sepia: 'se',
    tintColor: 'tc',
    tintAmount: 'ta',
    gamma: 'gm',
    holoEffect: 'he',
    holoStrength: 'hst',
    holoAreaMode: 'ham',
    holoAreaThreshold: 'hat',
    holoAnimation: 'ha',
    holoSpeed: 'hsp',
    holoSweepWidth: 'hsw',
    holoStarSize: 'hss',
    holoStarVariety: 'hsv',
    holoProbability: 'hp',
    holoBlur: 'hb',
    holoExportMode: 'hem',
    colorReplaceEnabled: 'cre',
    colorReplaceSource: 'crs',
    colorReplaceTarget: 'crt',
    colorReplaceThreshold: 'crth',
    vignetteAmount: 'va',
    vignetteSize: 'vs',
    vignetteFeather: 'vf',
    noiseReduction: 'nr',
    cmykPreview: 'cmyk',
    redBalance: 'rb',
    greenBalance: 'gb',
    blueBalance: 'bb',
    cyanBalance: 'cb',
    magentaBalance: 'mb',
    yellowBalance: 'yb',
    blackBalance: 'kb',
    shadowsIntensity: 'si',
    midtonesIntensity: 'mi',
    highlightsIntensity: 'hi',
};

const OVERRIDE_KEY_REVERSE = Object.fromEntries(
    Object.entries(OVERRIDE_KEY_MAP).map(([k, v]) => [v, k])
);

function compressOverrides(overrides: CardOverrides): Record<string, unknown> | null {
    const entries = Object.entries(overrides);
    if (entries.length === 0) return null;

    const compressed: Record<string, unknown> = {};
    for (const [key, value] of entries) {
        const shortKey = OVERRIDE_KEY_MAP[key] || key;
        compressed[shortKey] = value;
    }
    return compressed;
}

function expandOverrides(compressed: Record<string, unknown>): CardOverrides {
    const expanded: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(compressed)) {
        const fullKey = OVERRIDE_KEY_REVERSE[key] || key;
        expanded[fullKey] = value;
    }
    return expanded as CardOverrides;
}

/** Type and id of a ShareCard; null when the card cannot be shared (an upload, or no picture). */
function getCardIdentifier(card: CardOption): ['s' | 'm' | 'b' | 'g', string] | null {
    // Must come first: card backs could be taken for other types
    if (card.imageId && card.imageId.startsWith('cardback_')) {
        return ['b', card.imageId];
    }

    if (card.isUserUpload) {
        return null;
    }

    if (card.imageId) {
        const mpcId = extractMpcIdentifierFromImageId(card.imageId);
        if (mpcId) return ['m', mpcId];
    }

    // An early game is named only when the picture's address does not show it, so that old projects keep their hash
    const shown = ownerOfPicture(card.imageId)?.game;
    const game = card.game || shown;
    if (game && game !== DEFAULT_GAME && (shown !== game || !isEarlyGame(game))) {
        if (!card.imageId || !card.set || !card.number) return null;
        const source = sourceOfCard(card) ?? gameIdentity(game).sources[0]?.id ?? '';
        return ['g', `${game}:${source}:${card.set}/${card.number}`];
    }

    if (card.imageId && card.set && card.number) {
        return ['s', `${card.set}/${card.number}`];
    }

    return null;
}

/** For the id of a "g" entry. */
const gameOfEntry = (id: string): string => id.split(':')[0];

/** Whether the picture is in the user's upload library, which nobody else has. */
function isOwnPicture(card: CardOption): boolean {
    return !!card.isUserUpload && !!card.imageId && !card.imageId.startsWith('cardback_') && !ownerOfPicture(card.imageId);
}

/** Number of cards a link leaves out, besides uploads. */
export interface LeftOutOfShare {
    /** The user has yet to choose among several cards */
    waiting: number;
    /** Not found, or still loading */
    withoutPicture: number;
}

export function leftOutOfShare(cards: readonly CardOption[]): LeftOutOfShare {
    const without = cards.filter((card) => !card.linkedFrontId && !card.imageId && !card.isUserUpload);
    const waiting = without.filter((card) => card.awaitsChoice).length;
    return { waiting, withoutPicture: without.length - waiting };
}

const counted = (count: number, one: string, several = `${one}s`) => (count > 0 ? [`${count} ${count === 1 ? one : several}`] : []);

/** Interface text; null when nothing is left out. */
export function shareLeavesOut({ skipped, waiting, withoutPicture }: LeftOutOfShare & { skipped: number }): string | null {
    const parts = [
        ...counted(skipped, "custom upload"),
        ...counted(waiting, "card waiting for a choice", "cards waiting for a choice"),
        ...counted(withoutPicture, "card without a picture", "cards without a picture"),
    ];
    if (parts.length === 0) return null;
    return `${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0]} excluded`;
}

export function serializeCards(cards: CardOption[]): { shareCards: ShareCard[]; dfc: [number, number][]; skipped: number } {
    const shareCards: ShareCard[] = [];
    const dfc: [number, number][] = [];
    let skipped = 0;

    const uuidToIndex = new Map<string, number>();

    for (const card of cards) {
        // Backs are added below, with their links
        if (card.linkedFrontId) {
            if (isOwnPicture(card)) skipped++;
            continue;
        }

        const identifier = getCardIdentifier(card);
        if (!identifier) {
            if (card.isUserUpload) {
                skipped++;
            }
            continue;
        }

        const [type, id] = identifier;
        const overrides = card.overrides ? compressOverrides(card.overrides) : null;

        shareCards.push([
            type,
            id,
            card.order,
            card.category || null,
            overrides,
            card.name,
            card.imageId,
        ]);

        uuidToIndex.set(card.uuid, shareCards.length - 1);
    }

    for (const card of cards) {
        if (card.linkedBackId) {
            const frontIndex = uuidToIndex.get(card.uuid);
            const backCard = cards.find(c => c.uuid === card.linkedBackId);

            if (frontIndex !== undefined && backCard) {
                const backIdentifier = getCardIdentifier(backCard);
                if (backIdentifier) {
                    const [type, id] = backIdentifier;
                    const backOverrides = backCard.overrides ? compressOverrides(backCard.overrides) : null;

                    const entry: ShareCard = [
                        type,
                        id,
                        backCard.order,
                        backCard.category || null,
                        backOverrides,
                        backCard.name,
                    ];
                    const pictureNamed = type === 's' ? !!backCard.ref : type === 'g' && !isEarlyGame(gameOfEntry(id));
                    if (pictureNamed) entry.push(backCard.imageId);
                    shareCards.push(entry);

                    const backIndex = shareCards.length - 1;
                    dfc.push([frontIndex, backIndex]);
                }
            }
        }
    }

    return { shareCards, dfc, skipped };
}

/**
 * The game shown by the pictures of a share's cards; the default game when they show none or several.
 * Writer and reader both derive it, so the game is written only when it is not this one.
 */
export function gameShownByShareCards(shareCards: readonly ShareCard[] | undefined): string {
    let shown: string | undefined;
    for (const card of shareCards ?? []) {
        const game = card[0] === 'g' ? gameOfEntry(card[1]) : ownerOfPicture(card[6])?.game;
        if (!game) continue;
        if (shown === undefined) shown = game;
        else if (shown !== game) return DEFAULT_GAME;
    }
    return shown ?? DEFAULT_GAME;
}

/**
 * @param cards the project's cards and their serialized form, used to correct a stored game that is
 *   not the project's own, and to leave the game out when the cards show it
 */
export function serializeSettings(settings: SettingsInput, cards?: { all: readonly CardOption[]; shared: readonly ShareCard[] }): ShareSettings {
    const result: ShareSettings = {};

    // Layout
    if (settings.pageSizePreset) result.pr = settings.pageSizePreset;
    if (settings.columns !== undefined) result.c = settings.columns;
    if (settings.rows !== undefined) result.r = settings.rows;
    if (settings.dpi !== undefined) result.dpi = settings.dpi;

    // Bleed
    if (settings.bleedEdge !== undefined) result.bl = settings.bleedEdge;
    if (settings.bleedEdgeWidth !== undefined) result.blMm = settings.bleedEdgeWidth;
    if (settings.withBleedSourceAmount !== undefined) result.wbSrc = settings.withBleedSourceAmount;
    if (settings.withBleedTargetMode) result.wbTm = settings.withBleedTargetMode;
    if (settings.withBleedTargetAmount !== undefined) result.wbTa = settings.withBleedTargetAmount;
    if (settings.noBleedTargetMode) result.nbTm = settings.noBleedTargetMode;
    if (settings.noBleedTargetAmount !== undefined) result.nbTa = settings.noBleedTargetAmount;
    if (settings.bleedFill && settings.bleedFill !== DEFAULT_BLEED_FILL.bleedFill) result.bf = settings.bleedFill;
    if (settings.bleedSolidMode && settings.bleedSolidMode !== DEFAULT_BLEED_FILL.bleedSolidMode) result.bsm = settings.bleedSolidMode;
    const solidColor = normaliseHexColor(settings.bleedSolidColor);
    if (solidColor && solidColor !== DEFAULT_BLEED_FILL.bleedSolidColor) result.bsc = solidColor;
    if (settings.keepTransparency === false) result.kt = false;
    if (settings.resampleFilter && settings.resampleFilter !== DEFAULT_RESAMPLE) result.rf = settings.resampleFilter;

    // The numbers are always written with the preset's name: the name is only a label
    if (settings.cardWidthMm !== undefined && settings.cardHeightMm !== undefined) {
        const size = sanitiseCardSize({ widthMm: settings.cardWidthMm, heightMm: settings.cardHeightMm, cornerRadiusMm: settings.cardCornerRadiusMm });
        if (!isStandardCardSize(size)) {
            result.cs = isCardSizePresetId(settings.cardSizePreset) ? settings.cardSizePreset : matchPreset(size.widthMm, size.heightMm, size.cornerRadiusMm);
            result.cw = size.widthMm;
            result.ch = size.heightMm;
            result.cr = size.cornerRadiusMm;
        }
    }
    if (settings.cardSizeUnit === 'in') result.csu = 'in';
    if (settings.pictureFit === 'whole') result.pf = 'whole';

    // Darken
    if (settings.darkenMode) result.dk = settings.darkenMode;
    if (settings.darkenContrast !== undefined) result.dkC = settings.darkenContrast;
    if (settings.darkenEdgeWidth !== undefined) result.dkE = settings.darkenEdgeWidth;
    if (settings.darkenAmount !== undefined) result.dkA = settings.darkenAmount;
    if (settings.darkenBrightness !== undefined) result.dkB = settings.darkenBrightness;
    if (settings.darkenAutoDetect !== undefined) result.dkAd = settings.darkenAutoDetect;

    // Guide/Cut lines
    if (settings.perCardGuideStyle) result.gs = settings.perCardGuideStyle;
    if (settings.guideColor) result.gc = settings.guideColor;
    if (settings.guideWidth !== undefined) result.gw = settings.guideWidth;
    if (settings.guidePlacement) result.gp = settings.guidePlacement;
    if (settings.cutGuideLengthMm !== undefined) result.cgL = settings.cutGuideLengthMm;
    if (settings.cutLineStyle) result.cls = settings.cutLineStyle;

    // Spacing/Position
    if (settings.cardSpacingMm !== undefined) result.spc = settings.cardSpacingMm;
    if (settings.cardPositionX !== undefined) result.pX = settings.cardPositionX;
    if (settings.cardPositionY !== undefined) result.pY = settings.cardPositionY;
    if (settings.useCustomBackOffset !== undefined) result.ucbo = settings.useCustomBackOffset;
    if (settings.cardBackPositionX !== undefined) result.bpX = settings.cardBackPositionX;
    if (settings.cardBackPositionY !== undefined) result.bpY = settings.cardBackPositionY;

    // Game and picture sources
    const game = cards ? projectGameOfCards(projectGameOf(settings), cards.all) : projectGameOf(settings);
    if (game !== DEFAULT_GAME && (!isEarlyGame(game) || game !== gameShownByShareCards(cards?.shared))) result.g = game;
    const defaultGameSource = storedPictureSource(settings, DEFAULT_GAME);
    if (defaultGameSource) result.pas = defaultGameSource;
    const otherSources = Object.entries(settings.pictureSourceByGame ?? {})
        .filter(([id, source]) => id !== DEFAULT_GAME && !!source && source !== gameIdentity(id).sources[0]?.id)
        .sort(([a], [b]) => a.localeCompare(b));
    if (otherSources.length > 0) result.ps = Object.fromEntries(otherSources);

    // User Preferences
    if (settings.globalLanguage) result.gl = settings.globalLanguage;
    if (settings.autoImportTokens !== undefined) result.ait = settings.autoImportTokens;
    if (settings.mpcFuzzySearch !== undefined) result.mfs = settings.mpcFuzzySearch;
    if (settings.showProcessingToasts !== undefined) result.spt = settings.showProcessingToasts;

    // Sort & Filter
    if (settings.sortBy) result.sb = settings.sortBy;
    if (settings.sortOrder) result.so = settings.sortOrder;
    if (settings.filterManaCost?.length) result.fmc = settings.filterManaCost;
    if (settings.filterColors?.length) result.fcol = settings.filterColors;
    if (settings.filterTypes?.length) result.ftyp = settings.filterTypes;
    if (settings.filterCategories?.length) result.fcat = settings.filterCategories;
    if (settings.filterFeatures?.length) result.ffeat = settings.filterFeatures;
    if (settings.filterMatchType) result.fmt = settings.filterMatchType;
    const chosen = chosenFilters(settings.filterByFacet);
    if (Object.keys(chosen).length > 0) result.ff = chosen;

    // Export
    if (settings.exportMode) result.em = settings.exportMode;
    if (settings.decklistSortAlpha !== undefined) result.dsa = settings.decklistSortAlpha;

    // Two-sided printing
    if (settings.twoSidedPrinting) result.tsp = true;
    if (settings.twoSidedProfileId) result.tpi = settings.twoSidedProfileId;
    if (settings.twoSidedBacks && settings.twoSidedBacks !== 'own') result.tbk = settings.twoSidedBacks;
    if (settings.twoSidedBackGuides && settings.twoSidedBackGuides !== 'hide') result.tbg = settings.twoSidedBackGuides;
    if (settings.perCardBackOffsets && Object.keys(settings.perCardBackOffsets).length > 0) result.pcbo = settings.perCardBackOffsets;

    return result;
}

/** Normalises `filterByFacet`, for writing and reading links: sorted, so that the hash is stable, and without empty or malformed entries. */
export function chosenFilters(stored: unknown): Record<string, string[]> {
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {};
    return Object.fromEntries(Object.entries(stored)
        .map(([filter, values]): [string, string[]] => [filter, Array.isArray(values) ? values.filter((value) => typeof value === 'string').sort() : []])
        .filter(([, values]) => values.length > 0)
        .sort(([a], [b]) => (a < b ? -1 : 1)));
}

export interface SharedCardSize {
    cardSizePreset: CardSizePresetId;
    cardWidthMm: number;
    cardHeightMm: number;
    cardCornerRadiusMm: number;
    cardSizeUnit: CardSizeUnit;
    pictureFit: PictureFit;
}

/** Missing or unusable values give the standard size. The preset's name is kept only when it matches the link's size. */
export function cardSizeFromShare(settings: ShareSettings | undefined): SharedCardSize {
    const size = settings && settings.cw !== undefined && settings.ch !== undefined
        ? sanitiseCardSize({ widthMm: settings.cw, heightMm: settings.ch, cornerRadiusMm: settings.cr })
        : { ...STANDARD_CARD_SIZE };
    const matched = matchPreset(size.widthMm, size.heightMm, size.cornerRadiusMm);
    const named = settings?.cs;
    return {
        cardSizePreset: isCardSizePresetId(named) && (named === 'custom' || named === matched) ? named : matched,
        cardWidthMm: size.widthMm,
        cardHeightMm: size.heightMm,
        cardCornerRadiusMm: size.cornerRadiusMm,
        cardSizeUnit: settings?.csu === 'in' ? 'in' : 'mm',
        pictureFit: settings?.pf === 'whole' ? 'whole' : 'fill',
    };
}

/**
 * A link without a game is of the game its cards show. Sources unknown to their game are dropped.
 * `preferredArtSource` is cleared, so that a legacy preference does not put the project out of sync with its link.
 */
export function gameFromShare(settings: ShareSettings | undefined, shareCards?: readonly ShareCard[]): { activeTcg: string; pictureSourceByGame: Record<string, string>; preferredArtSource: undefined } {
    const pictureSourceByGame: Record<string, string> = {};
    const keep = (game: string, source: unknown) => {
        if (typeof source === 'string' && gameIdentity(game).sources.some((s) => s.id === source)) pictureSourceByGame[game] = source;
    };
    keep(DEFAULT_GAME, settings?.pas);
    const others = settings?.ps;
    if (others && typeof others === 'object') {
        for (const [game, source] of Object.entries(others)) keep(game, source);
    }
    return {
        activeTcg: typeof settings?.g === 'string' && settings.g ? settings.g : gameShownByShareCards(shareCards),
        pictureSourceByGame,
        preferredArtSource: undefined,
    };
}

import { sortCards } from './dbUtils';

/** With a `projectId`, the same project always gets the same link. */
export async function createShare(
    cards: CardOption[],
    settings: SettingsInput,
    projectId?: string
): Promise<{ url: string; id: string; skipped: number } & LeftOutOfShare> {
    const sortedCards = sortCards(cards);
    const { shareCards, dfc, skipped } = serializeCards(sortedCards);

    if (shareCards.length === 0) {
        throw new Error('No shareable cards in deck');
    }

    // Callers may leave these settings out
    const store = useSettingsStore.getState();
    const withFill: SettingsInput = {
        ...settings,
        bleedFill: settings.bleedFill ?? store.bleedFill,
        bleedSolidMode: settings.bleedSolidMode ?? store.bleedSolidMode,
        bleedSolidColor: settings.bleedSolidColor ?? store.bleedSolidColor,
        keepTransparency: settings.keepTransparency ?? store.keepTransparency,
        resampleFilter: settings.resampleFilter ?? store.resampleFilter,
        cardSizePreset: settings.cardSizePreset ?? store.cardSizePreset,
        cardWidthMm: settings.cardWidthMm ?? store.cardWidthMm,
        cardHeightMm: settings.cardHeightMm ?? store.cardHeightMm,
        cardCornerRadiusMm: settings.cardCornerRadiusMm ?? store.cardCornerRadiusMm,
        cardSizeUnit: settings.cardSizeUnit ?? store.cardSizeUnit,
        pictureFit: settings.pictureFit ?? store.pictureFit,
        filterByFacet: settings.filterByFacet ?? store.filterByFacet,
    };

    const shareData: ShareData = {
        v: 1,
        c: shareCards,
        st: serializeSettings(withFill, { all: cards, shared: shareCards }),
    };

    if (dfc.length > 0) {
        shareData.dfc = dfc;
    }

    if (skipped > 0) {
        shareData.skipped = skipped;
    }

    // Not part of the hashed state
    if (settings.twoSidedProfileCopy) {
        shareData.pp = settings.twoSidedProfileCopy;
    }

    if (!(await whenServerKnown())) {
        throw new Error('Sharing needs the Deckcut server.');
    }

    const response = await fetch(`${API_BASE}/api/share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: shareData, projectId }),
    });

    if (!response.ok) {
        const error = await response.json().catch(() => ({ error: 'Failed to create share' }));
        throw new Error(error.error || 'Failed to create share');
    }

    const result: CreateShareResponse = await response.json();

    const baseUrl = window.location.origin + window.location.pathname;
    const url = `${baseUrl}?share=${result.id}`;

    return { url, id: result.id, skipped, ...leftOutOfShare(cards) };
}

export async function loadShare(id: string): Promise<ShareData> {
    if (!(await whenServerKnown())) {
        throw new Error('Shared links need the Deckcut server.');
    }
    const response = await fetch(`${API_BASE}/api/share/${id}?t=${Date.now()}`);

    if (!response.ok) {
        if (response.status === 404) {
            throw new Error('Share not found or expired');
        }
        const error = await response.json().catch(() => ({ error: 'Failed to load share' }));
        throw new Error(error.error || 'Failed to load share');
    }

    const result: LoadShareResponse = await response.json();
    return result.data;
}

/** Interface text about the cards a link would leave out. */
export function getShareWarnings(cards: CardOption[]): string[] {
    const warnings: string[] = [];

    let uploadLibraryCount = 0;
    for (const card of cards) {
        if (card.linkedFrontId) {
            // isUserUpload is not enough: a back copies it from its front, even when it shows a card back
            if (isOwnPicture(card)) uploadLibraryCount++;
            continue;
        }
        if (card.isUserUpload && card.imageId) {
            if (card.imageId.startsWith('cardback_')) {
                continue;
            }
            uploadLibraryCount++;
        }
    }

    if (uploadLibraryCount > 0) {
        warnings.push(`${uploadLibraryCount} upload library item${uploadLibraryCount > 1 ? 's' : ''} will be excluded`);
    }
    const { waiting, withoutPicture } = leftOutOfShare(cards);
    for (const left of [...counted(waiting, 'card waiting for a choice', 'cards waiting for a choice'), ...counted(withoutPicture, 'card without a picture', 'cards without a picture')]) {
        warnings.push(`${left} will be excluded`);
    }

    return warnings;
}

export function deserializeForImport(data: ShareData): {
    cards: Array<{
        name?: string;
        set?: string;
        number?: string;
        mpcIdentifier?: string;
        builtInCardbackId?: string;
        category?: string;
        overrides?: CardOverrides;
        imageId?: string;
        order?: number;
        /** When it is not the default game */
        game?: string;
    }>;
    dfcLinks: [number, number][];
    settings?: ShareSettings;
    profile?: PrinterProfile;
} {
    const cards = data.c.map(([type, id, order, category, overrides, name, imageId]) => {
        if (type === 'm') {
            return {
                name,
                mpcIdentifier: id,
                category: category || undefined,
                overrides: overrides ? expandOverrides(overrides) : undefined,
                imageId,
                order,
            };
        } else if (type === 'b') {
            return {
                name,
                builtInCardbackId: id,
                category: category || undefined,
                overrides: overrides ? expandOverrides(overrides) : undefined,
                imageId,
                order,
            };
        } else if (type === 'g') {
            const [game, , ...rest] = id.split(':');
            const printing = rest.join(':');
            const slash = printing.indexOf('/');
            return {
                name,
                game,
                set: slash >= 0 ? printing.slice(0, slash) : printing,
                number: slash >= 0 ? printing.slice(slash + 1) : undefined,
                category: category || undefined,
                overrides: overrides ? expandOverrides(overrides) : undefined,
                imageId,
                order,
            };
        } else {
            // The card can be of another game, which its picture's address shows. Numbers can contain a slash
            const slash = id.indexOf('/');
            const set = slash >= 0 ? id.slice(0, slash) : id;
            const number = slash >= 0 ? id.slice(slash + 1) : undefined;
            const owner = ownerOfPicture(imageId);
            return {
                name,
                set,
                number,
                category: category || undefined,
                overrides: overrides ? expandOverrides(overrides) : undefined,
                imageId,
                order,
                ...(owner && owner.game !== DEFAULT_GAME ? { game: owner.game } : {}),
            };
        }
    });

    return {
        cards,
        dfcLinks: data.dfc || [],
        settings: data.st,
        profile: data.pp,
    };
}

/** Hash of what a link can hold of a project, to detect changes since the last sync. */
export async function calculateStateHash(
    cards: CardOption[],
    settings: SettingsInput
): Promise<string> {
    const sortedCards = [...cards].sort((a, b) => a.order - b.order);
    const { shareCards, dfc } = serializeCards(sortedCards);
    const shareSettings = serializeSettings(settings, { all: cards, shared: shareCards });

    return hashOfState({ c: shareCards, dfc, st: shareSettings });
}

/** The order of the keys is part of the hash. */
export async function hashOfState({ c, dfc, st }: { c: ShareCard[]; dfc: [number, number][]; st: ShareSettings }): Promise<string> {
    return hashOfText(JSON.stringify({ c, dfc, st }));
}

export async function hashOfText(text: string): Promise<string> {
    const msgBuffer = new TextEncoder().encode(text);
    const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}
