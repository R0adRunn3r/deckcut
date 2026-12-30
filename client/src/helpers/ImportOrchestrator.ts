import { type ImportIntent, parseLineToIntent } from "./importParsers";
import type { GameId } from "@/games/types";
import { streamCards, type CardInfo, type StreamCardsOptions } from "./streamCards";
import { newImportStep, undoableAddCards, type ImportStep } from "./undoableActions";
import { addRemoteImage, createLinkedBackCardsBulk } from "./dbUtils";
import { asksForBack, resolveLinkedBack } from "./linkedBack";
import { ImageSource } from '@/types';
import { useSettingsStore, useProjectStore, useUserPreferencesStore } from "@/store";
import { getTcgPrefs } from "@/store/userPreferences";
import { useToastStore } from "@/store/toast";
import { getMpcAutofillImageUrl } from "./mpcAutofillApi";
import { findBestMpcMatches } from "./mpcImportIntegration";
import type { ResolvedCardData } from "./cardConverter";
import { BOTH_SIDES, NO_RECORDER, type ImportRecorder, type OpenSides } from "./importRecorder";
import { isAbortError } from "@/games/shared/pacedClient";
import type { CardOption, ScryfallCard } from "../../../shared/types";
import { db } from "../db";
import { isAutoUploadId } from "./imageSpecs";
import { IMPORT_CONFIG } from "./importConfig";
import { gameOfCard, projectGameOf } from "@/games/legacy";
import { gameModule } from "@/games/registry";
import { gameOfSource, ownerOfPicture, sourceInfo } from "@/games/descriptions";
import { artTabInUse } from "@/games/pictureSource";

/** Settings captured once when an import starts, so that every card gets the same ones. */
export interface ImportSettings {
    /** Where entries without a source are looked up: the game's catalogue ("scryfall") or its second source ("mpc") */
    preferredArtSource: typeof ImageSource.Scryfall | typeof ImageSource.MPC | typeof ImageSource.UploadLibrary;
    globalLanguage: string;
    autoImportTokens: boolean;
    projectId: string;
    favoriteScryfallSets?: string[];
    activeTcg?: GameId;
}

export interface OrchestratorOptions extends Pick<StreamCardsOptions, "onCorrected" | "onPrintingNotFound" | "onNotFound" | "onToChoose" | "onUnreached"> {
    onProgress?: (processed: number, total: number) => void;
    onComplete?: () => void;
    signal?: AbortSignal;
    /** Defaults to the stores' values when the import starts */
    settings?: ImportSettings;
    recorder?: ImportRecorder;
}

export class ImportOrchestrator {
    /** Controllers of the running streams that were started without an external signal */
    private static streamControllers: Set<AbortController> = new Set();

    /** Cancels only the streams that were started without an external signal. */
    static cancelActiveStreams(): void {
        for (const controller of this.streamControllers) {
            controller.abort();
        }
        this.streamControllers.clear();
    }

    private static extractScryfallMetadata(card: { colors?: string[]; cmc?: number; type_line?: string; rarity?: string; mana_cost?: string; token_parts?: CardOption['token_parts'] }) {
        return {
            colors: card.colors,
            cmc: card.cmc,
            type_line: card.type_line,
            rarity: card.rarity,
            mana_cost: card.mana_cost,
            token_parts: card.token_parts,
        };
    }

    /** The card's second face as a back: the community's picture with `tryMpc`, else the catalogue's. */
    private static async resolveDfcBack(
        scryfallCard: { card_faces?: Array<{ name: string; imageUrl?: string }>; set?: string; number?: string },
        options?: { tryMpc?: boolean; cardName?: string },
    ): Promise<{ imageId: string; name: string; source: ImageSource; hasBuiltInBleed: boolean } | undefined> {
        if (!scryfallCard.card_faces || scryfallCard.card_faces.length < 2) return undefined;
        const backFace = scryfallCard.card_faces[1];
        let address: string | undefined;
        if (options?.tryMpc) {
            try {
                const backInfo = { name: backFace.name, set: scryfallCard.set, number: scryfallCard.number, isToken: false };
                address = (await findBestMpcMatches([backInfo]))[0]?.imageUrl;
                if (address) console.debug(`[ImportOrchestrator] Found MPC back face for ${options.cardName}: ${backFace.name}`);
            } catch (e) {
                console.warn(`[ImportOrchestrator] Failed MPC back face lookup for ${options.cardName}`, e);
            }
        }
        address ??= backFace.imageUrl;
        if (!address) return undefined;
        const owner = sourceInfo(ownerOfPicture(address)?.source)?.source;
        const source = owner?.id ?? ImageSource.MPC;
        // The reference is added when the back is linked
        const imageId = await addRemoteImage([address], 0, source);
        return imageId ? { imageId, name: backFace.name, source, hasBuiltInBleed: owner?.bleed === 'built-in' } : undefined;
    }

