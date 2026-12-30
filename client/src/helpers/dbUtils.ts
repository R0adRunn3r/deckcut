import { db, type Image } from "@/db";
import { ImageSource, type CardOption, type CardOverrides } from "../../../shared/types";
import { parseImageIdFromUrl } from "./imageHelper";
import { generateUUID } from "./uuid";
import { extractMpcIdentifierFromImageId, getMpcAutofillImageUrl } from "./mpcAutofillApi";
import { detectBleed } from "./cardDimensions";
import type { CardSize } from "./cardSize";
import { openAnotherProject, useProjectStore } from "@/store/projectStore";
import { cardSizeOf, useSettingsStore } from "@/store/settings";
import { bleedFieldsFor } from "./imageSpecs";
import { askToKeepStorage } from "./storageQuota";
import { gameOfSource, ownerOfPicture } from "@/games/descriptions";
import { explicitGameOf, gameOfCard, projectGameOf, sourceOfCard } from "@/games/legacy";

/** SHA-256, in hex. */
export async function hashBlob(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** bleedFieldsFor, without an `autoBleed` key when it is undefined. */
function newCardBleed(imageId: string | undefined, flag: boolean | undefined, mark?: boolean): Pick<CardOption, "hasBuiltInBleed" | "autoBleed"> {
  const fields = bleedFieldsFor(imageId, flag, mark);
  return fields.autoBleed === undefined ? { hasBuiltInBleed: fields.hasBuiltInBleed } : fields;
}

/**
 * Adds an upload, or one more reference to it when its content is already stored. Returns its id (the hash plus `suffix`).
 * @param cardSize used to detect the bleed when `hasBuiltInBleed` is not given
 */
export async function addUploadLibraryImage(
  blob: Blob,
  suffix: string = "",
  displayName?: string,
  hasBuiltInBleed?: boolean,
  cardSize: Pick<CardSize, "widthMm" | "heightMm"> = cardSizeOf(useSettingsStore.getState())
): Promise<string> {
  const hash = await hashBlob(blob);
  const imageId = suffix ? `${hash}${suffix}` : hash;
  let effectiveHasBleed = hasBuiltInBleed;
  if (effectiveHasBleed === undefined) {
    const bmp = await createImageBitmap(blob);
    effectiveHasBleed = detectBleed(bmp.width, bmp.height, cardSize);
    bmp.close();
  }

  await db.transaction("rw", db.images, db.user_images, async () => {
    const existingUserImage = await db.user_images.get(imageId);
    if (!existingUserImage) {
      await db.user_images.add({
        hash: imageId,
        data: blob,
        type: blob.type || 'image/png',
        createdAt: Date.now(),
        displayName: displayName || undefined,
        hasBuiltInBleed: effectiveHasBleed || undefined,
      });
    }

    const existingImage = await db.images.get(imageId);
    if (existingImage) {
      await db.images.update(imageId, {
        refCount: existingImage.refCount + 1,
      });
    } else {
      await db.images.add({
        id: imageId,
        originalBlob: blob,
        refCount: 1,
        source: 'upload-library',
      });
    }
  });

  return imageId;
}

/**
 * Adds a remote image, or `count` more references to it when it is already stored. Returns its id.
 * @param prints the card's other printings, for the artwork picker
 */
export async function addRemoteImage(
  imageUrls: string[],
  count: number = 1,
  source: ImageSource,
  prints?: Array<{ imageUrl: string; set: string; number: string; rarity?: string; faceName?: string }>
): Promise<string | undefined> {
  if (!imageUrls || imageUrls.length === 0) return undefined;

  const imageId = parseImageIdFromUrl(imageUrls[0]);

  await db.transaction("rw", db.images, async () => {
    const existingImage = await db.images.get(imageId);

    if (existingImage) {
      const updates: Partial<import("../db").Image> = {
        refCount: existingImage.refCount + count,
      };
      if (prints && !existingImage.prints) {
        updates.prints = prints;
      }
      await db.images.update(imageId, updates);
    } else {
      await db.images.add({
        id: imageId,
        sourceUrl: imageUrls[0],
        imageUrls: imageUrls,
        prints: prints,
        refCount: count,
        source: source,
      });
    }
  });

  return imageId;
}

/** addRemoteImage for many images in one batch. Returns each image's id by its first URL. */
export async function addRemoteImages(
  images: Array<{
    imageUrls: string[];
    count?: number;
    prints?: Array<{ imageUrl: string; set: string; number: string; rarity?: string; faceName?: string }>;
    source?: ImageSource;
  }>
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (!images || images.length === 0) return result;

  const inputsById = new Map<string, {
    id: string;
    urls: string[];
    count: number;
    prints?: Image['prints'];
    source?: ImageSource;
  }>();

  for (const img of images) {
    if (!img.imageUrls || img.imageUrls.length === 0) continue;

    const firstUrl = img.imageUrls[0];
    const imageId = parseImageIdFromUrl(firstUrl);
    result.set(firstUrl, imageId);

    const existing = inputsById.get(imageId);
    if (existing) {
      existing.count += (img.count ?? 1);
      if (img.prints && !existing.prints) {
        existing.prints = img.prints;
      }
    } else {
      inputsById.set(imageId, {
        id: imageId,
        urls: img.imageUrls,
        count: img.count ?? 1,
        prints: img.prints,
        source: img.source,
      });
    }
  }

  const imageIds = Array.from(inputsById.keys());
  const existingImages = await db.images.bulkGet(imageIds);

  const updates: { key: string; changes: Partial<Image> }[] = [];
  const inserts: Image[] = [];

  for (let i = 0; i < imageIds.length; i++) {
    const id = imageIds[i];
    const input = inputsById.get(id)!;
    const existing = existingImages[i];

    if (existing) {
      const changes: Partial<Image> = {
        refCount: existing.refCount + input.count,
      };
      if (input.prints && !existing.prints) {
        changes.prints = input.prints;
      }
      updates.push({ key: id, changes });
    } else {
      inserts.push({
        id,
        sourceUrl: input.urls[0],
        imageUrls: input.urls,
        refCount: input.count,
        prints: input.prints,
        source: input.source,
      });
    }
  }

  await db.transaction("rw", db.images, async () => {
    if (inserts.length > 0) {
      await db.images.bulkAdd(inserts);
    }
    if (updates.length > 0) {
      await db.images.bulkUpdate(updates);
    }
  });

  return result;
}

/**
 * Adds references to images. Must be called inside a transaction on db.images.
 * @param records the images as they were, to add back those deleted since
 */
export async function addImageRefs(uses: ReadonlyMap<string, number>, records?: ReadonlyMap<string, Image>): Promise<void> {
  const ids = [...uses.keys()];
  const images = await db.images.bulkGet(ids);
  const updates: { key: string; changes: { refCount: number } }[] = [];
  const missing: Image[] = [];
  ids.forEach((id, i) => {
    const count = uses.get(id)!;
    const image = images[i];
    const record = records?.get(id);
    if (image) updates.push({ key: id, changes: { refCount: image.refCount + count } });
    else if (record) missing.push({ ...record, refCount: count });
  });
  await db.images.bulkUpdate(updates);
  await db.images.bulkAdd(missing);
}

/**
 * Removes references from images and deletes the images left without any.
 * Must be called inside a transaction on db.cards and db.images, after the cards have been written.
 */
export async function dropImageRefs(uses: ReadonlyMap<string, number>): Promise<void> {
  const ids = [...uses.keys()];
  const images = await db.images.bulkGet(ids);
  const updates: { key: string; changes: { refCount: number } }[] = [];
  const unused: string[] = [];
  for (const [i, id] of ids.entries()) {
    const image = images[i];
    if (!image) continue;
    // An image stored again after a project switch counts one reference, however many cards show it
    const left = Math.max(0, image.refCount - uses.get(id)!) || await db.cards.where("imageId").equals(id).count();
    if (left > 0) updates.push({ key: id, changes: { refCount: left } });
    else unused.push(id);
  }
  await db.images.bulkUpdate(updates);
  await db.images.bulkDelete(unused);
}

/** The references of cards to images. Card backs are not counted: only the user deletes them. */
export function imageUsesOf(cards: readonly CardOption[]): Map<string, number> {
  const uses = new Map<string, number>();
  for (const { imageId, source } of cards) {
    if (imageId && source !== ImageSource.Cardback) uses.set(imageId, (uses.get(imageId) ?? 0) + 1);
  }
  return uses;
}

/** Drops one reference to an image, and the image with its last one. */
export async function removeImageRef(imageId: string, source?: ImageSource): Promise<void> {
  if (!imageId || source === ImageSource.Cardback) return;

  await db.transaction("rw", db.cards, db.images, () => dropImageRefs(new Map([[imageId, 1]])));
}

/**
 * Adds cards. Their images' references must already be counted (addRemoteImage, addUploadLibraryImage).
 * @param options.startOrder order of the first card; default: after every stored card
 */
export async function addCards(
  cardsData: Array<
    Omit<CardOption, "uuid" | "order"> & { order?: number; imageId?: string }
  >,
  options?: { startOrder?: number }
): Promise<CardOption[]> {
  const startOrder = options?.startOrder ?? ((await db.cards.orderBy("order").last())?.order ?? 0) + 10;

  const projectGame = projectGameOf(useSettingsStore.getState());
  const newCards: CardOption[] = cardsData.map((cardData, i) => ({
    ...cardData,
    game: cardData.game ?? gameOfSource(cardData.source, projectGame),
    ...newCardBleed(cardData.imageId, cardData.hasBuiltInBleed, cardData.autoBleed),
    uuid: generateUUID(),
    order: cardData.order ?? (startOrder + i * 10),
  }));

  if (newCards.length > 0) {
    await addToProjects(newCards);
    void askToKeepStorage();
  }
  return newCards;
}

/**
 * Stores new cards. A project can be deleted or replaced, even from another tab, while a list is still loading:
 * its cards then go to the open project.
 */
async function addToProjects(cards: CardOption[]): Promise<void> {
  const inTheirs = [...new Set(cards.flatMap((card) => card.projectId ?? []))];
  for (;;) {
    const gone = await db.transaction("rw", db.cards, db.projects, async () => {
      const there = new Set(await db.projects.where("id").anyOf(inTheirs).primaryKeys());
      const open = useProjectStore.getState().currentProjectId;
      const homeless = cards.filter((card) => card.projectId && !there.has(card.projectId));
      if (homeless.length > 0 && open) {
        // The project just deleted can still be the open one
        if (await db.projects.where("id").equals(open).count() === 0) return open;
        for (const card of homeless) card.projectId = open;
      }
      await db.cards.bulkAdd(cards);
      return undefined;
    });
    if (!gone) return;
    const opened = await openAnotherProject(gone);
    if (!opened || opened.id === gone) throw new Error("There is no project to add the cards to.");
  }
}

/** Renumbers a project's cards 10, 20, 30...: inserting between two cards halves the gap until floats run out of precision. */
export async function rebalanceCardOrders(projectId?: string): Promise<void> {
  if (!projectId) return;

  await db.transaction("rw", db.cards, async () => {
    const allCards = await db.cards.where('projectId').equals(projectId).toArray();

    // A back always has exactly its front's order
    const fronts = allCards
      .filter(c => !c.linkedFrontId)
      .sort((a, b) => a.order - b.order);

    const updates: { key: string; changes: { order: number } }[] = [];

    fronts.forEach((front, index) => {
      const newOrder = (index + 1) * 10;

      if (Math.abs(front.order - newOrder) > 0.001) {
        updates.push({ key: front.uuid, changes: { order: newOrder } });
      }

      if (front.linkedBackId) {
        const back = allCards.find(c => c.uuid === front.linkedBackId);
        if (back && Math.abs(back.order - newOrder) > 0.001) {
          updates.push({ key: back.uuid, changes: { order: newOrder } });
        }
      }
    });

    if (updates.length > 0) {
      await db.cards.bulkUpdate(updates);
    }
  });
}

/** Deletes a card with its linked back and drops their image references. Deleting a back unlinks it from its front. */
export async function deleteCard(uuid: string): Promise<void> {
  await db.transaction("rw", db.cards, db.images, db.cardbacks, async () => {
    const card = await db.cards.get(uuid);
    if (card) {
      const backCard = card.linkedBackId ? await db.cards.get(card.linkedBackId) : undefined;
      if (backCard) {
        await db.cards.delete(backCard.uuid);
      }

      if (card.linkedFrontId) {
        await db.cards.update(card.linkedFrontId, { linkedBackId: undefined });
      }

      await db.cards.delete(uuid);
      await dropImageRefs(imageUsesOf(backCard ? [card, backCard] : [card]));
    }
  });
}

/** Creates a back card, links it with its front both ways and returns its uuid. */
export async function createLinkedBackCard(
  frontUuid: string,
  backImageId: string | undefined,
  backName: string,
  options?: {
    hasBuiltInBleed?: boolean;
    usesDefaultCardback?: boolean;
    source?: ImageSource;
    overrides?: Partial<CardOption['overrides']>;
  }
): Promise<string> {
  const backUuid = generateUUID();

  await db.transaction("rw", db.cards, db.images, db.cardbacks, async () => {
    const frontCard = await db.cards.get(frontUuid);
    if (!frontCard) {
      throw new Error(`Front card not found: ${frontUuid}`);
    }

    const isCardback = options?.usesDefaultCardback || (backImageId?.startsWith('cardback_'));
    const backCard: CardOption = {
      uuid: backUuid,
      name: backName,
      order: frontCard.order,
      isUserUpload: frontCard.isUserUpload,
      imageId: backImageId,
      linkedFrontId: frontUuid,
      needsEnrichment: false,  // backs carry no catalogue data
      ...newCardBleed(backImageId, options?.hasBuiltInBleed),
      usesDefaultCardback: options?.usesDefaultCardback,
      overrides: options?.overrides,
      projectId: frontCard.projectId,
      game: gameOfCard(frontCard, projectGameOf(useSettingsStore.getState())),
      source: options?.source ?? (isCardback ? ImageSource.Cardback : sourceOfCard(frontCard)),
    };

    await db.cards.add(backCard);

    await db.cards.update(frontUuid, { linkedBackId: backUuid });

    const source = options?.source ?? (options?.usesDefaultCardback ? ImageSource.Cardback : undefined);
    if (backImageId && source !== ImageSource.Cardback) {
      const image = await db.images.get(backImageId);
      if (image) {
        await db.images.update(backImageId, { refCount: image.refCount + 1 });
      }
    }
  });

  return backUuid;
}

/**
 * Gives many fronts their backs in one transaction; a front that already has a back gets that one updated.
 * Returns the backs' uuids. Missing fronts are skipped, so the result can be shorter than `items`.
 */
export async function createLinkedBackCardsBulk(
  items: Array<{
    frontUuid: string;
    backImageId: string | undefined;
    backName: string;
    options?: {
      hasBuiltInBleed?: boolean;
      usesDefaultCardback?: boolean;
      source?: ImageSource;
      overrides?: CardOverrides;
      /** The printing shown on the back, when known */
      printing?: Pick<CardOption, 'set' | 'number' | 'ref'>;
    };
  }>
): Promise<string[]> {
  const newUuids: string[] = [];

  await db.transaction("rw", db.cards, db.images, db.cardbacks, async () => {
    const frontUuids = items.map(i => i.frontUuid);
    const frontCards = await db.cards.bulkGet(frontUuids);

    const backCardsToAdd: CardOption[] = [];
    const frontUpdates: { key: string; changes: Partial<CardOption>; }[] = [];
    const imageRefIncrements = new Map<string, number>();
    const existingBackIdsToUpdate: Array<{
      backUuid: string;
      newImageId: string | undefined;
      newName: string;
      options?: {
        hasBuiltInBleed?: boolean;
        usesDefaultCardback?: boolean;
        source?: ImageSource;
        overrides?: CardOverrides;
        printing?: Pick<CardOption, 'set' | 'number' | 'ref'>;
      };
      front: CardOption;
    }> = [];

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      // bulkGet keeps the order and returns undefined for a missing card
      const front = frontCards[i];

      if (!front) continue;

      if (front.linkedBackId) {
        existingBackIdsToUpdate.push({
          backUuid: front.linkedBackId,
          newImageId: item.backImageId,
          newName: item.backName,
          options: item.options,
          front,
        });
        newUuids.push(front.linkedBackId);
        continue;
      }

      const backUuid = generateUUID();
      newUuids.push(backUuid);

      const isCardback = item.options?.usesDefaultCardback || (item.backImageId?.startsWith('cardback_'));
      backCardsToAdd.push({
        uuid: backUuid,
        name: item.backName,
        order: front.order,
        isUserUpload: front.isUserUpload,
        imageId: item.backImageId,
        linkedFrontId: item.frontUuid,
        needsEnrichment: false,
        ...newCardBleed(item.backImageId, item.options?.hasBuiltInBleed),
        usesDefaultCardback: item.options?.usesDefaultCardback,
        overrides: item.options?.overrides,
        ...item.options?.printing,
        projectId: front.projectId,
        game: gameOfCard(front, projectGameOf(useSettingsStore.getState())),
        source: item.options?.source ?? (isCardback ? ImageSource.Cardback : sourceOfCard(front)),
      });

      frontUpdates.push({
        key: item.frontUuid,
        changes: { linkedBackId: backUuid }
      });

      if (item.backImageId && !isCardback) {
        imageRefIncrements.set(item.backImageId, (imageRefIncrements.get(item.backImageId) || 0) + 1);
      }
    }

    if (backCardsToAdd.length > 0) {
      await db.cards.bulkAdd(backCardsToAdd);
    }

    if (frontUpdates.length > 0) {
      await db.cards.bulkUpdate(frontUpdates);
    }

    await addImageRefs(imageRefIncrements);

    if (existingBackIdsToUpdate.length > 0) {
      const backUuids = existingBackIdsToUpdate.map(u => u.backUuid);
      const existingBacks = await db.cards.bulkGet(backUuids);

      const imageRefDecrements = new Map<string, number>();
      const imageRefIncrements = new Map<string, number>();

      for (let i = 0; i < existingBackIdsToUpdate.length; i++) {
        const update = existingBackIdsToUpdate[i];
        const existingBack = existingBacks[i];
        const isCardbackOld = existingBack?.source === ImageSource.Cardback || existingBack?.imageId?.startsWith('cardback_');
        const sourceNew = update.options?.source ?? (update.options?.usesDefaultCardback ? ImageSource.Cardback : undefined);
        const isCardbackNew = sourceNew === ImageSource.Cardback;

        if (existingBack?.imageId === update.newImageId && !isCardbackOld) continue;
        if (existingBack?.imageId && !isCardbackOld) {
          imageRefDecrements.set(existingBack.imageId, (imageRefDecrements.get(existingBack.imageId) || 0) + 1);
        }
        if (update.newImageId && !isCardbackNew) {
          imageRefIncrements.set(update.newImageId, (imageRefIncrements.get(update.newImageId) || 0) + 1);
        }
      }

      const projectGame = projectGameOf(useSettingsStore.getState());
      const sourceOfNew = (update: (typeof existingBackIdsToUpdate)[number]): ImageSource | undefined =>
        // An upload's id does not name a source: the front's is used
        update.options?.source
        ?? (update.options?.usesDefaultCardback || update.newImageId?.startsWith('cardback_') ? ImageSource.Cardback : undefined)
        ?? ownerOfPicture(update.newImageId)?.source
        ?? sourceOfCard(update.front);
      const cardUpdates = existingBackIdsToUpdate.map(update => ({
        key: update.backUuid,
        changes: {
          imageId: update.newImageId,
          name: update.newName,
          needsEnrichment: false,
          ...bleedFieldsFor(update.newImageId, update.options?.hasBuiltInBleed),
          usesDefaultCardback: update.options?.usesDefaultCardback,
          overrides: update.options?.overrides,
          // Set even when undefined: the previous picture's printing must not stay
          set: update.options?.printing?.set,
          number: update.options?.printing?.number,
          ref: update.options?.printing?.ref,
          game: gameOfCard(update.front, projectGame),
          source: sourceOfNew(update),
        },
      }));

      if (cardUpdates.length > 0) {
        await db.cards.bulkUpdate(cardUpdates);
      }
      await addImageRefs(imageRefIncrements);
      await dropImageRefs(imageRefDecrements);
    }
  });

  return newUuids;
}

