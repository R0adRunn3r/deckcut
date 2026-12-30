/**
 * Card backs: built-in, uploaded and MPC-imported. They live in their own table (db.cardbacks), so clearing the
 * cards keeps them.
 */

import { db, type Cardback } from '../db';
import { debugLog } from './debug';
import { ImageSource } from '../../../shared/types';
import type { CardbackSource } from '../../../shared/types';
import type { MpcAutofillCard } from './mpcAutofillApi';
import { getMpcAutofillImageUrl, fetchPrebuiltCardbacks } from './mpcAutofillApi';
import { bucketDpiFromHeight } from './imageProcessing';
import { BUILT_IN_BLEED_MM, STANDARD_CARD_SIZE } from './cardSize';
import { SHAPE_EXACT, aspectDeviation, cardAspects } from './cardDimensions';
import { whenServerKnown } from '../store/serverStatus';
import { communitySource, ownerOfPicture, sourceInfo } from '../games/descriptions';

/** The name of the source an id or URL belongs to, else of the community source, where shared card backs come from. */
function sourceNameOf(pictureIdOrUrl: string | undefined): string | undefined {
    return sourceInfo(ownerOfPicture(pictureIdOrUrl)?.source)?.source.name ?? communitySource()?.name;
}

export interface CardbackOption {
    id: string;
    name: string;
    imageUrl: string;
    /** Display name */
    source: string;
    origin: CardbackSource;
    hasBuiltInBleed?: boolean;
    displayBleedWidth?: number;
    dpi?: number;
    tags?: string[];
    isFullyIngested?: boolean;
}

/**
 * Absolute URL of a file in client/public/cardbacks. BASE_URL is './', so it is resolved against the page:
 * this works in a sub-folder, on the dev server and under Electron's file://.
 */
export function builtinCardbackUrl(file: string): string {
    const relative = `${import.meta.env.BASE_URL}cardbacks/${file}`;
    try {
        const base = typeof document !== 'undefined' ? document.baseURI : self.location.href;
        return new URL(relative, base).href;
    } catch {
        return relative;
    }
}

/** Static files shipped with the client, so they work without a server. The first one stands in for a missing retired one. */
export const BUILTIN_CARDBACKS: CardbackOption[] = [
    {
        id: 'cardback_builtin_deckcut',
        name: 'Deckcut',
        imageUrl: builtinCardbackUrl('deckcut.png'),
        source: 'Deckcut',
        hasBuiltInBleed: true,
        origin: 'builtin',
    },
    {
        id: 'cardback_builtin_blank',
        name: 'Blank (No Back)',
        imageUrl: '',  // drawn as plain white without cut guides
        source: 'Deckcut',
        hasBuiltInBleed: true,
        origin: 'builtin',
    },
];

/** Built-in card backs without a file: only a browser that has the picture stored can use them. */
export const RETIRED_CARDBACKS: CardbackOption[] = [
    {
        id: 'cardback_builtin_mtg',
        name: 'Rose',
        imageUrl: '',
        source: 'Deckcut',
        hasBuiltInBleed: false,
        origin: 'builtin',
    },
];

/** In library order. */
export const KNOWN_BUILTIN_CARDBACKS: CardbackOption[] = [...RETIRED_CARDBACKS, ...BUILTIN_CARDBACKS];

const hasPicture = (stored: Cardback | undefined) => !!(stored?.originalBlob || stored?.displayBlob);

/**
 * The built-in card back to use for an id: its own, or the Deckcut one in place of a retired card back
 * whose picture is not stored here. Undefined when the id is not of a built-in one.
 */
export async function builtinCardbackFor(id: string): Promise<CardbackOption | undefined> {
    const retired = RETIRED_CARDBACKS.find((cardback) => cardback.id === id);
    if (!retired) return BUILTIN_CARDBACKS.find((cardback) => cardback.id === id);
    return hasPicture(await db.cardbacks.get(id)) ? retired : BUILTIN_CARDBACKS[0];
}

const BUILTIN_VERSION = 6; // bump to make stored built-ins be fetched again

let builtinCardbacksEnsured = false;

