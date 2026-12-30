import { useEffect, useState, useRef } from 'react';
import { db } from '@/db';
import { loadShare, deserializeForImport, cardSizeFromShare, chosenFilters, gameFromShare, type ShareData, type ShareSettings } from '../helpers/shareHelper';
import { builtinCardbackFor } from '../helpers/cardbackLibrary';
import { defaultCardbackOfLink } from '../helpers/defaultCardback';
import { linkHash, standingOf } from '../helpers/shareSync';
import { clearUnfinishedUpdates, importLink, projectForLink, takeUpOpenProject, updateFromLink, type LinkToImport } from '../helpers/linkImport';
import { useSettingsStore } from '../store/settings';
import type { ImportIntent } from '../helpers/importParsers';
import { useToastStore } from '../store/toast';
import { useProjectStore } from '../store';
import { startProjectOpened } from '../store/projectStore';
import { debugLog } from '@/helpers/debug';
import { whenServerKnown } from '../store/serverStatus';
import type { PrinterProfile } from '@/helpers/duplex/types';
import { DEFAULT_BLEED_FILL, isBleedFill, normaliseHexColor } from '@/helpers/bleedFill';
import { DEFAULT_RESAMPLE, isResampleMethod } from '@/helpers/resample/kernel';

const LOCAL_CHANGES = 'Local changes detected. Created new copy of shared deck.';
const SHARE_NEEDS_SERVER = 'Shared links need the Deckcut server, which is not available here.';

export interface UseShareUrlResult {
    isLoading: boolean;
    error: string | null;
    shareData: ShareData | null;
}

function getShareIdFromUrl(): string | null {
    const params = new URLSearchParams(window.location.search);
    return params.get('share');
}

function clearShareFromUrl(): void {
    const url = new URL(window.location.href);
    url.searchParams.delete('share');
    window.history.replaceState({}, '', url.toString());
}

/**
 * Applies a link's settings to the open project. Call it only once the link's own project is open:
 * the settings are saved in whichever project is.
 */
