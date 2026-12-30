import { newImportStep, takeBackAdded, undoableAddCards, type ImportStep } from "./undoableActions";
import { addCards, addRemoteImage, createLinkedBackCardsBulk } from "./dbUtils";
import { trackImport, type ImportType } from "./importSession";
import { useSettingsStore } from "../store";
import { useProjectStore } from "../store/projectStore";
import { findBestMpcMatches, parseMpcCardLogic } from "./mpcImportIntegration";
import { CONSTANTS } from "@/constants/commonConstants";
import { db } from "../db";
import { ImageSource } from '@/types';
import { getMpcAutofillImageUrl } from "./mpcAutofillApi";
import type { GameId } from "@/games/types";
import { cardDetailsOf, convertScryfallToCardOptions, persistResolvedCards, type BackCardTask, type CardOrigin } from "./cardConverter";
import { asksForBack, resolveLinkedBack } from "./linkedBack";
import { NO_RECORDER, type ImportRecorder } from "./importRecorder";
import { isAbortError } from "@/games/shared/pacedClient";
import { gameModule } from "@/games/registry";
import { artTabInUse } from "@/games/pictureSource";
import { gameOfSource, ownerOfPicture } from "@/games/descriptions";
import { projectGameOf } from "@/games/legacy";
import { chooseMessage, failureMessage } from "@/games/shared/failures";
import { splitQuantity } from "@/games/shared/listLine";
import { transferCard } from "@/games/shared/transfer";
import type { Choices, GameModule, ListLine } from "@/games/types";

import type { CardOption, ScryfallCard, CardInfo, ReadLine } from "../../../shared/types";
import { normalizeDfcName } from "../../../shared/cardNameUtils";

export type { CardInfo };

/** A misspelled name, and the card name it was read as. */
export interface CorrectedName {
    asked: string;
    name: string;
}

const NO_CARD_SEARCH = "This game has no card search.";

export interface StreamCardsOptions {
    cardInfos: CardInfo[];
    language: string;
    importType: ImportType;
    signal: AbortSignal;
    /** Where to look first; default: the picture source in use for the game */
    artSource?: 'scryfall' | 'mpc';
    /** Default: the project's game */
    tcg?: GameId;
    preferredSets?: string[];
    onProgress?: (processed: number, total: number) => void;
    onFirstCard?: () => void;
    onComplete?: () => void;
    onCorrected?: (corrected: CorrectedName) => void;
    /** The card does not have the requested printing and got another one; `asked` is the text of the request */
    onPrintingNotFound?: (asked: string) => void;
    onNotFound?: (copies: number) => void;
    /** Several cards match the entry and the user must choose */
    onToChoose?: (copies: number) => void;
    /**
     * With this callback, entries whose catalogue could not be reached make no card and are returned
     * for a later retry. Without it, their cards show the error.
     */
    onUnreached?: (entries: readonly CardInfo[], message: string) => void;
    /** Undo step the cards are added to; default: a new one */
    step?: ImportStep;
    projectId?: string;
    recorder?: ImportRecorder;
}

export interface StreamCardsResult {
    addedCardUuids: string[];
    totalCardsAdded: number;
}

// Scryfall's layouts with two faces
const DFC_LAYOUTS = ['transform', 'modal_dfc', 'mdfc', 'double_faced_token', 'flip', 'reversible_card'];

function isDfcLayout(layout?: string): boolean {
    return DFC_LAYOUTS.includes(layout || '');
}

