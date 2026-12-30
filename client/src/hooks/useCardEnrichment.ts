import { useState, useEffect, useRef, useCallback } from "react";
import { db, METADATA_CACHE_VERSION, type CachedMetadata } from "../db";
import { ImageSource } from '@/types';
import type { CardOption } from "@/types";
import { getCurrentSession } from "../helpers/importSession";
import { generateUUID } from "../helpers/uuid";
import { useToastStore } from "../store/toast";
import { getEnrichmentAbortController } from "../helpers/cancellationService";
import { searchMpcAutofill, getMpcAutofillImageUrl } from "../helpers/mpcAutofillApi";
import { addRemoteImage, removeImageRef } from "../helpers/dbUtils";
import { bleedFieldsFor } from "../helpers/imageSpecs";
import { pickBestMpcCard } from "../helpers/mpcImportIntegration";
import { useSettingsStore, useProjectStore, useUserPreferencesStore } from "../store";
import { gameOfCard, projectGameOf } from "@/games/legacy";
import { gameModule, sourceOf } from "@/games/registry";
import { pictureSourceOf } from "@/games/pictureSource";
import type { CardData, GameId, PictureSource } from "@/games/types";

const ENRICHMENT_RETRY_CONFIG = {
    maxRetries: 3,
    baseDelayMs: 1000,
    maxDelayMs: 120000,
    multiplier: 8,
    jitterFactor: 0.3,
};

function getRetryDelay(attempt: number): number {
    const delay = ENRICHMENT_RETRY_CONFIG.baseDelayMs * Math.pow(ENRICHMENT_RETRY_CONFIG.multiplier, attempt);
    const capped = Math.min(delay, ENRICHMENT_RETRY_CONFIG.maxDelayMs);
    const jitter = capped * ENRICHMENT_RETRY_CONFIG.jitterFactor * (Math.random() * 2 - 1);
    return capped + jitter;
}

function chunkArray<T>(array: T[], size: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < array.length; i += size) {
        chunks.push(array.slice(i, i + size));
    }
    return chunks;
}

export interface EnrichmentProgress {
    current: number;
    total: number;
}

interface Asked {
    card: CardOption;
    game: GameId;
}

interface FoundPicture {
    imageId: string;
    source: PictureSource;
}

/** Front first */
type Faces = NonNullable<CardData["faces"]>;

const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Whether a back can still be filled with the card's second face: it is missing or follows the default card back. */
function backIsOpen(back: CardOption | undefined): boolean {
    return !back || !back.imageId || !!back.usesDefaultCardback;
}

/** A picture for a face, from the picture source in use for the card's game. */
async function pictureForFace(face: Faces[number], game: GameId): Promise<FoundPicture | undefined> {
    const source = sourceOf(pictureSourceOf(game))?.source;
    if (!source) return undefined;
    try {
        let address = face.picture;
        if (source.group === "community") {
            const { favoriteMpcSources, favoriteMpcTags } = useUserPreferencesStore.getState().preferences ?? {};
            const best = pickBestMpcCard(await searchMpcAutofill(face.name) ?? [], new Set(favoriteMpcSources ?? []), new Set(favoriteMpcTags ?? []));
            address = best ? getMpcAutofillImageUrl(best.identifier) : undefined;
        }
        const imageId = address ? await addRemoteImage([address], 1, source.id as ImageSource) : undefined;
        return imageId ? { imageId, source } : undefined;
    } catch (e) {
        console.warn(`[Enrichment] Failed to find a picture for ${face.name}`, e);
        return undefined;
    }
}