    /**
     * @returns `finished`: community pictures and uploads are already on the page when this
     * returns; it resolves once they also have their card data and backs.
     */
    static async process(intents: ImportIntent[], options: OrchestratorOptions = {}): Promise<{ finished: Promise<void> }> {
        const { onProgress, onComplete } = options;
        const total = intents.length;
        let processed = 0;

        const reportProgress = (inc: number = 0) => {
            processed += inc;
            onProgress?.(Math.min(processed, total), total);
        };

        const projectGame = projectGameOf(useSettingsStore.getState());
        const settings: ImportSettings = options.settings ?? {
            preferredArtSource: artTabInUse(projectGame),
            globalLanguage: useSettingsStore.getState().globalLanguage ?? 'en',
            autoImportTokens: useSettingsStore.getState().autoImportTokens,
            projectId: useProjectStore.getState().currentProjectId!,
            favoriteScryfallSets: getTcgPrefs(
                useUserPreferencesStore.getState().preferences,
                projectGame
            ).favoriteSets,
            activeTcg: projectGame,
        };

        if (!settings.projectId) throw new Error("No active project");

        const directIntents: ImportIntent[] = [];
        const mpcSearchIntents: ImportIntent[] = [];
        const scryfallSearchIntents: ImportIntent[] = [];

        for (const intent of intents) {
            if (intent.mpcId || intent.localImageId) {
                directIntents.push(intent);
                continue;
            }

            const preference = intent.sourcePreference ?? settings.preferredArtSource;
            if (preference === 'mpc') {
                mpcSearchIntents.push(intent);
                continue;
            }

            scryfallSearchIntents.push(intent);
        }

        const tasks: Promise<void>[] = [];
        // The whole import is a single undo step
        const step = newImportStep();
        let finished: Promise<void> = Promise.resolve();

        if (directIntents.length > 0) {
            tasks.push(this.executeDirect(directIntents, settings.projectId, settings.activeTcg ?? projectGame, step, options.recorder).then((direct) => {
                finished = direct.finished;
                reportProgress(directIntents.length);
            }));
        }
        if (mpcSearchIntents.length > 0) {
            tasks.push(this.executeStream(mpcSearchIntents, 'mpc', options, reportProgress, settings, step));
        }
        if (scryfallSearchIntents.length > 0) {
            // A shared project can hold cards of several games
            const byGame = new Map<string, ImportIntent[]>();
            for (const intent of scryfallSearchIntents) {
                const game = intent.game ?? settings.activeTcg ?? projectGame;
                byGame.set(game, [...(byGame.get(game) ?? []), intent]);
            }
            for (const [game, group] of byGame) {
                const groupSettings = game === (settings.activeTcg ?? projectGame)
                    ? settings
                    : { ...settings, activeTcg: game, favoriteScryfallSets: getTcgPrefs(useUserPreferencesStore.getState().preferences, game).favoriteSets };
                tasks.push(this.executeStream(group, 'scryfall', options, reportProgress, groupSettings, step));
            }
        }

        // While one of these games' card lists is downloading, a toast says that the cards wait for it
        const noLongerAsking = useToastStore.getState().askFor(intents.map((intent) => intent.game ?? settings.activeTcg ?? projectGame));
        await Promise.all(tasks).finally(noLongerAsking);

        onProgress?.(total, total);
        onComplete?.();
        return { finished };
    }