function applyShareSettings(settings: ShareSettings, profile: PrinterProfile | undefined, shareCards: ShareData['c']): void {
    const store = useSettingsStore.getState();

    if (settings.pr) store.setPageSizePreset(settings.pr as Parameters<typeof store.setPageSizePreset>[0]);
    // A missing size means the standard card. Set directly, since the link brings its own columns and rows.
    useSettingsStore.setState({ ...cardSizeFromShare(settings), gridAdjustedForCardSize: null });
    if (settings.c !== undefined) store.setColumns(settings.c);
    if (settings.r !== undefined) store.setRows(settings.r);
    if (settings.dpi !== undefined) store.setDpi(settings.dpi);

    if (settings.bl !== undefined) store.setBleedEdge(settings.bl);
    if (settings.blMm !== undefined) store.setBleedEdgeWidth(settings.blMm);
    if (settings.wbSrc !== undefined) store.setWithBleedSourceAmount(settings.wbSrc);
    if (settings.wbTm) store.setWithBleedTargetMode(settings.wbTm as Parameters<typeof store.setWithBleedTargetMode>[0]);
    if (settings.wbTa !== undefined) store.setWithBleedTargetAmount(settings.wbTa);
    if (settings.nbTm) store.setNoBleedTargetMode(settings.nbTm as Parameters<typeof store.setNoBleedTargetMode>[0]);
    if (settings.nbTa !== undefined) store.setNoBleedTargetAmount(settings.nbTa);
    // The keys below are written only when not the default, so a missing key means the default
    store.setBleedFill(isBleedFill(settings.bf) ? settings.bf : DEFAULT_BLEED_FILL.bleedFill);
    store.setBleedSolidMode(settings.bsm === "fixed" ? "fixed" : DEFAULT_BLEED_FILL.bleedSolidMode);
    store.setBleedSolidColor(normaliseHexColor(settings.bsc) ?? DEFAULT_BLEED_FILL.bleedSolidColor);
    store.setKeepTransparency(settings.kt !== false);
    store.setResampleFilter(isResampleMethod(settings.rf) ? settings.rf : DEFAULT_RESAMPLE);

    if (settings.dk) store.setDarkenMode(settings.dk as Parameters<typeof store.setDarkenMode>[0]);
    if (settings.dkC !== undefined) store.setDarkenContrast(settings.dkC);
    if (settings.dkE !== undefined) store.setDarkenEdgeWidth(settings.dkE);
    if (settings.dkA !== undefined) store.setDarkenAmount(settings.dkA);
    if (settings.dkB !== undefined) store.setDarkenBrightness(settings.dkB);
    if (settings.dkAd !== undefined) store.setDarkenAutoDetect(settings.dkAd);

    if (settings.gs) store.setPerCardGuideStyle(settings.gs as Parameters<typeof store.setPerCardGuideStyle>[0]);
    if (settings.gc) store.setGuideColor(settings.gc);
    if (settings.gw !== undefined) store.setGuideWidth(settings.gw);
    if (settings.gp) store.setGuidePlacement(settings.gp as Parameters<typeof store.setGuidePlacement>[0]);
    if (settings.cgL !== undefined) store.setCutGuideLengthMm(settings.cgL);
    if (settings.cls) store.setCutLineStyle(settings.cls as Parameters<typeof store.setCutLineStyle>[0]);
    if (settings.rm) store.setRegistrationMarks(settings.rm as Parameters<typeof store.setRegistrationMarks>[0]);
    if (settings.rmp !== undefined) store.setRegistrationMarksPortrait(settings.rmp);

    if (settings.spc !== undefined) store.setCardSpacingMm(settings.spc);
    if (settings.pX !== undefined) store.setCardPositionX(settings.pX);
    if (settings.pY !== undefined) store.setCardPositionY(settings.pY);
    if (settings.ucbo !== undefined) store.setUseCustomBackOffset(settings.ucbo);
    if (settings.bpX !== undefined) store.setCardBackPositionX(settings.bpX);
    if (settings.bpY !== undefined) store.setCardBackPositionY(settings.bpY);

    // Set directly, so no card-size rule of the game runs: the link carries its own size
    useSettingsStore.setState(gameFromShare(settings, shareCards));

    if (settings.gl) store.setGlobalLanguage(settings.gl);
    if (settings.ait !== undefined) store.setAutoImportTokens(settings.ait);
    if (settings.mfs !== undefined) store.setMpcFuzzySearch(settings.mfs);
    if (settings.spt !== undefined) store.setShowProcessingToasts(settings.spt);
    if (settings.dci) store.setDefaultCardbackId(settings.dci);

    if (settings.sb) store.setSortBy(settings.sb as Parameters<typeof store.setSortBy>[0]);
    if (settings.so) store.setSortOrder(settings.so as Parameters<typeof store.setSortOrder>[0]);
    if (settings.fmc) store.setFilterManaCost(settings.fmc);
    if (settings.fcol) store.setFilterColors(settings.fcol);
    if (settings.ftyp) store.setFilterTypes(settings.ftyp);
    if (settings.fcat) store.setFilterCategories(settings.fcat);
    if (settings.ffeat) store.setFilterFeatures(settings.ffeat);
    if (settings.fmt) store.setFilterMatchType(settings.fmt as Parameters<typeof store.setFilterMatchType>[0]);
    // Written only when something is chosen, so a missing key means none
    store.setFilterByFacet(chosenFilters(settings.ff));

    // "duplex" from older shares turns two-sided printing on
    if (settings.em) store.setExportMode(settings.em as Parameters<typeof store.setExportMode>[0]);
    if (settings.dsa !== undefined) store.setDecklistSortAlpha(settings.dsa);

    if (settings.tsp !== undefined) store.setTwoSidedPrinting(settings.tsp);
    if (settings.tbk) store.setTwoSidedBacks(settings.tbk as Parameters<typeof store.setTwoSidedBacks>[0]);
    if (settings.tbg) store.setTwoSidedBackGuides(settings.tbg as Parameters<typeof store.setTwoSidedBackGuides>[0]);
    if (settings.pcbo) useSettingsStore.setState({ perCardBackOffsets: settings.pcbo });
    if (settings.tpi) {
        // The profile may not exist on this device: the link carries a copy, which the interface offers to add
        store.setTwoSidedProfileId(settings.tpi);
        if (profile && profile.id === settings.tpi && !useSettingsStore.getState().twoSidedProfileCopy) {
            useSettingsStore.setState({ twoSidedProfileCopy: profile });
        }
    }
}