/** Adds `token_parts` to cards made from community pictures. */
async function enrichMpcCardsWithTokens(
    cardUuids: string[],
    game: GameId,
    signal?: AbortSignal
): Promise<void> {
    const { catalogue, capabilities } = gameModule(game);
    if (cardUuids.length === 0 || !capabilities.tokens || !catalogue?.tokens) return;

    const cards = await db.cards.where('uuid').anyOf(cardUuids).toArray();
    if (cards.length === 0) return;

    const cardsNeedingEnrichment = cards.filter(c => c.token_parts === undefined);
    if (cardsNeedingEnrichment.length === 0) return;

    const uniqueNames = [...new Set(cardsNeedingEnrichment.map(c => c.name))];
    const cardInfos = uniqueNames.map(name => ({ name }));

    let tokenData: Awaited<ReturnType<typeof catalogue.tokens>>;
    try {
        tokenData = await catalogue.tokens(cardInfos, signal);
    } catch (error) {
        if (!isAbortError(error)) {
            console.warn('[enrichMpcCardsWithTokens] Failed to fetch token parts:', error);
        }
        return;
    }

    const tokenMap = new Map<string, (typeof tokenData)[number]['token_parts']>();
    for (const item of tokenData) {
        if (item.token_parts !== undefined) {
            tokenMap.set(item.name.toLowerCase(), item.token_parts);
        }
    }

    await db.transaction('rw', db.cards, async () => {
        for (const card of cardsNeedingEnrichment) {
            const tokenParts = tokenMap.get(card.name.toLowerCase());
            if (tokenParts !== undefined) {
                await db.cards.update(card.uuid, {
                    token_parts: tokenParts,
                    needs_token: tokenParts.length > 0,
                });
            }
        }
    });
}

/** The list line the entry was read from, or an equivalent one for entries of a shared project and tokens. */
function lineOf(info: CardInfo): ReadLine {
    return info.line ?? {
        raw: info.name,
        asked: info.name,
        quantity: info.quantity ?? 1,
        name: info.name,
        set: info.set,
        number: info.number,
        lang: info.language,
        token: info.isToken,
        // Several versions can share set and number: only the picture's address tells them apart
        picture: info.preferredImageId,
    };
}

/** The request with its printing, for messages: `asked`, or the line as written when `asked` is only the name. */
function askedWords({ asked, name, raw, set, number }: ListLine): string {
    if (asked && asked !== name) return asked;
    const written = splitQuantity(raw).rest;
    if (written !== name) return written;
    return [name, ...(set ? [`(${set.toUpperCase()})`] : []), ...(number ? [number] : [])].join(" ");
}

/**
 * Name, set and number of an entry's cards until the card is found. Set and number are left out when
 * the line's `asked` text, used as the name, already contains them. A catalogue with its own
 * `resolveList` works on the entry and not on its line, so it keeps the entry's name.
 */
function calledAs(info: CardInfo, module: GameModule): Pick<CardInfo, "name" | "set" | "number"> {
    const { line, name, set, number } = info;
    if (!line || line.asked === line.name || module.catalogue?.resolveList) return { name, set, number };
    return { name: line.asked };
}

/**
 * Entries with the same key are copies of one card. In games where several cards share a name,
 * every part of the line counts, the picture included.
 */
function keyOfEntry(info: CardInfo, module: GameModule): string {
    if (module.catalogue?.sharedNames === "ask") {
        const { asked, variant, ref, set, number, lang, picture } = lineOf(info);
        return JSON.stringify([...[asked, variant, ref, set, number, lang].map((part) => part?.toLowerCase() ?? ""), picture ?? ""]);
    }
    const { name, set, number } = calledAs(info, module);
    return `${normalizeDfcName(name).toLowerCase()}|${set?.toLowerCase() ?? ""}|${number ?? ""}|${info.language?.toLowerCase() ?? ""}`;
}