    /**
     * Intents whose picture is known (a community picture's id, an upload): placeholder
     * cards are added at once, and get their pictures in the background.
     */
    private static async executeDirect(intents: ImportIntent[], projectId: string, projectGame: string = projectGameOf(useSettingsStore.getState()), step?: ImportStep, recorder: ImportRecorder = NO_RECORDER): Promise<{ finished: Promise<void> }> {
        if (intents.length === 0) return { finished: Promise.resolve() };
        // Uploads are looked up by name only in the project's game, and only if its catalogue has card data
        const uploadsCatalogue = gameModule(projectGame).catalogue;
        const lookUpUploads = !!uploadsCatalogue?.cardData;
        // A community picture belongs to the game that has its source, whatever the project's game
        const communityCatalogue = gameModule(gameOfSource(ImageSource.MPC, projectGame)).catalogue;

        const placeholderCards = intents.flatMap(intent => {
            const quantity = intent.quantity ?? 1;
            // Strips MPC annotations
            const cleanedName = parseLineToIntent(intent.name).name;

            return Array.from({ length: quantity }, () => ({
                name: cleanedName,
                set: intent.set,
                number: intent.number,
                lang: 'en',
                isUserUpload: !!intent.localImageId,
                imageId: intent.localImageId ?? undefined,
                isToken: intent.isToken,
                category: intent.category,
                projectId,
                order: intent.order,
                source: intent.localImageId ? ImageSource.UploadLibrary : ImageSource.MPC,
            }));
        });

        const entries = intents.flatMap(intent => Array.from({ length: intent.quantity ?? 1 }, () => intent.entry));
        const addedUuids = await recorder.write(async () => {
            const uuids: string[] = [];
            for (const [i, { uuid }] of (await undoableAddCards(placeholderCards, { step })).entries()) {
                const entry = entries[i];
                uuids.push(entry === undefined ? uuid : await recorder.waiting(entry, uuid));
            }
            return uuids;
        });

        const updateCardsWithImages = async () => {
            const namesOf = (wanted: (intent: ImportIntent) => boolean) => [...new Set(intents
                .filter(wanted)
                .map(intent => parseLineToIntent(intent.name).name)
                .filter(name => name))];
            const ofCommunity = (intent: ImportIntent) => !!intent.mpcId;
            const ofUploads = (intent: ImportIntent) => !!intent.localImageId && lookUpUploads;

            // One request when both kinds of picture use the same catalogue
            const metadataCache = new Map<string, ScryfallCard>();
            const ask = async (catalogue: typeof uploadsCatalogue, names: string[]) => {
                if (!catalogue?.cardData || names.length === 0) return;
                for (const [name, card] of await catalogue.cardData(names)) metadataCache.set(name, card);
            };
            if (uploadsCatalogue === communityCatalogue) {
                await ask(communityCatalogue, namesOf(intent => ofCommunity(intent) || ofUploads(intent)));
            } else {
                await ask(communityCatalogue, namesOf(ofCommunity));
                await ask(uploadsCatalogue, namesOf(ofUploads));
            }

            let cardIndex = 0;

            for (const intent of intents) {
                const quantity = intent.quantity ?? 1;
                const cardUuids = addedUuids.slice(cardIndex, cardIndex + quantity);
                cardIndex += quantity;
                /** The cards that still take the answer, each with the sides that may be written */
                const openCards = async (): Promise<{ uuid: string; open: OpenSides }[]> => {
                    if (intent.entry === undefined) return cardUuids.map(uuid => ({ uuid, open: BOTH_SIDES }));
                    const cards = [];
                    for (const uuid of cardUuids) {
                        const open = await recorder.open(intent.entry, uuid);
                        if (open) cards.push({ uuid, open });
                    }
                    return cards;
                };

                try {
                    let imageId: string | undefined;
                    let hasBuiltInBleed: boolean | undefined = undefined;
                    let needsEnrichment = false;
                    let scryfallMetadata: {
                        colors?: string[];
                        cmc?: number;
                        type_line?: string;
                        rarity?: string;
                        mana_cost?: string;
                        token_parts?: CardOption['token_parts'];
                    } | undefined;
                    let dfcBackInfo: Awaited<ReturnType<typeof ImportOrchestrator.resolveDfcBack>>;

                    if (intent.localImageId) {
                        imageId = intent.localImageId;
                        needsEnrichment = lookUpUploads;
                        hasBuiltInBleed = intent.hasBuiltInBleed;

                        const cleanedName = parseLineToIntent(intent.name).name;
                        if (cleanedName && lookUpUploads) {
                            const scryfallCard = metadataCache.get(cleanedName.toLowerCase());
                            if (scryfallCard) {
                                scryfallMetadata = ImportOrchestrator.extractScryfallMetadata(scryfallCard);
                                dfcBackInfo = await ImportOrchestrator.resolveDfcBack(
                                    scryfallCard, { tryMpc: true, cardName: intent.name },
                                );
                            }
                        }
                    }
                    else if (intent.mpcId) {
                        const url = getMpcAutofillImageUrl(intent.mpcId);
                        imageId = await addRemoteImage([url], quantity, 'mpc');
                        hasBuiltInBleed = true;

                        const cleanedName = parseLineToIntent(intent.name).name;
                        if (cleanedName) {
                            const scryfallCard = metadataCache.get(cleanedName.toLowerCase());
                            if (scryfallCard) {
                                scryfallMetadata = ImportOrchestrator.extractScryfallMetadata(scryfallCard);
                                dfcBackInfo = await ImportOrchestrator.resolveDfcBack(scryfallCard);
                            }
                        }
                    }

                    // Resolved before anything is written, so that the card gets both sides at once
                    const back = asksForBack(intent) ? await resolveLinkedBack(intent, intent.game ?? projectGame) : undefined;

                    await recorder.write(async () => {
                        const cards = await openCards();
                        if (imageId || scryfallMetadata) {
                            await db.transaction('rw', db.cards, async () => {
                                for (const { uuid, open } of cards) {
                                    // A card the user edited meanwhile keeps its adjustments, and its picture if it was given one
                                    const changed = open.front ? undefined : await db.cards.get(uuid);
                                    if (changed?.imageId) continue;
                                    await db.cards.update(uuid, {
                                        imageId,
                                        hasBuiltInBleed,
                                        // Uploaded in "Auto": the bleed is measured from the picture
                                        ...(isAutoUploadId(imageId) ? { autoBleed: true } : {}),
                                        needsEnrichment,
                                        ...(scryfallMetadata && {
                                            colors: scryfallMetadata.colors,
                                            cmc: scryfallMetadata.cmc,
                                            type_line: scryfallMetadata.type_line,
                                            rarity: scryfallMetadata.rarity,
                                            mana_cost: scryfallMetadata.mana_cost,
                                            token_parts: scryfallMetadata.token_parts,
                                            needs_token: (scryfallMetadata.token_parts?.length ?? 0) > 0,
                                        }),
                                        overrides: intent.mpcId || changed?.overrides
                                            ? { ...intent.cardOverrides, ...changed?.overrides }
                                            : (intent.cardOverrides ?? undefined),
                                        source: intent.localImageId ? ImageSource.UploadLibrary : ImageSource.MPC,
                                    });
                                }
                            });
                        }

                        const fronts = cards.filter(({ open }) => open.back).map(({ uuid }) => uuid);
                        if (back) {
                            await createLinkedBackCardsBulk(
                                fronts.map(uuid => ({
                                    frontUuid: uuid,
                                    backImageId: back.imageId,
                                    backName: back.name,
                                    options: {
                                        hasBuiltInBleed: back.hasBuiltInBleed, usesDefaultCardback: intent.linkedBackSource === ImageSource.Cardback || back.usesDefaultCardback,
                                        source: back.source, overrides: back.overrides, printing: back.printing,
                                    }
                                }))
                            );
                        } else if (dfcBackInfo && !asksForBack(intent)) {
                            await createLinkedBackCardsBulk(
                                fronts.map(uuid => ({
                                    frontUuid: uuid,
                                    backImageId: dfcBackInfo!.imageId,
                                    backName: dfcBackInfo!.name,
                                    options: { hasBuiltInBleed: dfcBackInfo!.hasBuiltInBleed, source: dfcBackInfo!.source }
                                }))
                            );
                        }
                        if (intent.entry !== undefined) {
                            for (const { uuid, open } of cards) await recorder.answered(intent.entry, uuid, 'found', open);
                        }
                    });
                } catch (e) {
                    console.warn(`[ImportOrchestrator] Failed to resolve image for ${intent.name}:`, e);
                    await recorder.write(async () => {
                        for (const { uuid, open } of await openCards()) {
                            if (open.front) await db.cards.update(uuid, {
                                lookupError: 'Failed to load image'
                            });
                            if (intent.entry !== undefined) await recorder.answered(intent.entry, uuid, 'unavailable', open);
                        }
                    });
                }
            }
        };

        return {
            finished: updateCardsWithImages().catch(err =>
                console.error('[ImportOrchestrator] Background image resolution failed:', err)
            ),
        };
    }