/** Stores the built-in card backs in the table, where linked back cards look them up. */
export async function ensureBuiltinCardbacksInDb(forceCheck = false): Promise<void> {
    if (builtinCardbacksEnsured && !forceCheck) {
        try {
            const ids = BUILTIN_CARDBACKS.map(cb => cb.id);
            const existingItems = await db.cardbacks.bulkGet(ids);
            const allExist = existingItems.every(item => item !== undefined);
            if (allExist) return;
        } catch {
            // Rebuilt below
        }
        builtinCardbacksEnsured = false;
    }

    for (const cardback of KNOWN_BUILTIN_CARDBACKS) {
        try {
            const existing = await db.cardbacks.get(cardback.id);
            const isRetired = RETIRED_CARDBACKS.includes(cardback);
            if (isRetired && !hasPicture(existing)) continue;

            if (cardback.id === 'cardback_builtin_blank') {
                if (existing) continue;
                await db.cardbacks.put({
                    id: cardback.id,
                    sourceUrl: '',
                    hasBuiltInBleed: true,
                });
                continue;
            }

            const needsUpdate = !existing?.displayBlob ||
                !existing?.displayBlobDarkened ||
                !existing?.originalBlob ||
                existing.displayBleedWidth === undefined ||
                existing.source !== 'cardback' ||
                (existing.displayVersion || 0) < BUILTIN_VERSION;

            let blob: Blob;
            const kept = existing?.originalBlob ?? (isRetired ? existing?.displayBlob : undefined);
            if (kept && (isRetired || !needsUpdate)) {
                blob = kept;
            } else {
                const response = await fetch(cardback.imageUrl);
                if (!response.ok) throw new Error(`HTTP ${response.status} fetching ${cardback.imageUrl}`);
                blob = await response.blob();
            }

            if (!needsUpdate && existing?.displayBlob) {
                // Some stored records point to a server URL: only the address is corrected
                if (!isRetired && existing.sourceUrl !== cardback.imageUrl) {
                    await db.cardbacks.update(cardback.id, { sourceUrl: cardback.imageUrl });
                }
                continue;
            }

            const displayBlob = await generateCardbackDisplayBlob(blob);

            invalidateCardbackUrl(cardback.id);
            await db.cardbacks.put({
                id: cardback.id,
                sourceUrl: cardback.imageUrl,
                originalBlob: blob,
                hasBuiltInBleed: cardback.hasBuiltInBleed,
                source: 'cardback',
                displayBlob,
                displayBlobDarkened: displayBlob,
                displayBleedWidth: cardback.hasBuiltInBleed ? BUILT_IN_BLEED_MM : 0,
                exportBlob: undefined,
                exportBlobDarkened: undefined,
                displayVersion: BUILTIN_VERSION,
            });
        } catch (error) {
            console.error(`Failed to store builtin cardback ${cardback.id}:`, error);
        }
    }
    builtinCardbacksEnsured = true;

    void syncMpcCardbackLibrary();
}