export async function streamCards(options: StreamCardsOptions): Promise<StreamCardsResult> {
    const { cardInfos, language, importType, signal, artSource, tcg, preferredSets, onProgress, onFirstCard, onComplete, onCorrected, onPrintingNotFound, onNotFound, onToChoose, onUnreached, step = newImportStep(), projectId, recorder = NO_RECORDER } = options;
    const game = tcg ?? projectGameOf(useSettingsStore.getState());
    const module = gameModule(game);
    const cardKey = (info: CardInfo) => keyOfEntry(info, module);

    const initialMaxOrder = (await db.cards.orderBy("order").last())?.order ?? 0;
    let currentOrderBase = initialMaxOrder + 10;

    // One lookup per distinct card; `instances` keeps the place of each copy in the list
    const quantityByKey = new Map<string, { info: CardInfo; instances: CardInfo[]; placeholderUuids?: string[] }>();

    for (const info of cardInfos) {
        const k = cardKey(info);
        const cardQty = info.quantity ?? 1;

        let entry = quantityByKey.get(k);
        if (!entry) {
            entry = { info, instances: [] };
            quantityByKey.set(k, entry);
        }

        const baseOrder = info.order ?? currentOrderBase;
        for (let i = 0; i < cardQty; i++) {
            entry.instances.push({
                ...info,
                order: baseOrder + (i * 10)
            });
        }

        currentOrderBase += cardQty * 10;
    }

    // Only at the first card, so that a sort the user chooses while the others arrive is kept
    let inListOrder = false;
    const showInListOrder = () => {
        if (inListOrder) return;
        inListOrder = true;
        // The user may have opened another project
        const open = useProjectStore.getState().currentProjectId;
        if (projectId && open && projectId !== open) return;
        useSettingsStore.getState().setSortBy("manual");
    };

    let cardsAdded = 0;
    const addedCardUuids: string[] = [];

    type QuantityEntry = { info: CardInfo; instances: CardInfo[]; placeholderUuids?: string[] };
    const cardsWithMpcId: QuantityEntry[] = [];
    const cardsWithoutMpcId: QuantityEntry[] = [];
    for (const entry of quantityByKey.values()) {
        (entry.info.mpcIdentifier ? cardsWithMpcId : cardsWithoutMpcId).push(entry);
    }

    // Cards with an MPC identifier
    for (const entry of cardsWithMpcId) {
        if (signal.aborted) break;

        const { info, instances } = entry;
        const imageUrl = getMpcAutofillImageUrl(info.mpcIdentifier!);
        const imageId = await addRemoteImage([imageUrl], instances.length, ImageSource.MPC);

        const cardsToAdd = instances.map(instance => createCardOption({
            name: instance.name,
            lang: language,
            imageId,
            hasBuiltInBleed: true,
            needsEnrichment: true,
            category: instance.category,
            overrides: instance.overrides
                ? { ...instance.overrides }
                : {},
            projectId,
            source: ImageSource.MPC,
            game: gameOfSource(ImageSource.MPC, game),
        },
            instance.order
        ));

        showInListOrder();
        const added = await undoableAddCards(cardsToAdd, { step });
        cardsAdded += added.length;
        addedCardUuids.push(...added.map(c => c.uuid));
        if (cardsAdded === added.length) onFirstCard?.();

        quantityByKey.delete(cardKey(info));
    }

    // A name that matches one of the user's card backs gives a flipped card with that back. Community
    // backs in the same table are excluded, because many of them are named after cards
    const allCardbacks = await db.cardbacks.toArray();
    const cardbackByName = new Map<string, typeof allCardbacks[number]>();
    for (const cb of allCardbacks) {
        if (cb.displayName && !cb.id.startsWith('cardback_mpc_')) {
            cardbackByName.set(cb.displayName.toLowerCase(), cb);
        }
    }

    const cardbackMatches: { entry: typeof cardsWithoutMpcId[number]; cardback: typeof allCardbacks[number] }[] = [];
    for (const entry of cardsWithoutMpcId) {
        const nameLower = calledAs(entry.info, module).name.toLowerCase();
        const matchedCardback = cardbackByName.get(nameLower);
        if (matchedCardback) {
            cardbackMatches.push({ entry, cardback: matchedCardback });
        }
    }

    for (const { entry, cardback } of cardbackMatches) {
        if (signal.aborted) break;

        const { info, instances } = entry;

        const cardsToAdd = instances.map(instance => createCardOption({
            name: calledAs(instance, module).name,
            lang: language,
            imageId: cardback.id,
            isFlipped: true,
            hasBuiltInBleed: cardback.hasBuiltInBleed ?? true,
            category: info.category,
            projectId,
            source: ImageSource.Cardback,
            game,
        },
            instance.order
        ));

        showInListOrder();
        const added = await undoableAddCards(cardsToAdd, { step });
        cardsAdded += added.length;
        addedCardUuids.push(...added.map(c => c.uuid));
        if (cardsAdded === added.length) onFirstCard?.();

        quantityByKey.delete(cardKey(info));
    }

    let uniqueInfos = Array.from(quantityByKey.values())
        .filter(v => !v.info.mpcIdentifier)
        .map(v => v.info);
    const effectiveArtSource = artSource ?? artTabInUse(game);
    if (effectiveArtSource === 'mpc') {
        // Placeholders are added at once, and updated when their pictures arrive
        const placeholderUuidsByKey = new Map<string, string[]>();

        for (const entry of quantityByKey.values()) {
            if (entry.info.mpcIdentifier) continue;

            const key = cardKey(entry.info);
            const { instances, info } = entry;

            const placeholderCards = instances.map(instance => createCardOption({
                name: calledAs(info, module).name,
                lang: language,
                imageId: undefined, // Shows a loading spinner
                category: instance.category,
                isToken: info.isToken,
                overrides: instance.overrides,
                projectId,
                source: ImageSource.MPC, // Corrected later when the picture comes from the catalogue
                game: gameOfSource(ImageSource.MPC, game),
            },
                instance.order
            ));

            showInListOrder();
            const added = await undoableAddCards(placeholderCards, { step });
            cardsAdded += added.length;
            addedCardUuids.push(...added.map(c => c.uuid));
            placeholderUuidsByKey.set(key, added.map(c => c.uuid));

            if (cardsAdded === added.length) onFirstCard?.();
        }

        const CHUNK_SIZE = CONSTANTS.MPC_CHUNK_SIZE;
        const mpcInfos = [...uniqueInfos];
        const failingInfos: CardInfo[] = [];
        let processedMpc = 0;

        for (let i = 0; i < mpcInfos.length; i += CHUNK_SIZE) {
            if (signal.aborted) break;

            const chunk = mpcInfos.slice(i, i + CHUNK_SIZE);
            const matches = await findBestMpcMatches(chunk);
            const matchedNames = new Set<string>();

            for (const match of matches) {
                const key = cardKey(match.info);
                matchedNames.add(key);

                const placeholderUuids = placeholderUuidsByKey.get(key);
                if (!placeholderUuids || placeholderUuids.length === 0) continue;

                const entry = quantityByKey.get(key);
                if (!entry) continue;

                const imageId = await addRemoteImage([match.imageUrl], entry.instances.length, ImageSource.MPC);
                const { name: cardName, hasBuiltInBleed, needsEnrichment } = parseMpcCardLogic(match.mpcCard);

                await db.transaction('rw', db.cards, async () => {
                    for (const uuid of placeholderUuids) {
                        const existingCard = await db.cards.get(uuid);
                        const currentOverrides = existingCard?.overrides || {};
                        await db.cards.update(uuid, {
                            name: cardName,
                            imageId,
                            hasBuiltInBleed,
                            needsEnrichment,
                            overrides: {
                                ...currentOverrides,
                            },
                        });
                    }
                });
            }

            for (const info of chunk) {
                if (!matchedNames.has(cardKey(info))) {
                    failingInfos.push(info);
                }
            }

            processedMpc += chunk.length;
            onProgress?.(processedMpc, uniqueInfos.length);
        }

        if (addedCardUuids.length > 0) {
            void enrichMpcCardsWithTokens(addedCardUuids, gameOfSource(ImageSource.MPC, game), signal);
        }

        // Cards without an MPC picture go on to the catalogue, which updates their placeholders
        uniqueInfos = [...failingInfos];

        for (const info of failingInfos) {
            const key = cardKey(info);
            const entry = quantityByKey.get(key);
            if (entry) {
                entry.placeholderUuids = placeholderUuidsByKey.get(key);
            }
        }
    }

    if (uniqueInfos.length === 0) {
        onComplete?.();
        return { addedCardUuids, totalCardsAdded: cardsAdded };
    }

    if (signal.aborted) {
        return { addedCardUuids, totalCardsAdded: cardsAdded };
    }

    /** Passes the answers to the recorder. Returns the cards that stay: the recorder removes those another page has already brought. */
    const noteAnswers = async (cards: CardOption[], entries: readonly Partial<CardInfo>[], answer: "found" | "not-found" | "unavailable"): Promise<CardOption[]> => {
        const staying: CardOption[] = [];
        for (const [i, card] of cards.entries()) {
            const { entry } = entries[i];
            if (entry === undefined || await recorder.answered(entry, card.uuid, answer)) staying.push(card);
        }
        return staying;
    };

    const handleCardError = async (query: CardInfo, error?: string, unavailable = false) => {
        const entry = quantityByKey.get(cardKey(query));
        const placeholderUuids = entry?.placeholderUuids;

        if (unavailable && onUnreached) {
            if (placeholderUuids?.length) await takeBackAdded(placeholderUuids, step);
            onUnreached(entry?.instances ?? [query], error ?? "");
            return;
        }
        if (!unavailable) onNotFound?.(entry?.instances.length ?? 1);

        if (placeholderUuids && placeholderUuids.length > 0) {
            await db.transaction('rw', db.cards, async () => {
                for (const uuid of placeholderUuids) {
                    await db.cards.update(uuid, {
                        lookupError: error || 'Card not found',
                    });
                }
            });
        } else {
            const instances = entry?.instances ?? [{ ...query, order: 0 }];

            const placeholderCards = instances.map(instance => createCardOption({
                ...calledAs(query, module),
                isUserUpload: false,
                imageId: undefined,
                lookupError: error || 'Card not found',
                projectId,
                game,
            }, instance.order));

            const added = await recorder.write(async () => {
                const cards = await addCards(placeholderCards, undefined);
                return await noteAnswers(cards, instances, unavailable ? 'unavailable' : 'not-found');
            });
            cardsAdded += added.length;
            if (cardsAdded === added.length) onFirstCard?.();
        }
    };

    /** Several cards match: the entry's cards are added under the requested name, without a picture, until the user chooses. */
    const handleCardToChoose = async (query: CardInfo, why: Choices["why"], candidates: number) => {
        const entry = quantityByKey.get(cardKey(query));
        onToChoose?.(entry?.instances.length ?? 1);
        const waiting = { ...calledAs(query, module), game, lookupError: chooseMessage(why, candidates), awaitsChoice: true as const };

        const placeholderUuids = entry?.placeholderUuids;
        if (placeholderUuids && placeholderUuids.length > 0) {
            await db.transaction('rw', db.cards, async () => {
                // The placeholder's source was the community, which had no picture for it
                for (const uuid of placeholderUuids) await db.cards.update(uuid, { ...waiting, source: undefined });
            });
            return;
        }

        const instances: CardInfo[] = entry?.instances ?? [{ ...query, order: 0 }];
        showInListOrder();
        const added = await recorder.write(async () => {
            const cards = await undoableAddCards(instances.map((instance) => ({
                ...waiting,
                isUserUpload: false,
                isToken: instance.isToken,
                category: instance.category,
                overrides: instance.overrides,
                projectId,
                order: instance.order,
            })), { step });
            return await noteAnswers(cards, instances, 'not-found');
        });
        cardsAdded += added.length;
        if (cardsAdded === added.length) onFirstCard?.();
    };

    /** @param query matched first, so that quantity and order stay right when the catalogue corrects the name */
    const handleCardFound = async (card: ScryfallCard, query: CardInfo | undefined, origin: CardOrigin) => {
        if (!card?.name) return;

        const exactKey = cardKey({ name: card.name, set: card.set, number: card.number });
        const setOnlyKey = card.set ? cardKey({ name: card.name, set: card.set }) : null;
        const nameOnlyKey = cardKey({ name: card.name });

        let entry = (query && quantityByKey.get(cardKey(query)))
            || quantityByKey.get(exactKey)
            || (setOnlyKey && quantityByKey.get(setOnlyKey))
            || quantityByKey.get(nameOnlyKey);

        const hasDfcBack = card.card_faces && card.card_faces.length > 1;
        let isBackFaceImport = false;

        if (!entry && hasDfcBack) {
            const backFaceName = card.card_faces![1].name;
            if (backFaceName) {
                const backFaceKey = cardKey({ name: backFaceName });
                entry = quantityByKey.get(backFaceKey);
                if (entry && isDfcLayout(card.layout)) {
                    isBackFaceImport = true;
                }
            }
        }

        if (entry && !isBackFaceImport && hasDfcBack) {
            const originalQueryName = entry.info.name?.toLowerCase().trim() ?? '';
            const backName = card.card_faces![1].name?.toLowerCase().trim();
            if (backName && backName === originalQueryName) {
                isBackFaceImport = true;
            }
        }

        const quantity = entry?.instances.length ?? 1;
        const placeholderUuids = entry?.placeholderUuids;

        const { cardsToAdd, backCardTasks } = await convertScryfallToCardOptions(card, quantity, {
            category: entry?.info.category,
            isToken: entry?.info.isToken,
            isBackFaceImport,
            projectId,
            origin,
        });

        if (cardsToAdd.length === 0) return;
        const sourceName = module.sources.find((source) => source.id === origin.source)?.name ?? module.name;
        const withoutPicture = failureMessage("no-picture", sourceName);

        // Each copy gets the back its own entry asks for (copies in a shared project can have different ones), else
        // the card's second face. When the requested back is not available, the copy keeps the default card back
        const instances = entry?.instances ?? [];
        const backTasks: BackCardTask[] = [];
        for (let i = 0; i < quantity; i++) {
            const asked = instances[i] ?? entry?.info;
            if (asked && asksForBack(asked)) {
                const back = await resolveLinkedBack(asked, origin.game);
                if (back) backTasks.push({ frontIndex: i, backImageId: back.imageId, backName: back.name, source: back.source, hasBuiltInBleed: back.hasBuiltInBleed, usesDefaultCardback: back.usesDefaultCardback, overrides: back.overrides, printing: back.printing });
            } else {
                backTasks.push(...backCardTasks.filter((task) => task.frontIndex === i));
            }
        }

        if (placeholderUuids && placeholderUuids.length > 0) {
            const cardData = cardsToAdd[0];
            await db.transaction('rw', db.cards, async () => {
                for (let i = 0; i < placeholderUuids.length; i++) {
                    const uuid = placeholderUuids[i];
                    let imageId = cardData.imageId;
                    const instancePref = instances[i]?.preferredImageId;
                    if (instancePref) {
                        try {
                            const resolved = await addRemoteImage([instancePref], 1, sourceOfPreferred(instancePref));
                            if (resolved) imageId = resolved;
                        } catch (e) {
                            console.warn(`[streamCards] Failed to resolve preferredImageId for placeholder`, e);
                        }
                    }
                    await db.cards.update(uuid, {
                        name: cardData.name,
                        imageId,
                        lookupError: imageId ? undefined : withoutPicture,
                        set: cardData.set,
                        number: cardData.number,
                        lang: cardData.lang,
                        colors: cardData.colors,
                        cmc: cardData.cmc,
                        type_line: cardData.type_line,
                        rarity: cardData.rarity,
                        mana_cost: cardData.mana_cost,
                        token_parts: cardData.token_parts,
                        needs_token: cardData.needs_token,
                        isToken: cardData.isToken,
                        hasBuiltInBleed: false,
                        needsEnrichment: false,
                        source: origin.source,
                        game: origin.game,
                        ...cardDetailsOf(card),
                    });
                }
            });

            if (backTasks.length > 0) {
                await createLinkedBackCardsBulk(
                    backTasks.map((task, i) => ({
                        frontUuid: placeholderUuids[task.frontIndex] || placeholderUuids[i] || placeholderUuids[0],
                        backImageId: task.backImageId,
                        backName: task.backName,
                        options: { source: task.source, hasBuiltInBleed: task.hasBuiltInBleed, usesDefaultCardback: task.usesDefaultCardback, overrides: task.overrides, printing: task.printing },
                    }))
                );
            }
            return;
        }

        const copies: Array<Partial<CardInfo>> = instances.length > 0 ? instances : [{ order: 0 }];

        type CardAddData = Omit<CardOption, "uuid" | "order"> & { order?: number; imageId?: string };
        const allFrontCards: CardAddData[] = [];

        // convertScryfallToCardOptions has already counted `quantity` uses of the image
        const template = cardsToAdd[0];

        const preferredImageCache = new Map<string, string>();
        for (const instance of copies) {
            const pid = instance.preferredImageId;
            if (pid && !preferredImageCache.has(pid)) {
                try {
                    const resolved = await addRemoteImage([pid], 1, sourceOfPreferred(pid));
                    if (resolved) preferredImageCache.set(pid, resolved);
                } catch (e) {
                    console.warn(`[streamCards] Failed to resolve preferredImageId`, e);
                }
            }
        }

        for (const instance of copies) {
            const instanceImageId = instance.preferredImageId
                ? preferredImageCache.get(instance.preferredImageId)
                : undefined;

            allFrontCards.push({
                ...template,
                order: instance.order,
                ...(instanceImageId && { imageId: instanceImageId }),
                ...(!instanceImageId && !template.imageId && { lookupError: withoutPicture }),
                // Set even when undefined: the template has the values of the first copy
                overrides: instance.overrides,
                category: instance.category,
                source: origin.source,
                game: origin.game,
            });
        }

        showInListOrder();
        const added = await recorder.write(async () => {
            const cards = await persistResolvedCards({ cardsToAdd: allFrontCards, backCardTasks: backTasks }, { step });
            return await noteAnswers(cards, copies, 'found');
        });
        cardsAdded += added.length;
        addedCardUuids.push(...added.map(c => c.uuid));
        if (cardsAdded === added.length) onFirstCard?.();
    };

    const ownPipeline = module.catalogue?.resolveList;
    if (!ownPipeline) {
        await resolveThroughModule(module, uniqueInfos, {
            language,
            preferredSets,
            options: {
                excludeDigital: useSettingsStore.getState().excludeDigitalPrintings,
                includePromos: useSettingsStore.getState().includePromoPrintings,
            },
            signal,
            onProgress,
            handleCardFound,
            handleCardToChoose,
            handleCardError,
            onCorrected,
            onPrintingNotFound,
        });
    } else {
        // A catalogue's own pipeline always takes its pictures from the game's first source
        const origin: CardOrigin = { game, source: module.sources[0]?.id ?? ImageSource.Scryfall };
        await ownPipeline(uniqueInfos, {
            language,
            preferredSets,
            printing: {
                excludeDigital: useSettingsStore.getState().excludeDigitalPrintings,
                includePromos: useSettingsStore.getState().includePromoPrintings,
            },
            signal,
            onCard: async (card, query, printingNotFound) => {
                await handleCardFound(card, query, origin);
                if (printingNotFound) onPrintingNotFound?.(askedWords(lineOf(query)));
            },
            onError: (query, message, unavailable) => handleCardError(query, message, unavailable),
            onProgress,
        });
    }

    if (!signal.aborted) {
        if (addedCardUuids.length > 0) {
            try {
                await trackImport(addedCardUuids, importType);
            } catch {
                // Statistics only: the import has succeeded
            }
        }
        onComplete?.();
    }

    return { addedCardUuids, totalCardsAdded: cardsAdded };
}