    private static async executeStream(
        intents: ImportIntent[],
        source: typeof ImageSource.MPC | typeof ImageSource.Scryfall,
        options: OrchestratorOptions,
        reportProgress: (n: number) => void,
        settings: ImportSettings,
        step?: ImportStep,
    ) {
        const cardInfos: CardInfo[] = intents.map(i => ({
            name: i.name,
            set: i.set,
            number: i.number,
            quantity: i.quantity,
            language: i.language, // From "lang:xx" on the line; the global language otherwise
            category: i.category,
            isToken: i.isToken,
            mpcIdentifier: i.mpcId,
            overrides: i.cardOverrides,
            linkedBackImageId: i.linkedBackImageId,
            linkedBackName: i.linkedBackName,
            linkedBackSet: i.linkedBackSet,
            linkedBackNumber: i.linkedBackNumber,
            linkedBackGame: i.linkedBackGame,
            linkedBackOverrides: i.linkedBackOverrides,
            preferredImageId: i.preferredImageId,
            order: i.order,
            entry: i.entry,
            line: i.line,
        }));

        const language = settings.globalLanguage;

        let signal: AbortSignal;
        let managedController: AbortController | null = null;
        if (options.signal) {
            signal = options.signal;
        } else {
            managedController = new AbortController();
            this.streamControllers.add(managedController);
            signal = managedController.signal;
        }

        try {
            await streamCards({
                cardInfos,
                language,
                importType: 'scryfall',
                artSource: source,
                tcg: settings.activeTcg,
                signal,
                onComplete: () => {
                    reportProgress(intents.length);
                },
                onCorrected: options.onCorrected,
                onPrintingNotFound: options.onPrintingNotFound,
                onNotFound: options.onNotFound,
                onToChoose: options.onToChoose,
                onUnreached: options.onUnreached,
                step,
                projectId: settings.projectId,
                preferredSets: settings.favoriteScryfallSets,
                recorder: options.recorder,
            });
        } finally {
            if (managedController) {
                this.streamControllers.delete(managedController);
            }
        }
    }