/** What a game's catalogue knows about its cards, by card uuid: from the database cache, else asked in one request and cached. */
async function cardDataFor(game: GameId, cards: CardOption[], signal: AbortSignal): Promise<Map<string, CardData>> {
    const known = new Map<string, CardData>();
    const toAsk: CardOption[] = [];
    for (const card of cards) {
        const kept = await db.cardMetadataCache
            .where('name').equals(card.name)
            .and((entry) => entry.game === game && entry.cacheVersion === METADATA_CACHE_VERSION
                && (!card.set || entry.set === card.set) && (!card.number || entry.number === card.number))
            .first()
            .catch(() => undefined);
        if (kept) {
            db.cardMetadataCache.update(kept.id, { cachedAt: Date.now() }).catch(() => undefined);
            known.set(card.uuid, kept.data as unknown as CardData);
        } else {
            toAsk.push(card);
        }
    }
    if (toAsk.length === 0) return known;

    const answers = await gameModule(game).catalogue!.enrich!(toAsk.map(({ name, set, number }) => ({ name, set, number })), signal);
    const entries: CachedMetadata[] = [];
    toAsk.forEach((card, index) => {
        const data = answers[index];
        if (!data) return;
        known.set(card.uuid, data);
        entries.push({
            id: generateUUID(),
            name: data.name,
            set: data.set || '',
            number: data.number || '',
            data: data as unknown as CachedMetadata["data"],
            cachedAt: Date.now(),
            size: new Blob([JSON.stringify(data)]).size,
            cacheVersion: METADATA_CACHE_VERSION,
            game,
        });
    });
    if (entries.length > 0) {
        await db.cardMetadataCache.bulkPut(entries).catch((e) => console.warn("[Metadata] Failed to cache results:", e));
    }
    return known;
}

/** The catalogue has no such card: schedules a retry, up to maxRetries. */
async function noteFailedTry(card: CardOption, processed: Set<string>): Promise<void> {
    const retryCount = (card.enrichmentRetryCount ?? 0) + 1;
    if (retryCount >= ENRICHMENT_RETRY_CONFIG.maxRetries) {
        console.warn(`[Metadata] Max retries exceeded for: ${card.name} (UUID: ${card.uuid})`);
        await db.cards.update(card.uuid, { needsEnrichment: false, enrichmentRetryCount: retryCount });
        processed.add(card.uuid);
    } else {
        await db.cards.update(card.uuid, {
            enrichmentRetryCount: retryCount,
            enrichmentNextRetryAt: Date.now() + getRetryDelay(retryCount - 1),
        });
    }
}