/** Stores the metadata of the MPC card backs, so they can be browsed offline; images load on demand. */
export async function syncMpcCardbackLibrary(force = false): Promise<void> {
    try {
        const mpcCount = await db.cardbacks.filter(cb => cb.id.startsWith('cardback_mpc_')).count();
        if (mpcCount > 0 && !force) return;

        debugLog(`[CardbackLib] Pulling MPC cardback library metadata...`);
        const prebuilt = await fetchPrebuiltCardbacks();
        const entries = Object.entries(prebuilt);
        if (entries.length === 0) return;

        await db.transaction('rw', db.cardbacks, async () => {
            const ids = entries.map(([identifier]) => `cardback_mpc_${identifier}`);
            const existingItems = await db.cardbacks.bulkGet(ids);

            const toPut: Cardback[] = [];

            for (let i = 0; i < entries.length; i++) {
                const [identifier, card] = entries[i];
                const id = ids[i];
                const existing = existingItems[i];

                if (!existing) {
                    toPut.push({
                        id,
                        sourceUrl: getMpcAutofillImageUrl(identifier, 'large'),
                        displayName: card.name,
                        hasBuiltInBleed: true,
                        source: ImageSource.Cardback,
                        displayVersion: 1,
                        mpcSource: card.sourceName,
                        tags: card.tags,
                        exportDpi: card.dpi,
                    });
                } else {
                    let needsUpdate = false;
                    const updated = { ...existing };

                    if (!existing.source) { updated.source = ImageSource.Cardback; needsUpdate = true; }
                    if (!existing.mpcSource && card.sourceName) { updated.mpcSource = card.sourceName; needsUpdate = true; }
                    if (!existing.tags && card.tags) { updated.tags = card.tags; needsUpdate = true; }
                    if (!existing.exportDpi && card.dpi) { updated.exportDpi = card.dpi; needsUpdate = true; }

                    if (!existing.originalBlob && updated.sourceUrl && !updated.sourceUrl.includes('size=large')) {
                        updated.sourceUrl = getMpcAutofillImageUrl(identifier, 'large');
                        needsUpdate = true;
                    }

                    if (needsUpdate) {
                        toPut.push(updated);
                    }
                }
            }

            if (toPut.length > 0) {
                await db.cardbacks.bulkPut(toPut);
            }
        });
        debugLog(`[CardbackLib] Synced ${entries.length} MPC cardbacks`);
    } catch (error) {
        console.error('[CardbackLib] Failed to sync MPC cardback library:', error);
    }
}

async function generateCardbackDisplayBlob(blob: Blob, options: { isHighRes?: boolean } = {}): Promise<Blob> {
    const bitmap = await createImageBitmap(blob);
    // A standard card at about 300 dpi: 744 x 1039 px, or 820 x 1115 px with 1/8 inch of bleed.
    // A picture of another shape gets the same width and keeps its own proportions.
    const shapes = cardAspects(STANDARD_CARD_SIZE);
    const aspect = bitmap.width / bitmap.height;
    const isProbablyBleed = (Math.abs(aspect - shapes.withBleed) < 0.01);

    const scale = options.isHighRes ? 2.0 : 1.0;

    const targetWidth = Math.round((isProbablyBleed ? 820 : 744) * scale);
    const standardShape = aspectDeviation(aspect, isProbablyBleed ? shapes.withBleed : shapes.card) <= SHAPE_EXACT;
    const targetHeight = standardShape
        ? Math.round((isProbablyBleed ? 1115 : 1039) * scale)
        : Math.max(1, Math.round(targetWidth * bitmap.height / bitmap.width));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        bitmap.close();
        return blob;
    }

    // Halved in steps: one large reduction aliases
    let curWidth = bitmap.width;
    let curHeight = bitmap.height;

    const tempCanvas1 = document.createElement('canvas');
    const tempCtx1 = tempCanvas1.getContext('2d');
    const tempCanvas2 = document.createElement('canvas');
    const tempCtx2 = tempCanvas2.getContext('2d');

    if (!tempCtx1 || !tempCtx2) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.filter = 'blur(0.4px)';
        ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
    } else {
        let drawSource: CanvasImageSource = bitmap;
        let activeCanvas = tempCanvas1;
        let activeCtx = tempCtx1;

        while (curWidth > targetWidth * 2) {
            curWidth = Math.floor(curWidth * 0.5);
            curHeight = Math.floor(curHeight * 0.5);

            activeCanvas.width = curWidth;
            activeCanvas.height = curHeight;
            activeCtx.imageSmoothingEnabled = true;
            activeCtx.imageSmoothingQuality = 'high';
            activeCtx.clearRect(0, 0, curWidth, curHeight);

            if (drawSource === bitmap) {
                activeCtx.filter = 'blur(0.4px)';
            } else {
                activeCtx.filter = 'none';
            }

            activeCtx.drawImage(drawSource, 0, 0, curWidth, curHeight);

            drawSource = activeCanvas;
            if (activeCanvas === tempCanvas1) {
                activeCanvas = tempCanvas2;
                activeCtx = tempCtx2;
            } else {
                activeCanvas = tempCanvas1;
                activeCtx = tempCtx1;
            }
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        if (drawSource === bitmap) {
            ctx.filter = 'blur(0.4px)';
        } else {
            ctx.filter = 'none';
        }
        ctx.drawImage(drawSource, 0, 0, targetWidth, targetHeight);
    }

    bitmap.close();
    return new Promise<Blob>((resolve) => {
        canvas.toBlob((result) => {
            resolve(result || blob);
        }, 'image/png');
    });
}