    /**
     * The card made from a community picture and the card data found by its name, not added to the
     * database; its images count no reference yet. When no data is found the card has `needsEnrichment` set.
     */
    static async resolveCommunityPicture(intent: ImportIntent & { mpcId: string }, projectId: string): Promise<ResolvedCardData> {
        const imageId = await addRemoteImage([getMpcAutofillImageUrl(intent.mpcId)], 0, ImageSource.MPC);
        const name = parseLineToIntent(intent.name).name || intent.name;
        const catalogue = gameModule(gameOfSource(ImageSource.MPC, projectGameOf(useSettingsStore.getState()))).catalogue;
        const known = (await catalogue?.cardData?.([name]))?.get(name.toLowerCase());
        const data = known ? ImportOrchestrator.extractScryfallMetadata(known) : undefined;
        const back = known ? await ImportOrchestrator.resolveDfcBack(known) : undefined;
        return {
            cardsToAdd: [{
                name: intent.name,
                set: intent.set,
                number: intent.number,
                lang: 'en',
                isUserUpload: false,
                imageId,
                hasBuiltInBleed: true,
                needsEnrichment: !known,
                isToken: intent.isToken,
                category: intent.category,
                projectId,
                ...data,
                needs_token: !!data?.token_parts?.length,
                source: ImageSource.MPC,
            }],
            backCardTasks: back ? [{ frontIndex: 0, backImageId: back.imageId, backName: back.name, hasBuiltInBleed: back.hasBuiltInBleed, source: back.source }] : [],
        };
    }

    /** For comparing names regardless of case, accents and compatibility ligatures. */
    private static normalizeString(s: string): string {
        return s
            .normalize('NFKD')
            .replace(/[\u0300-\u036f]/g, '')      // Combining diacritics
            .toLowerCase()
            .trim();
    }

    /** "https://api.scryfall.com/cards/t2xm/4" -> { set: "t2xm", number: "4" } */
    private static extractTokenPrintFromUri(uri?: string): { set?: string; number?: string } {
        if (!uri) return {};
        try {
            const u = new URL(uri);
            const parts = u.pathname.split("/").filter(Boolean);
            const cardsIdx = parts.findIndex((p) => p === "cards");
            if (cardsIdx >= 0 && parts[cardsIdx + 1] && parts[cardsIdx + 2]) {
                return { set: parts[cardsIdx + 1], number: parts[cardsIdx + 2] };
            }
        } catch {
            // Not a URL
        }
        return {};
    }

    /** The catalogue's token lookup; undefined for a game that has no tokens. */
    private static tokensOf(game: string) {
        const module = gameModule(game);
        return module.capabilities.tokens ? module.catalogue?.tokens : undefined;
    }