/** Duplicates a card with its linked back, right after the original. */
export async function duplicateCard(uuid: string): Promise<void> {
  await db.transaction("rw", db.cards, db.images, db.cardbacks, async () => {
    const cardToCopy = await db.cards.get(uuid);
    if (!cardToCopy) return;

    const projectId = cardToCopy.projectId;
    const allCards = projectId
      ? await db.cards.where('projectId').equals(projectId).sortBy('order')
      : await db.cards.orderBy("order").toArray();
    // The card's own back has the same order and can come right after it
    const others = allCards.filter((c) => c.uuid !== cardToCopy.linkedBackId);
    const nextCard = others[others.findIndex((c) => c.uuid === uuid) + 1];

    let newOrder: number;
    if (nextCard) {
      newOrder = (cardToCopy.order + nextCard.order) / 2.0;
    } else {
      newOrder = cardToCopy.order + 1;
    }

    // No float is left between the two orders: renumber
    if (newOrder === cardToCopy.order || newOrder === nextCard?.order) {
      const fronts = allCards.filter((c) => !c.linkedFrontId);
      const orders = new Map(fronts.map((c, i) => [c.uuid, (i + 1) * 10]));
      await db.cards.bulkUpdate(allCards.flatMap((c) => {
        const order = orders.get(c.linkedFrontId ?? c.uuid);
        return order === undefined ? [] : [{ key: c.uuid, changes: { order } }];
      }));
      newOrder = (orders.get(cardToCopy.linkedFrontId ?? uuid) ?? cardToCopy.order) + 5;
    }

    const newFrontUuid = generateUUID();
    let newBackUuid: string | undefined;
    // Some stored cards record no game; the copies always do
    const projectGame = projectGameOf(useSettingsStore.getState());

    if (cardToCopy.linkedBackId) {
      const backCard = await db.cards.get(cardToCopy.linkedBackId);
      if (backCard) {
        newBackUuid = generateUUID();

        const newBackCard: CardOption = {
          ...backCard,
          ...explicitGameOf(backCard, projectGame, cardToCopy),
          uuid: newBackUuid,
          order: newOrder,
          linkedFrontId: newFrontUuid,
          linkedBackId: undefined,
        };
        await db.cards.add(newBackCard);

        if (backCard.imageId && backCard.source !== ImageSource.Cardback) {
          const backImage = await db.images.get(backCard.imageId);
          if (backImage) {
            await db.images.update(backCard.imageId, {
              refCount: backImage.refCount + 1,
            });
          }
        }
      }
    }

    const newCard: CardOption = {
      ...cardToCopy,
      ...explicitGameOf(cardToCopy, projectGame),
      uuid: newFrontUuid,
      order: newOrder,
      linkedBackId: newBackUuid,
      linkedFrontId: undefined,
    };

    await db.cards.add(newCard);

    if (cardToCopy.imageId) {
      const image = await db.images.get(cardToCopy.imageId);
      if (image) {
        await db.images.update(cardToCopy.imageId, {
          refCount: image.refCount + 1,
        });
      }
    }
  });
}