export async function ingestMpcCardback(card: MpcAutofillCard): Promise<string> {
    const id = `cardback_mpc_${card.identifier}`;
    const existing = await db.cardbacks.get(id);

    if (existing?.originalBlob && existing?.displayBlob) {
        if (!existing.mpcSource && card.sourceName) {
            await db.cardbacks.update(id, {
                mpcSource: card.sourceName,
                tags: card.tags,
                exportDpi: card.dpi
            });
        }
        return id;
    }

    if (!(await whenServerKnown())) {
        throw new Error(`${sourceNameOf(card.identifier) ?? 'These'} card backs need the Deckcut server.`);
    }
    const url = getMpcAutofillImageUrl(card.identifier, 'full');
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status} fetching ${url}`);

    const blob = await response.blob();
    const displayBlob = await generateCardbackDisplayBlob(blob);

    await db.cardbacks.put({
        ...existing,
        id,
        sourceUrl: url,
        originalBlob: blob,
        displayName: card.name,
        hasBuiltInBleed: true,
        source: ImageSource.Cardback,
        displayBlob,
        displayBlobDarkened: displayBlob,
        displayBleedWidth: BUILT_IN_BLEED_MM,
        mpcSource: card.sourceName,
        tags: card.tags,
        exportDpi: card.dpi,
    });
    return id;
}

/** Card backs whose full picture usableCardback has requested: once per session */
const askedFor = new Set<string>();

/**
 * Resolves a card back id from a share link or an order file; an MPC one is added to the library when missing.
 * The returned id and name are those to store: they can be of another card back (builtinCardbackFor).
 * Null for an id from another user's uploads, whose picture is only on their device.
 */
export async function usableCardback(id: string, name: string): Promise<{ id: string; name: string; hasBuiltInBleed: boolean } | null> {
    const builtin = await builtinCardbackFor(id);
    if (builtin) return { id: builtin.id, name: builtin.id === id ? name : builtin.name, hasBuiltInBleed: builtin.hasBuiltInBleed ?? false };

    const existing = await db.cardbacks.get(id);
    if (id.startsWith('cardback_mpc_')) {
        const identifier = id.replace('cardback_mpc_', '');
        if (!existing) {
            await db.cardbacks.put({
                id,
                sourceUrl: getMpcAutofillImageUrl(identifier, 'large'),
                displayName: name,
                hasBuiltInBleed: true,
                source: ImageSource.Cardback,
                displayVersion: 1,
            });
        }
        if (!existing?.originalBlob && !askedFor.has(id)) {
            askedFor.add(id);
            void ingestMpcCardback({
                identifier, name: existing?.displayName ?? name, sourceName: existing?.mpcSource ?? '', tags: existing?.tags ?? [], dpi: existing?.exportDpi ?? 0,
                smallThumbnailUrl: '', mediumThumbnailUrl: '', source: '', extension: '', size: 0,
            }).catch((error) => console.warn(`[CardbackLib] Could not fetch the card back ${id}:`, error));
        }
        return { id, name, hasBuiltInBleed: true };
    }
    return existing ? { id, name, hasBuiltInBleed: existing.hasBuiltInBleed ?? false } : null;
}

const cardbackUrlCache = new Map<string, string>();

/** Must be called when a card back is updated or deleted. */
export function invalidateCardbackUrl(id: string) {
    const url = cardbackUrlCache.get(id);
    if (url) {
        URL.revokeObjectURL(url);
        cardbackUrlCache.delete(id);
    }
}

export function revokeAllCardbackUrls(): void {
    cardbackUrlCache.forEach(url => URL.revokeObjectURL(url));
    cardbackUrlCache.clear();
}

/** For tests. */
export function _resetCardbackState(): void {
    revokeAllCardbackUrls();
    builtinCardbacksEnsured = false;
}

export async function getAllCardbacks(): Promise<CardbackOption[]> {
    await ensureBuiltinCardbacksInDb();

    const cardbackImages = (await db.cardbacks.toArray())
        .filter(img => hasPicture(img) || !RETIRED_CARDBACKS.some(b => b.id === img.id));

    const cardbackOptions: CardbackOption[] = await Promise.all(cardbackImages.map(async img => {
        const builtinInfo = KNOWN_BUILTIN_CARDBACKS.find(b => b.id === img.id);

        const name = builtinInfo?.name
            || img.displayName
            || img.sourceUrl?.split('/').pop()
            || 'Uploaded Cardback';

        const hasBuiltInBleed = img.hasBuiltInBleed ?? builtinInfo?.hasBuiltInBleed ?? false;

        // On a card back, exportDpi holds the resolution of the original image
        let dpi = img.exportDpi || img.displayDpi;
        if (!dpi && img.id !== 'cardback_builtin_blank') {
            if (builtinInfo) {
                dpi = Infinity; // passes every resolution filter
            } else if (img.originalBlob) {
                try {
                    const bitmap = await createImageBitmap(img.originalBlob);
                    dpi = bucketDpiFromHeight(bitmap.height);
                    bitmap.close();

                    db.cardbacks.update(img.id, { exportDpi: dpi }).catch(console.error);
                } catch (e) {
                    console.error(`[CardbackLib] Failed to determine DPI for ${img.id}:`, e);
                }
            }
        }

        let imageUrl = '';
        const isMpc = img.id.startsWith('cardback_mpc_');
        
        if (isMpc) {
            const identifier = img.id.replace('cardback_mpc_', '');
            imageUrl = getMpcAutofillImageUrl(identifier, 'large');
            if (cardbackUrlCache.has(img.id)) {
                URL.revokeObjectURL(cardbackUrlCache.get(img.id)!);
                cardbackUrlCache.delete(img.id);
            }
        } else if (cardbackUrlCache.has(img.id)) {
            imageUrl = cardbackUrlCache.get(img.id)!;
        } else {
            if (img.displayBlob) {
                imageUrl = URL.createObjectURL(img.displayBlob);
                cardbackUrlCache.set(img.id, imageUrl);
            } else if (img.originalBlob) {
                imageUrl = URL.createObjectURL(img.originalBlob);
                cardbackUrlCache.set(img.id, imageUrl);
            } else {
                imageUrl = img.sourceUrl || '';
            }
        }

        const origin: CardbackSource = builtinInfo ? 'builtin' : img.id.startsWith('cardback_mpc_') ? 'mpc' : 'uploaded';

        // mpcSource is the contributor's name, such as "JohnPrime"; some stored records lack it
        let sourceDisplayName = img.mpcSource;

        if (!sourceDisplayName) {
            if (origin === 'builtin') sourceDisplayName = 'Deckcut';
            else if (origin === 'uploaded') sourceDisplayName = 'My Uploads';
            else {
                const sourceName = sourceNameOf(img.sourceUrl ?? img.id);
                sourceDisplayName = sourceName ? `${sourceName} (saved)` : 'Saved';
            }
        }

        return {
            id: img.id,
            name,
            imageUrl,
            source: sourceDisplayName,
            origin,
            hasBuiltInBleed,
            displayBleedWidth: img.displayBleedWidth,
            dpi,
            tags: img.tags,
            isFullyIngested: origin === 'builtin' || !!img.originalBlob,
        };
    }));

    const priorityOrder = KNOWN_BUILTIN_CARDBACKS.map(b => b.id);
    return cardbackOptions.sort((a, b) => {
        const aIndex = priorityOrder.indexOf(a.id);
        const bIndex = priorityOrder.indexOf(b.id);

        if (aIndex !== -1 && bIndex !== -1) {
            return aIndex - bIndex;
        }
        if (aIndex !== -1) return -1;
        if (bIndex !== -1) return 1;
        return a.name.localeCompare(b.name);
    });
}