/** Back cards become the linked back of their front card's intent instead of intents of their own. */
export function convertToImportIntents(
    cards: ReturnType<typeof deserializeForImport>['cards'],
    dfcLinks: [number, number][]
): ImportIntent[] {
    const backIndices = new Set(dfcLinks.map(([, backIndex]) => backIndex));

    const frontToBackData = new Map<number, typeof cards[number]>();
    for (const [frontIndex, backIndex] of dfcLinks) {
        frontToBackData.set(frontIndex, cards[backIndex]);
    }

    const intents: ImportIntent[] = [];

    for (let i = 0; i < cards.length; i++) {
        if (backIndices.has(i)) continue;

        const card = cards[i];
        const backData = frontToBackData.get(i);

        const intent: ImportIntent = {
            name: card.name || '',
            quantity: 1,
            isToken: false,
            set: card.set,
            number: card.number,
            mpcId: card.mpcIdentifier,
            category: card.category,
            cardOverrides: card.overrides,
            sourcePreference: card.mpcIdentifier ? 'mpc' as const : 'scryfall' as const,
            preferredImageId: card.imageId,
            order: card.order,
            entry: i,
            ...(card.game ? { game: card.game } : {}),
        };

        if (backData) {
            // Card back, MPC picture or printing. A printing also carries its picture's address when set and number
            // do not identify it (second face, another language or game).
            intent.linkedBackImageId = backData.builtInCardbackId ?? backData.mpcIdentifier ?? backData.imageId;
            intent.linkedBackName = backData.name || (backData.builtInCardbackId ? 'Cardback' : 'Back');
            if (backData.set && backData.number) {
                intent.linkedBackSet = backData.set;
                intent.linkedBackNumber = backData.number;
            }
            if (backData.game) intent.linkedBackGame = backData.game;
            if (backData.overrides) intent.linkedBackOverrides = backData.overrides;
        }

        intents.push(intent);
    }

    return intents;
}

/** When the user has reopened the project being updated, which is then left alone */
const newVersionText = (name: string) => `The new version of "${name}" has arrived. It is in the list of projects; the one you have open stays as it is.`;

const missingText = (missing: number) => `${missing} card${missing === 1 ? '' : 's'} could not be fetched. Open the link again to add ${missing === 1 ? 'it' : 'them'}.`;