export function useCardEnrichment() {
    const [enrichmentProgress, setEnrichmentProgress] = useState<EnrichmentProgress | null>(null);
    const isEnrichingRef = useRef(false);
    // Cards enriched or given up on in this session
    const processedCardsRef = useRef<Set<string>>(new Set());

    const enrichCards = useCallback(async () => {
        if (isEnrichingRef.current) return;
        isEnrichingRef.current = true;

        try {
            const now = Date.now();
            const projectId = useProjectStore.getState().currentProjectId;
            if (!projectId) {
                isEnrichingRef.current = false;
                return;
            }
            const allCards = await db.cards.where('projectId').equals(projectId).toArray();
            const projectGame = projectGameOf(useSettingsStore.getState());

            // Filtered in code: Dexie may store booleans as true/false or 1/0
            const unenrichedCards = allCards.flatMap((card): Asked[] => {
                if (!card.needsEnrichment) return [];
                if (card.linkedFrontId) return [];
                if (card.source === ImageSource.Cardback) return [];
                const game = gameOfCard(card, projectGame);
                if (!gameModule(game).catalogue?.enrich) return [];
                if (processedCardsRef.current.has(card.uuid)) return [];
                if (card.enrichmentNextRetryAt && card.enrichmentNextRetryAt > now) return [];
                if ((card.enrichmentRetryCount ?? 0) >= ENRICHMENT_RETRY_CONFIG.maxRetries) {
                    processedCardsRef.current.add(card.uuid);
                    return [];
                }
                return [{ card, game }];
            });

            if (unenrichedCards.length === 0) {
                isEnrichingRef.current = false;
                return;
            }

            setEnrichmentProgress({ current: 0, total: unenrichedCards.length });

            useToastStore.getState().showMetadataToast();

            // Shared, so clearAllProcessing can cancel it
            const abortController = getEnrichmentAbortController();

            const byGame = new Map<GameId, CardOption[]>();
            for (const { card, game } of unenrichedCards) byGame.set(game, [...(byGame.get(game) ?? []), card]);
            const batches = [...byGame].flatMap(([game, cards]) => chunkArray(cards, 50).map((batch) => ({ game, batch })));

            for (const { game, batch } of batches) {
                if (abortController.signal.aborted) break;

                /**
                 * The stored card, or undefined when it was deleted, renamed or given another picture while the
                 * answer was on its way. The user's change wins, and what is still missing is asked for again.
                 */
                const stillAskedAbout = async (card: CardOption): Promise<CardOption | undefined> => {
                    const stored = await db.cards.get(card.uuid);
                    return stored?.needsEnrichment && stored.name === card.name && stored.imageId === card.imageId ? stored : undefined;
                };

                try {
                    const dataOf = await cardDataFor(game, batch, abortController.signal);

                    // Pictures are looked for before the transaction. Uploads keep their own.
                    const backs = new Map((await db.cards.bulkGet(batch.flatMap((card) => card.linkedBackId ?? []))).flatMap((back) => (back ? [[back.uuid, back] as const] : [])));
                    const backPictures = new Map<string, FoundPicture>();
                    const frontPictures = new Map<string, FoundPicture>();
                    /** The current picture of cards whose front gets another one */
                    const ownPictures = new Map<string, FoundPicture>();
                    await Promise.all(batch.map(async (card) => {
                        const faces = dataOf.get(card.uuid)?.faces;
                        if (!faces || card.isUserUpload) return;
                        const [front, back] = faces;
                        // A card named as its second face was imported by it, so its current picture belongs on the back
                        const frontPicture = sameText(card.name, back.name) ? await pictureForFace(front, game) : undefined;
                        if (frontPicture) frontPictures.set(card.uuid, frontPicture);
                        const own = sourceOf(card.source)?.source;
                        if (frontPicture && card.imageId && own) ownPictures.set(card.uuid, { imageId: card.imageId, source: own });
                        if (backIsOpen(backs.get(card.linkedBackId ?? ""))) {
                            const picture = ownPictures.get(card.uuid) ?? await pictureForFace(back, game);
                            if (picture) backPictures.set(card.uuid, picture);
                        }
                    }));

                    const own = new Set(ownPictures.values());
                    const unused = [...backPictures.values(), ...frontPictures.values()].filter((picture) => !own.has(picture));
                    await db.transaction("rw", db.cards, async () => {
                        for (const card of batch) {
                            const stored = await stillAskedAbout(card);
                            if (!stored) continue;
                            const data = dataOf.get(card.uuid);
                            if (!data) {
                                await noteFailedTry(stored, processedCardsRef.current);
                                continue;
                            }

                            const updates: Partial<CardOption> = {
                                // Uploads keep their name, set and number; they only take colors, token_parts and the like
                                ...(stored.isUserUpload ? {} : {
                                    name: data.name,
                                    set: data.set || stored.set,
                                    number: data.number || stored.number,
                                    type_line: data.type_line,
                                    mana_cost: data.mana_cost,
                                }),
                                colors: data.colors,
                                cmc: data.cmc,
                                rarity: data.rarity,
                                lang: data.lang,
                                needsEnrichment: false,
                                enrichmentRetryCount: undefined,
                                enrichmentNextRetryAt: undefined,
                                // Only when the catalogue answered about tokens, so an existing needs_token is not cleared
                                ...(data.token_parts !== undefined ? {
                                    token_parts: data.token_parts,
                                    needs_token: data.token_parts.length > 0,
                                } : {}),
                                isToken: data.type_line?.toLowerCase().includes('token') || undefined,
                            };

                            // Two-faced card: each side gets its own face's data. Uploads are cards of their own.
                            if (data.faces && !stored.isUserUpload) {
                                const [front, back] = data.faces;
                                updates.name = front.name;
                                updates.type_line = front.type_line || data.type_line;
                                updates.mana_cost = front.mana_cost || data.mana_cost;
                                updates.colors = front.colors || data.colors;

                                const frontPicture = frontPictures.get(card.uuid);
                                if (frontPicture) {
                                    unused.splice(unused.indexOf(frontPicture), 1);
                                    // The previous picture goes to the back, or is released
                                    const had = ownPictures.get(card.uuid);
                                    if (had) unused.push(had);
                                    updates.imageId = frontPicture.imageId;
                                    updates.source = frontPicture.source.id as ImageSource;
                                    Object.assign(updates, bleedFieldsFor(frontPicture.imageId, frontPicture.source.bleed === "built-in"));
                                    updates.usesDefaultCardback = false;
                                    updates.isUserUpload = false;
                                    // The user asked for the second face, so the card shows its back
                                    updates.isFlipped = true;
                                }

                                const backPicture = backPictures.get(card.uuid);
                                const pictureFields: Partial<CardOption> = backPicture ? {
                                    imageId: backPicture.imageId,
                                    source: backPicture.source.id as ImageSource,
                                    ...bleedFieldsFor(backPicture.imageId, backPicture.source.bleed === "built-in"),
                                    usesDefaultCardback: false,
                                } : {};
                                const read = backs.get(card.linkedBackId ?? "");
                                const storedBack = stored.linkedBackId ? await db.cards.get(stored.linkedBackId) : undefined;
                                if (!storedBack) {
                                    const uuid = generateUUID();
                                    if (backPicture) unused.splice(unused.indexOf(backPicture), 1);
                                    await db.cards.add({
                                        uuid,
                                        name: back.name,
                                        type_line: back.type_line || "",
                                        mana_cost: back.mana_cost || "",
                                        colors: back.colors || [],
                                        order: stored.order,
                                        projectId: stored.projectId,
                                        isUserUpload: false,
                                        linkedFrontId: stored.uuid,
                                        needsEnrichment: false,
                                        game,
                                        source: pictureSourceOf(game) as ImageSource,
                                        usesDefaultCardback: true, // placeholder until a picture is found
                                        ...pictureFields,
                                    });
                                    updates.linkedBackId = uuid;
                                } else if (
                                    read && storedBack.uuid === read.uuid && storedBack.imageId === read.imageId
                                    && (backIsOpen(storedBack) || sameText(storedBack.name, back.name))
                                ) {
                                    // Leaves alone a back chosen in the meantime, or one that is not the second face
                                    if (backPicture) unused.splice(unused.indexOf(backPicture), 1);
                                    await db.cards.update(storedBack.uuid, {
                                        name: back.name,
                                        type_line: back.type_line,
                                        mana_cost: back.mana_cost,
                                        colors: back.colors,
                                        needsEnrichment: false,
                                        ...pictureFields,
                                    });
                                }
                            }

                            await db.cards.update(stored.uuid, updates);
                            processedCardsRef.current.add(card.uuid);
                        }
                    });
                    for (const picture of unused) await removeImageRef(picture.imageId);

                } catch (error) {
                    if ((error as Error).name === "AbortError") {
                        break;
                    }
                    console.error("[Metadata] Batch error:", error);

                    // The catalogue could not be asked: the cards still waiting are not tried again
                    await db.transaction("rw", db.cards, async () => {
                        for (const card of batch) {
                            const stored = await stillAskedAbout(card);
                            if (stored) await db.cards.update(stored.uuid, { needsEnrichment: false, enrichmentRetryCount: (stored.enrichmentRetryCount ?? 0) + 1 });
                        }
                    });
                }
            }

            // MPC imports await this
            getCurrentSession()?.markEnrichmentComplete();

            useToastStore.getState().hideMetadataToast();

            setEnrichmentProgress(null);
        } finally {
            isEnrichingRef.current = false;
        }
    }, []);

    useEffect(() => {
        const checkAndEnrich = async () => {
            const projectId = useProjectStore.getState().currentProjectId;
            if (!projectId) return;
            const count = await db.cards
                .where('projectId').equals(projectId)
                .filter(c => !!c.needsEnrichment)
                .count();
            if (count > 0 && !isEnrichingRef.current) {
                await enrichCards();
            }
        };

        const initialTimer = setTimeout(checkAndEnrich, 1000);
        const retryInterval = setInterval(checkAndEnrich, 30000);

        return () => {
            clearTimeout(initialTimer);
            clearInterval(retryInterval);
            // The request itself is aborted by cancelAllProcessing (cancellationService)
        };
    }, [enrichCards]);

    useEffect(() => {
        let timeoutId: ReturnType<typeof setTimeout> | null = null;

        const handler = () => {
            if (timeoutId) clearTimeout(timeoutId);

            timeoutId = setTimeout(() => {
                if (!isEnrichingRef.current) {
                    void enrichCards();
                }
            }, 1500);
        };

        db.cards.hook("creating", handler);

        return () => {
            if (timeoutId) clearTimeout(timeoutId);
            db.cards.hook("creating").unsubscribe(handler);
        };
    }, [enrichCards]);

    const cancelEnrichment = useCallback(() => {
        getEnrichmentAbortController().abort();
        setEnrichmentProgress(null);
    }, []);

    return { enrichmentProgress, cancelEnrichment };
}