function sourceOfPreferred(pictureIdOrUrl: string): ImageSource {
    return ownerOfPicture(pictureIdOrUrl)?.source ?? ImageSource.MPC;
}

/** Resolves entries through the game's catalogue; without one, every entry gets an error. */
async function resolveThroughModule(
    module: GameModule,
    cardInfos: CardInfo[],
    options: {
        language: string;
        preferredSets?: string[];
        options: { excludeDigital: boolean; includePromos: boolean };
        signal: AbortSignal;
        onProgress?: (processed: number, total: number) => void;
        handleCardFound: (card: ScryfallCard, query: CardInfo | undefined, origin: CardOrigin) => Promise<void>;
        handleCardToChoose: (query: CardInfo, why: Choices["why"], candidates: number) => Promise<void>;
        handleCardError: (query: CardInfo, error?: string, unavailable?: boolean) => Promise<void>;
        onCorrected?: (corrected: CorrectedName) => void;
        onPrintingNotFound?: (asked: string) => void;
    }
): Promise<void> {
    const { language, signal, onProgress, handleCardFound, handleCardToChoose, handleCardError, onCorrected, onPrintingNotFound } = options;
    const total = cardInfos.length;
    let processed = 0;

    const catalogue = module.catalogue;
    if (!catalogue) {
        for (const info of cardInfos) {
            await handleCardError(info, NO_CARD_SEARCH);
            onProgress?.(++processed, total);
        }
        return;
    }

    const entryOf = new Map<ListLine, CardInfo>();
    const lines = cardInfos.map((info) => {
        const line = lineOf(info);
        entryOf.set(line, info);
        return line;
    });

    const resolutions = catalogue.resolve(lines, {
        lang: language,
        options: options.options,
        preferredSets: options.preferredSets ?? [],
        signal,
    });
    for await (const resolution of resolutions) {
        if (signal.aborted) return;
        const entry = entryOf.get(resolution.line);
        if (!entry) continue;
        if (resolution.status === "found") {
            const { game, source } = resolution.print.ref;
            await handleCardFound(transferCard(module, resolution.print, resolution.others), entry, { game, source });
            const asked = resolution.line.asked ?? resolution.line.name;
            if (resolution.readAs) onCorrected?.({ asked, name: resolution.readAs });
            if (resolution.printingNotFound) onPrintingNotFound?.(askedWords(resolution.line));
        } else if (resolution.status === "ambiguous") {
            await handleCardToChoose(entry, resolution.why, resolution.candidates.length);
        } else {
            await handleCardError(entry, resolution.reason.message, resolution.status === "unavailable");
        }
        onProgress?.(++processed, total);
    }
}

function createCardOption(
    base: Partial<Omit<CardOption, "uuid" | "order"> & { imageId?: string; source?: ImageSource }>,
    order?: number
): Omit<CardOption, "uuid"> & { imageId?: string; source?: ImageSource } {
    const defaults = {
        set: undefined,
        number: undefined,
        isUserUpload: false,
        colors: [],
        cmc: 0,
        type_line: "Card",
        rarity: "common",
        mana_cost: "",
        source: undefined,
    };

    return {
        ...defaults,
        ...base,
        order: order ?? 0,
    } as Omit<CardOption, "uuid"> & { imageId?: string; source?: ImageSource };
}