/** Loads the deck of a ?share= link into a project, then removes the parameter from the URL. */
export function useShareUrl(): UseShareUrlResult {
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [shareData, setShareData] = useState<ShareData | null>(null);
    const hasTriedLoading = useRef(false);

    useEffect(() => {
        // StrictMode runs the effect twice
        if (hasTriedLoading.current) return;

        const shareId = getShareIdFromUrl();
        hasTriedLoading.current = true;
        if (!shareId) {
            // The project that opens may have an unfinished link import
            startProjectOpened().then(takeUpOpenProject).catch((e) => console.error('[Share] Could not take up the project that is open:', e));
            return;
        }

        const loadSharedDeck = async () => {
            setIsLoading(true);
            setError(null);

            // Shared projects are stored on the server
            if (!(await whenServerKnown())) {
                setError(SHARE_NEEDS_SERVER);
                clearShareFromUrl();
                setIsLoading(false);
                // Opening a project clears the toasts, so wait for it before showing this one
                await startProjectOpened();
                useToastStore.getState().addToast({ type: 'error', message: SHARE_NEEDS_SERVER, dismissible: true });
                return;
            }

            try {
                const data = await loadShare(shareId);
                setShareData(data);
                const link = await linkHash(data);
                await startProjectOpened();

                const { cards, dfcLinks, settings, profile } = deserializeForImport(data);
                const shownBacks = dfcLinks.flatMap(([, back]) => cards[back] ?? []);
                const linkDefault = settings?.dci ?? defaultCardbackOfLink(shownBacks.flatMap((back) => back.builtInCardbackId ?? []));
                const defaultCardback = linkDefault && ((await builtinCardbackFor(linkDefault))?.id ?? linkDefault);
                const what: LinkToImport = {
                    link,
                    intents: convertToImportIntents(cards, dfcLinks),
                    applySettings: () => {
                        if (settings) applyShareSettings(settings, profile, data.c);
                        if (defaultCardback) useSettingsStore.getState().setDefaultCardbackId(defaultCardback);
                    },
                    ...(defaultCardback ? { defaultCardback: { id: defaultCardback, name: shownBacks.find((back) => back.builtInCardbackId === defaultCardback)?.name || 'Cardback' } } : {}),
                };
                const toasts = useToastStore.getState();

                const openLink = async (): Promise<void> => {
                    /** The project this link was attached to, once local changes have detached it */
                    let left: string | undefined;
                    const existingProject = await db.projects.where('shareId').equals(shareId).first();

                    if (existingProject) {
                        debugLog('[Share] Found existing project for share:', existingProject.id);
                        const { id, name } = existingProject;
                        const standing = await standingOf(existingProject, link);
                        debugLog('[Share] It is to be:', standing);

                        if (standing === 'open') {
                            await useProjectStore.getState().switchProject(id);
                            await clearUnfinishedUpdates(id);
                            toasts.showDoneToast(`Opened existing project "${name}"`);
                            return;
                        }

                        if (standing === 'complete') {
                            // An earlier import was cut off: add only what is missing
                            await useProjectStore.getState().switchProject(id);
                            await clearUnfinishedUpdates(id);
                            const { asked, missing } = await importLink(id, shareId, what);
                            if (missing > 0) toasts.showErrorToast(missingText(missing));
                            else toasts.showDoneToast(asked > 0 ? `Added what was missing from "${name}"` : `Opened existing project "${name}"`);
                            return;
                        }

                        if (standing === 'refresh') {
                            const outcome = await updateFromLink(existingProject, shareId, what);
                            if (outcome.is === 'replaced') toasts.showDoneToast(`Updated "${name}" from share`);
                            else if (outcome.is === 'beside') toasts.showInfoToast(useProjectStore.getState().currentProjectId === id ? newVersionText(name) : LOCAL_CHANGES);
                            else if (outcome.is === 'partial') toasts.showErrorToast(missingText(outcome.missing));
                            else toasts.showErrorToast(`The new version of "${name}" could not be fetched. The project is as it was.`);
                            return;
                        }

                        // Changed locally: detach it from the link, which then gets a new project
                        await db.projects.update(id, { shareId: undefined, linkImport: undefined });
                        left = id;
                    }

                    if (cards.length === 0) {
                        throw new Error('Shared deck contains no cards');
                    }

                    // The link's settings are applied after the switch: applied here they would be saved in the project still open
                    const firstCardName = cards.find(c => c.name)?.name || 'Shared Deck';
                    // The project records its link from the start, so an interrupted import can resume after a reload
                    const newProjectId = await projectForLink(shareId, `${firstCardName} (Shared)`, what);
                    // Another tab created the link's project at the same moment: use that one
                    if (!newProjectId) return openLink();
                    await useProjectStore.getState().switchProject(newProjectId);
                    if (left) {
                        await clearUnfinishedUpdates(left);
                        // Shown after the switch, which clears earlier toasts
                        toasts.showInfoToast(LOCAL_CHANGES);
                    }

                    const { missing } = await importLink(newProjectId, shareId, what, () => {
                        toasts.showDoneToast(`Imported ${what.intents.length} cards from shared deck`);
                    });
                    if (missing > 0) toasts.showErrorToast(missingText(missing));
                };
                await openLink();
                clearShareFromUrl();

            } catch (err) {
                const message = err instanceof Error ? err.message : 'Failed to load shared deck';
                setError(message);
                useToastStore.getState().showErrorToast(message);
                console.error('[Share] Error loading share:', err);
            } finally {
                setIsLoading(false);
            }
        };

        loadSharedDeck();
    }, []);

    return {
        isLoading,
        error,
        shareData,
    };
}

export default useShareUrl;