    /** Looks up and stores `token_parts` for the project's cards that lack it (e.g. MPC imports). */
    static async enrichTokenData(signal?: AbortSignal, preloadedCards?: CardOption[]): Promise<void> {
        const projectId = useProjectStore.getState().currentProjectId;
        if (!projectId) return;

        const cards = preloadedCards ?? await db.cards
            .where('projectId').equals(projectId)
            .toArray();

        const projectGame = projectGameOf(useSettingsStore.getState());
        const needingByGame = new Map<string, CardOption[]>();
        for (const c of cards) {
            if (c.token_parts !== undefined) continue;
            if (c.linkedFrontId) continue; // A back
            if (c.type_line?.toLowerCase().includes('token')) continue;
            const game = gameOfCard(c, projectGame);
            if (!ImportOrchestrator.tokensOf(game)) continue;
            needingByGame.set(game, [...(needingByGame.get(game) ?? []), c]);
        }

        const CHUNK_SIZE = IMPORT_CONFIG.TOKEN_ENRICH_CHUNK_SIZE;

        for (const [game, cardsNeedingTokenLookup] of needingByGame) for (let i = 0; i < cardsNeedingTokenLookup.length; i += CHUNK_SIZE) {
            if (signal?.aborted) break;

            const chunk = cardsNeedingTokenLookup.slice(i, i + CHUNK_SIZE);

            try {
                const tokenData = await ImportOrchestrator.tokensOf(game)!(
                    chunk.map(c => ({ name: c.name, set: c.set, number: c.number })),
                    signal
                );

                if (tokenData.length > 0) {
                    await db.transaction('rw', db.cards, async () => {
                        for (const data of tokenData) {
                            if (data.token_parts !== undefined) {
                                const matchingCards = chunk.filter(c =>
                                    c.name.toLowerCase() === data.name.toLowerCase()
                                );
                                for (const card of matchingCards) {
                                    await db.cards.update(card.uuid, {
                                        token_parts: data.token_parts,
                                        needs_token: data.token_parts!.length > 0,
                                    });
                                }
                            }
                        }
                    });
                }
            } catch (e) {
                if (isAbortError(e)) throw e;
                console.warn("[TokenEnrich] Chunk failed", e);
            }
        }
    }

    /**
     * Imports the tokens that the project's cards make.
     * @param options.skipExisting skips tokens already in the project (for auto-import)
     */
    static async importMissingTokens(options: {
        skipExisting?: boolean;
        signal?: AbortSignal;
        onComplete?: () => void;
        onNoTokens?: () => void;
    } = {}): Promise<ImportIntent[]> {
        const { skipExisting = false, signal, onComplete, onNoTokens } = options;

        const projectId = useProjectStore.getState().currentProjectId;
        if (!projectId) {
            onNoTokens?.();
            return [];
        }

        const cards = await db.cards
            .where('projectId').equals(projectId)
            .toArray();
        if (cards.length === 0) {
            onNoTokens?.();
            return [];
        }

        await this.enrichTokenData(signal, cards);

        // Read again: enrichment writes token_parts to the database
        const enrichedCards = await db.cards
            .where('projectId').equals(projectId)
            .toArray();

        const existingCardNames = new Set<string>();
        if (skipExisting) {
            for (const card of enrichedCards) {
                if (card.name) {
                    existingCardNames.add(card.name.toLowerCase());
                }
            }
        }

        // By normalized name only: set and number are preferences, not identity
        const seenTokenNames = new Set<string>();
        const tokensToFetch: ImportIntent[] = [];

        const projectGame = projectGameOf(useSettingsStore.getState());
        for (const card of enrichedCards) {
            // Tokens are skipped to avoid chaining into their own token_parts
            if (card.type_line?.toLowerCase().includes("token")) continue;

            if (!card.token_parts || card.token_parts.length === 0) continue;

            const game = gameOfCard(card, projectGame);
            if (!ImportOrchestrator.tokensOf(game)) continue;

            for (const token of card.token_parts) {
                if (!token.name) continue;

                if (skipExisting && existingCardNames.has(token.name.toLowerCase())) continue;

                const normalizedName = this.normalizeString(token.name);
                if (seenTokenNames.has(normalizedName)) continue;
                seenTokenNames.add(normalizedName);

                const { set, number } = this.extractTokenPrintFromUri(token.uri);
                tokensToFetch.push({
                    name: token.name,
                    set,
                    number,
                    quantity: 1,
                    isToken: true,
                    ...(game !== projectGame ? { game } : {}),
                });
            }
        }

        if (tokensToFetch.length === 0) {
            onNoTokens?.();
            return [];
        }

        await this.process(tokensToFetch, {
            signal,
            onComplete
        });

        return tokensToFetch;
    }
}