/**
 * Changes the picture of one or more cards and counts the image references, in one transaction.
 * Returns the uuids of the cards written.
 * @param applyToAll change every card with the same name in the card's project
 * @param stillWanted called with each card as stored, inside the transaction; false leaves the card unchanged
 */
export async function changeCardArtwork(
  oldImageId: string | undefined,
  newImageId: string,
  cardToUpdate: CardOption,
  applyToAll: boolean,
  newName?: string,
  newImageUrls?: string[],
  cardMetadata?: Partial<Pick<CardOption, 'set' | 'number' | 'colors' | 'cmc' | 'type_line' | 'rarity' | 'mana_cost' | 'lang' | 'token_parts' | 'needs_token' | 'isToken' | 'ref' | 'variant' | 'attributes' | 'needsEnrichment' | 'usesDefaultCardback'>>,
  hasBuiltInBleed?: boolean,
  overrides?: Partial<CardOption['overrides']>,
  newImageSource?: ImageSource,
  stillWanted?: (card: CardOption) => boolean
): Promise<string[]> {
  return db.transaction("rw", db.cards, db.images, db.cardbacks, db.user_images, async () => {
    if (oldImageId === newImageId && !newName && !newImageUrls && !cardMetadata) {
      return [];
    }

    // Read again: the caller's copy can be out of date
    const cardsToUpdate = (applyToAll
      ? await db.cards.where("name").equals(cardToUpdate.name).filter((card) => card.projectId === cardToUpdate.projectId).toArray()
      : [(await db.cards.get(cardToUpdate.uuid)) ?? cardToUpdate]
    ).filter((card) => stillWanted?.(card) ?? true);

    if (cardsToUpdate.length === 0) return [];

    const cardsWithNewPicture = cardsToUpdate.filter((card) => card.imageId !== newImageId);

    let newImageIsUploadLibrary = false;
    if (newImageId) {
      const userImg = await db.user_images.get(newImageId);
      if (userImg) newImageIsUploadLibrary = true;
    }

    const isCardback = newImageId?.startsWith('cardback_') || newImageSource === ImageSource.Cardback;
    const newSource: ImageSource = newImageSource
      || (isCardback ? ImageSource.Cardback
        : newImageIsUploadLibrary ? ImageSource.UploadLibrary
          : ownerOfPicture(newImageId)?.source ?? ImageSource.Scryfall);
    const projectGame = projectGameOf(useSettingsStore.getState());
    const changes: Partial<CardOption> = {
      imageId: newImageId,
      isUserUpload: newImageIsUploadLibrary,
      ...bleedFieldsFor(newImageId, hasBuiltInBleed ?? false),
      needsEnrichment: false,
      enrichmentRetryCount: undefined,
      enrichmentNextRetryAt: undefined,
      lookupError: undefined,
      awaitsChoice: undefined,
      source: newSource,
    };
    if (newName) {
      changes.name = newName;
    }
    if (cardMetadata) {
      Object.assign(changes, cardMetadata);
    }
    if (overrides) {
      changes.overrides = { ...cardToUpdate.overrides, ...overrides };
    }

    // A picture from a game's source moves the card to that game; any other leaves its game.
    // A stored back without a game takes its front's.
    const frontIds = cardsToUpdate.filter((c) => c.game === undefined && c.linkedFrontId).map((c) => c.linkedFrontId!);
    const fronts = new Map<string, CardOption>();
    for (const front of await db.cards.bulkGet(frontIds)) {
      if (front) fronts.set(front.uuid, front);
    }
    await db.cards.bulkUpdate(
      cardsToUpdate.map((c) => ({
        key: c.uuid,
        changes: {
          ...changes,
          game: gameOfSource(newSource, gameOfCard(c, projectGame, c.linkedFrontId ? fronts.get(c.linkedFrontId) : undefined)),
        },
      }))
    );

    const newIsCardback = newImageSource === ImageSource.Cardback || (newImageId && newImageId.startsWith('cardback_'));
    if (!newIsCardback) {
      const newImage = await db.images.get(newImageId);
      if (newImage) {
        const updates: Partial<import("../db").Image> = {
          refCount: newImage.refCount + cardsWithNewPicture.length,
        };
        if (newImageUrls && newImageUrls.length > 0) {
          updates.imageUrls = newImageUrls;
        }
        if (hasBuiltInBleed !== undefined && oldImageId !== newImageId) {
          if (newImage.generatedHasBuiltInBleed !== hasBuiltInBleed) {
            updates.displayBlob = undefined;
            updates.displayBlobDarkened = undefined;
            updates.exportBlob = undefined;
            updates.exportBlobDarkened = undefined;
            updates.generatedHasBuiltInBleed = undefined;
            updates.generatedBleedMode = undefined;
          }
        }
        await db.images.update(newImageId, updates);
      } else {
        if (newImageIsUploadLibrary) {
          const userImage = await db.user_images.get(newImageId);
          await db.images.add({
            id: newImageId,
            originalBlob: userImage?.data,
            refCount: cardsToUpdate.length,
            source: 'upload-library',
          });
        } else {
          const oldImage = oldImageId ? await db.images.get(oldImageId) : undefined;
          const isMpcImage = extractMpcIdentifierFromImageId(newImageId) !== null;
          let sourceUrl: string;
          if (isMpcImage) {
            sourceUrl = getMpcAutofillImageUrl(newImageId);
          } else {
            sourceUrl = newImageId;
          }

          const imageUrls = newImageUrls || (newName ? [sourceUrl] : (oldImage?.imageUrls || [sourceUrl]));

          await db.images.add({
            id: newImageId,
            sourceUrl: sourceUrl,
            imageUrls: imageUrls,
            refCount: cardsToUpdate.length,
            source: newSource,
          });
        }
      }
    } else {
        // A card back in use needs a record in db.images too
        const newImage = await db.images.get(newImageId);
        if (!newImage) {
            const cb = await db.cardbacks.get(newImageId);
            if (cb) {
                await db.images.add({
                    ...cb,
                    id: newImageId,
                    refCount: 1,
                    source: ImageSource.Cardback,
                });
            }
        }
    }

    await dropImageRefs(imageUsesOf(cardsWithNewPicture.filter((card) => !card.imageId?.startsWith('cardback_'))));
    return cardsToUpdate.map((card) => card.uuid);
  });
}

import { sortManual } from "./sortAndFilterUtils";

/** By `order`, each front before its back (they share the same order). */
export function sortCards(cards: CardOption[]): CardOption[] {
  return sortManual(cards);
}
