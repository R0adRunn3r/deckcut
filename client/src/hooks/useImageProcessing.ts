import { API_BASE } from "@/constants";
import { db, type Image, type Cardback } from "../db";
import { ImageProcessor, Priority, QUEUE_FULL } from "../helpers/imageProcessor";
import { useSettingsStore, useProjectStore } from "../store";
import { useLoadingStore } from "../store/loading";
import { usePictureFailures } from "../store/pictureFailures";
import { markCardProcessed, markCardFailed } from "../helpers/importSession";
import { ImageSource, type CardOption } from "../../../shared/types";
import { ownerOfPicture, pictureGroupOf } from "@/games/descriptions";
import { sourceOfCard } from "@/games/legacy";
import { useCallback, useRef, useState, useEffect } from "react";
import { declaredPictureBleed, getEffectiveBleedMode, getExpectedBleedWidth, getHasBuiltInBleed, isBuiltInBackId, keepsClearAreas, preparedGeometryKey, preparedReadingIsCurrent, type GlobalSettings } from "../helpers/imageSpecs";
import { keepAutomaticReading } from "../helpers/automaticBleed";
import { earlierPreparationStands, preparedBeforeCardKey } from "../helpers/earlierPreparation";
import { EDGE_RULES, hasEarlierEdges } from "../helpers/pictureEdges";
import { getLoadableImageUrl } from "../helpers/imageHelper";
import { isServerAvailable, recheckServer, useServerStatusStore } from "../store/serverStatus";
import { relayUrlNow } from "../games/availability";
import { darkenModeToInt } from "../components/CardCanvas/types";
import { dropPreRenderedEffects, emergencyCleanup } from "../helpers/cacheUtils";
import { debugLog } from "@/helpers/debug";
import { projectPreparedDpi } from "@/helpers/pdf/resolution";
import { expectedRenderKey, preparedRenderKey, resolveBleedFill, type ResolvedBleedFill } from "@/helpers/bleedFill";

/** Pause before a picture rejected by a full queue is queued again */
const FULL_QUEUE_PAUSE_MS = 1_000;

function currentFill(card: CardOption): ResolvedBleedFill {
  const s = useSettingsStore.getState();
  return resolveBleedFill(card, { bleedFill: s.bleedFill, bleedSolidMode: s.bleedSolidMode, bleedSolidColor: s.bleedSolidColor });
}

function getGlobalSettings(bleedWidth: number): GlobalSettings {
  const state = useSettingsStore.getState();
  return {
    bleedEdgeWidth: bleedWidth,
    bleedEdgeUnit: 'mm',
    withBleedSourceAmount: state.withBleedSourceAmount,
    withBleedTargetMode: state.withBleedTargetMode,
    withBleedTargetAmount: state.withBleedTargetAmount,
    noBleedTargetMode: state.noBleedTargetMode,
    noBleedTargetAmount: state.noBleedTargetAmount,
  };
}

/**
 * The address the worker is given for a stored picture: the stored web address, which identifies the source,
 * or the loadable address of anything else (e.g. a bare MPC file id). Undefined when it cannot be loaded here.
 */
async function pictureForWorker(stored: string): Promise<string | undefined> {
  const loadable = await getLoadableImageUrl(stored);
  if (!loadable) return undefined;
  return /^https?:\/\//i.test(stored) ? stored : loadable;
}

/** Prefers `db.images`, where processed blobs are stored; falls back to `db.cardbacks` for cardbacks. */
async function getImageOrCardback(imageId: string, source?: ImageSource): Promise<Image | Cardback | undefined> {
  const image = await db.images.get(imageId);
  if (image && (image.originalBlob || image.displayBlob)) {
    return image;
  }
  if (source === ImageSource.Cardback || imageId.startsWith('cardback_')) {
    const cb = await db.cardbacks.get(imageId);
    if (cb) {
        // The image record may exist without its blobs
        return image ? { ...cb, ...image } as typeof image : cb;
    }
  }
  return image;
}

/** Writes only to `db.images`: `db.cardbacks` keeps the unprocessed originals. */
async function updateImageOrCardback(card: CardOption, imageId: string, updates: Partial<Image | Cardback>): Promise<void> {
  const existing = await db.images.get(imageId);
  if (existing) {
    const merged = { ...existing, ...updates };
    await db.images.put(merged);
  } else {
    let originalData: Partial<Cardback> = {};
    if (card.source === ImageSource.Cardback || imageId.startsWith('cardback_')) {
       const cb = await db.cardbacks.get(imageId);
       if (cb) {
           originalData = {
               originalBlob: cb.originalBlob,
               sourceUrl: cb.sourceUrl,
               exportDpi: cb.exportDpi,
               mpcSource: cb.mpcSource,
               tags: cb.tags,
               displayName: cb.displayName,
               hasBuiltInBleed: cb.hasBuiltInBleed
           };
       }
    }
    await db.images.add({
      id: imageId,
      refCount: 1,
      source: card.source,
      ...originalData,
      ...updates,
    } as Image);
  }
}

export function useImageProcessing({
  unit,
  bleedEdgeWidth,
  imageProcessor,
}: {
  unit: "mm" | "in";
  bleedEdgeWidth: number;
  imageProcessor: ImageProcessor;
}) {
  // Capped at PREPARED_EXPORT_MAX_DPI; exports at higher resolutions render each card from its source
  const dpi = useSettingsStore((state) => projectPreparedDpi(state));
  const darkenMode = useSettingsStore((state) => state.darkenMode);
  // Bleed settings are read with useSettingsStore.getState() at the time of use, to avoid stale closures

  // Keyed by imageId: several cards can share an image
  const [imageLoadingMap, setImageLoadingMap] = useState<
    Record<string, "idle" | "loading" | "error">
  >({});
  const inFlight = useRef<Record<string, Promise<boolean>>>({});
  // Processed successfully in this session
  const processedImageIds = useRef<Set<string>>(new Set());
  // Pictures with outdated edges whose source could not be loaded in this session: kept as they are, not retried on every change
  const keptWithEarlierEdges = useRef<Set<string>>(new Set());

  const hydrated = useSettingsStore((state) => state.hasHydrated);

  const currentProjectId = useProjectStore((state) => state.currentProjectId);
  const prevProjectIdRef = useRef(currentProjectId);
  useEffect(() => {
    if (prevProjectIdRef.current !== currentProjectId) {
      processedImageIds.current.clear();
      keptWithEarlierEdges.current.clear();
      setImageLoadingMap({});
      inFlight.current = {};
      usePictureFailures.getState().clear();
      prevProjectIdRef.current = currentProjectId;
    }
  }, [currentProjectId]);

  async function getOriginalSrcForCard(
    card: CardOption
  ): Promise<string | undefined> {
    if (!card.imageId) return undefined;

    const imageRecord = await getImageOrCardback(card.imageId, card.source);
    if (imageRecord?.originalBlob) {
      return URL.createObjectURL(imageRecord.originalBlob);
    }
    if (imageRecord?.sourceUrl) {
      // Repairs records whose sourceUrl holds the image hash instead of an address
      if (/^[a-f0-9]{64}(-[a-z]+)?$/i.test(imageRecord.sourceUrl)) {
        console.warn(`[useImageProcessing] Found corrupted image record for ${card.imageId} with a hash as sourceUrl. Attempting to repair from user_images.`);
        const userImage = await db.user_images.get(imageRecord.sourceUrl);
        if (userImage?.data) {
          await db.images.update(card.imageId, {
            originalBlob: userImage.data,
            sourceUrl: undefined,
            source: 'upload-library'
          });
          return URL.createObjectURL(userImage.data);
        }
      }
      return pictureForWorker(imageRecord.sourceUrl);
    }

    // No record, e.g. after a project switch cleared the cache: rebuild it from imageId and source
    const imageId = card.imageId;

    if (card.source === ImageSource.Cardback || card.imageId?.startsWith('cardback_')) return undefined;

    // The picture's real source, since older cards may name the wrong catalogue
    const source = sourceOfCard(card);
    if (pictureGroupOf(source) === "catalogue") {
      // Catalogue pictures use their address as imageId
      await db.images.put({
        id: imageId,
        sourceUrl: imageId,
        refCount: 1,
        source,
      });
      return pictureForWorker(imageId);
    }

    if (source === ImageSource.MPC) {
      const { extractMpcIdentifierFromImageId, getMpcAutofillImageUrl } = await import('../helpers/mpcAutofillApi');
      const mpcIdentifier = extractMpcIdentifierFromImageId(imageId);
      if (mpcIdentifier) {
        const mpcUrl = getMpcAutofillImageUrl(mpcIdentifier);
        await db.images.put({
          id: imageId,
          sourceUrl: mpcUrl,
          refCount: 1,
          source: ImageSource.MPC,
        });
        return pictureForWorker(mpcUrl);
      }
    }

    if (source === ImageSource.UploadLibrary || !source) {
      const userImage = await db.user_images.get(imageId);
      if (userImage?.data) {
        await db.images.put({
          id: imageId,
          originalBlob: userImage.data,
          refCount: 1,
          source: ImageSource.UploadLibrary,
        });
        return URL.createObjectURL(userImage.data);
      }
    }

    if (imageId.startsWith('http://') || imageId.startsWith('https://')) {
      await db.images.put({
        id: imageId,
        sourceUrl: imageId,
        refCount: 1,
        source: ownerOfPicture(imageId)?.source ?? ImageSource.Scryfall,
      });
      return pictureForWorker(imageId);
    }

    return undefined;
  }

  /** Prepares, processes and saves one picture, deduplicated by imageId. */
  const processCardInternal = useCallback(async (
    card: CardOption,
    options: {
      priority?: Priority;
      settingsOverride?: GlobalSettings;
      bypassSessionCache?: boolean;
      askAgain?: boolean;
    } = {}
  ): Promise<boolean> => {
    const { priority = Priority.LOW, settingsOverride, bypassSessionCache = false, askAgain } = options;
    const { imageId } = card;

    if (!imageId) {
      markCardProcessed(card.uuid, false);
      return false;
    }

    if (imageId === 'cardback_builtin_blank') {
      markCardProcessed(card.uuid, false, imageId);
      processedImageIds.current.add(imageId);
      const existing = await db.cardbacks.get(imageId);
      if (!existing) {
        await db.cardbacks.put({
          id: imageId,
          sourceUrl: '',
          hasBuiltInBleed: true,
          source: ImageSource.Cardback,
        });
      }
      return true;
    }

    if (!hydrated) {
      return false;
    }

    // The render key does not include the version of the edge rules
    const hasEdgesOfNow = async (image: Image | Cardback) => keptWithEarlierEdges.current.has(imageId) || !(await hasEarlierEdges(image));

    if (!bypassSessionCache && processedImageIds.current.has(imageId)) {
      const cachedImage = await getImageOrCardback(imageId, card.source);
      // The key does not cover an automatic card's bleed reading, nor pictures prepared before card sizes were recorded
      const settingsInvalidated = cachedImage?.generatedHasBuiltInBleed === undefined ||
        preparedRenderKey(cachedImage) !== expectedRenderKey(card, useSettingsStore.getState(), cachedImage) ||
        !preparedReadingIsCurrent(card, useSettingsStore.getState(), cachedImage) ||
        !earlierPreparationStands(card, useSettingsStore.getState(), cachedImage) ||
        !(await hasEdgesOfNow(cachedImage));
      if (!settingsInvalidated) {
        markCardProcessed(card.uuid, true, imageId);
        return true;
      }
      processedImageIds.current.delete(imageId);
    }

    const existingRequest = inFlight.current[imageId];
    if (existingRequest) {
      if (priority === Priority.HIGH) {
        imageProcessor.promoteToHighPriority(imageId);
      }
      // The outcome is counted once for all cards with this picture
      return existingRequest;
    }

    const p = (async (): Promise<boolean> => {
      try {
        const currentImage = await getImageOrCardback(imageId, card.source);

        const settings = settingsOverride || getGlobalSettings(bleedEdgeWidth);

        const effectiveBleedMode = getEffectiveBleedMode(card, settings);
        // The worker and the cache checks below must read the declared bleed the same way
        const declared = declaredPictureBleed(card, settings, currentImage);
        const effectiveExistingBleedMm = declared.existingBleedMm;
        const expectedBleedWidth = getExpectedBleedWidth(card, settings.bleedEdgeWidth, settings);
        const effectiveBleedWidth = expectedBleedWidth;
        const fill = currentFill(card);
        // Read once, so the check, the worker and the record use the same settings
        const project = useSettingsStore.getState();
        const resample = project.resampleFilter;

        const hasBuiltInBleed = getHasBuiltInBleed(card);
        if (card.source === ImageSource.Cardback) {
          console.log(`[useImageProcessing] Cardback Check: id=${imageId}, expectedBleed=${expectedBleedWidth}, effectiveMode=${effectiveBleedMode}, hasBuiltIn=${hasBuiltInBleed}`);
        }

        if (
          currentImage?.displayBlob &&
          currentImage?.displayBlobDarkened &&
          currentImage.exportBleedWidth === expectedBleedWidth &&
          currentImage.exportDpi === dpi &&
          // Automatic card: the current reading must match. Declared card: its flag. Not read yet: any reading.
          (declared.automatic
            ? currentImage.generatedHasBuiltInBleed !== undefined && preparedReadingIsCurrent(card, project, currentImage)
            : card.hasBuiltInBleed === undefined
              ? currentImage.generatedHasBuiltInBleed !== undefined
              : currentImage.generatedHasBuiltInBleed === card.hasBuiltInBleed) &&
          currentImage.generatedBleedMode === effectiveBleedMode &&
          preparedRenderKey(currentImage) === expectedRenderKey(card, project, currentImage) &&
          // Prepared before card sizes were recorded: valid only if the placement is unchanged
          earlierPreparationStands(card, project, currentImage) &&
          await hasEdgesOfNow(currentImage)
        ) {
          if (card.source === ImageSource.Cardback) console.log(`[useImageProcessing] Cardback CACHE HIT: Skipping. exportBleedWidth=${currentImage.exportBleedWidth}, generatedHasBuiltIn=${currentImage.generatedHasBuiltInBleed}, generatedBleedMode=${currentImage.generatedBleedMode}`);
          debugLog('[DEBUG processCardInternal] DB CACHE HIT - skipping processing');
          processedImageIds.current.add(imageId);
          markCardProcessed(card.uuid, true, imageId);
          return true;
        } else if (card.source === ImageSource.Cardback) {
          console.log(`[useImageProcessing] Cardback CACHE MISS: currentImage exists? ${!!currentImage}, hasDisplayBlob? ${!!currentImage?.displayBlob}, exportBleed=${currentImage?.exportBleedWidth} vs expected=${expectedBleedWidth}, dpi=${currentImage?.exportDpi} vs ${dpi}, genBuiltInBleed=${currentImage?.generatedHasBuiltInBleed} vs ${card.hasBuiltInBleed}, genBleedMode=${currentImage?.generatedBleedMode} vs ${effectiveBleedMode}`);
        }

        // Reported as missing only when the card has no earlier picture to show
        const noteFailed = () => {
          keptWithEarlierEdges.current.add(imageId);
          if (!currentImage?.displayBlob) usePictureFailures.getState().noteFailed(imageId);
        };

        const src = await getOriginalSrcForCard(card);
        if (!src) {
          noteFailed();
          setImageLoadingMap((m) => ({ ...m, [imageId]: "error" }));
          markCardFailed(card.uuid, imageId);
          return false;
        }
        setImageLoadingMap((m) => ({ ...m, [imageId]: "loading" }));

        // Kept so a failed save can be retried with the same data
        let saveResult: (() => Promise<boolean>) | undefined;
        try {
          const result = await imageProcessor.process({
            uuid: card.uuid,
            url: src,
            bleedEdgeWidth: effectiveBleedWidth,
            unit,
            apiBase: API_BASE,
            serverAvailable: isServerAvailable(),
            relayUrl: relayUrlNow(),
            askAgain,
            hasBuiltInBleed: declared.declared,
            bleedMode: effectiveBleedMode,
            existingBleedMm: effectiveExistingBleedMm,
            dpi,
            darkenMode: darkenModeToInt(darkenMode),
            fill: { type: fill.type, color: fill.color },
            resample,
            cardWidthMm: project.cardWidthMm,
            cardHeightMm: project.cardHeightMm,
            cardCornerRadiusMm: project.cardCornerRadiusMm,
            // Built-in backs always fill the card
            pictureFit: isBuiltInBackId(imageId) ? "fill" : project.pictureFit,
            isPersons: keepsClearAreas(card, project),
          }, priority);

          if ("displayBlob" in result) {
            const {
              displayBlob, displayDpi, displayBleedWidth, exportBlob, exportDpi, exportBleedWidth,
              displayBlobDarkenAll, exportBlobDarkenAll, displayBlobContrastEdges, exportBlobContrastEdges,
              displayBlobContrastFull, exportBlobContrastFull, displayBlobDarkened, exportBlobDarkened,
              baseDisplayBlob, baseExportBlob, imageCacheHit, darknessFactor,
            } = result;

            // A cardback's exportDpi is the DPI from its original metadata
            const isCardback = card.source === ImageSource.Cardback;

            const updates: Partial<Image> = {
              displayBlob, displayDpi, displayBleedWidth, exportBlob,
              ...(isCardback ? {} : { exportDpi }),
              exportBleedWidth,
              displayBlobDarkenAll, exportBlobDarkenAll, displayBlobContrastEdges, exportBlobContrastEdges,
              displayBlobContrastFull, exportBlobContrastFull, displayBlobDarkened, exportBlobDarkened,
              baseDisplayBlob, baseExportBlob, darknessFactor,
              generatedHasBuiltInBleed: result.detectedHasBuiltInBleed ?? card.hasBuiltInBleed ?? false,
              generatedBleedMode: effectiveBleedMode,
              generatedBleedFill: fill.key,
              generatedResample: resample,
              generatedEdges: EDGE_RULES,
              sourceWidth: result.sourceWidth,
              sourceHeight: result.sourceHeight,
            };
            // Computed from `updates`, which holds the values the next check will read
            updates.generatedCardKey = preparedGeometryKey(card, project, updates);

            saveResult = async () => {
              await updateImageOrCardback(card, imageId, updates);
              // Effects pre-rendered from an outdated picture share the cache key, so they are dropped and rendered again on demand
              if (preparedBeforeCardKey(currentImage) || (currentImage?.displayBlob && currentImage.generatedEdges !== EDGE_RULES)) await dropPreRenderedEffects(imageId);
              await keepAutomaticReading(card, result.detectedHasBuiltInBleed);

              processedImageIds.current.add(imageId);
              usePictureFailures.getState().noteLoaded(imageId);
              useLoadingStore.getState().incrementImageVersionDebounced();
              markCardProcessed(card.uuid, !!imageCacheHit, imageId);
              setImageLoadingMap((m) => ({ ...m, [imageId]: "idle" }));
              return !!imageCacheHit;
            };
            return await saveResult();
          } else {
            throw new Error(result.error);
          }
        } catch (e: unknown) {
          if (e instanceof Error && (e.name === "QuotaExceededError" || e.message.includes("QuotaExceededError"))) {
            console.warn("[processCardInternal] QuotaExceededError - triggering emergency cleanup");
            const cleaned = await emergencyCleanup();
            if (cleaned && saveResult) {
              debugLog("[processCardInternal] Cleanup successful, retrying save...");
              try {
                return await saveResult();
              } catch (retryError) {
                console.error("[processCardInternal] Retry failed after cleanup", retryError);
              }
            }
          }

          if (e instanceof Error && e.message === QUEUE_FULL) {
            // Not a failure: retry later if the same project is still open
            setTimeout(() => {
              if (!card.projectId || useProjectStore.getState().currentProjectId === card.projectId) void processLatest.current(card, { priority, askAgain });
            }, FULL_QUEUE_PAUSE_MS);
            return false;
          }
          const isExpectedError = e instanceof Error && (e.message === "Cancelled" || e.message === "Promoted to high priority");
          if (!isExpectedError) {
            console.error("processCardInternal error for", card.name, e);
            noteFailed();
          }
          setImageLoadingMap((m) => ({ ...m, [imageId]: isExpectedError ? "idle" : "error" }));
          markCardFailed(card.uuid, imageId);
          return false;
        } finally {
          if (src.startsWith("blob:")) URL.revokeObjectURL(src);
        }
      } catch (e) {
        console.error("Unexpected error in processCardInternal wrapper", e);
        return false;
      }
    })();

    inFlight.current[imageId] = p;
    p.finally(() => { delete inFlight.current[imageId]; });
    return p.then(() => true);
  }, [bleedEdgeWidth, unit, dpi, imageProcessor, hydrated, darkenMode]);
  // For callbacks that run after the settings have changed
  const processLatest = useRef(processCardInternal);
  useEffect(() => { processLatest.current = processCardInternal; }, [processCardInternal]);

  // Failed pictures are retried on request, and when the connection or the server comes back
  useEffect(() => {
    const askFor = async (imageIds: readonly string[], askAgain: boolean) => {
      if (imageIds.length === 0) return;
      // Some pictures need the server, which may have come up since startup
      await recheckServer();
      const cards = currentProjectId ? await db.cards.where('projectId').equals(currentProjectId).toArray() : [];
      for (const imageId of imageIds) {
        const card = cards.find((one) => one.imageId === imageId);
        if (card) void processLatest.current(card, { priority: Priority.HIGH, askAgain });
      }
    };
    const whenOnline = () => { void askFor([...usePictureFailures.getState().failed], false); };
    window.addEventListener('online', whenOnline);
    const stop = usePictureFailures.subscribe((state, before) => {
      if (state.askedAgain && state.askedAgain !== before.askedAgain) void askFor(state.askedAgain.imageIds, true);
    });
    const stopServer = useServerStatusStore.subscribe((state, before) => {
      if (state.status === "available" && before.status === "unavailable") whenOnline();
    });
    return () => {
      window.removeEventListener('online', whenOnline);
      stop();
      stopServer();
    };
  }, [currentProjectId]);

  const ensureProcessed = useCallback(async (card: CardOption, priority: Priority = Priority.LOW): Promise<void> => {
    await processCardInternal(card, { priority, bypassSessionCache: false });
  }, [processCardInternal]);

  const reprocessSelectedImages = useCallback(async (cards: CardOption[], newBleedWidth: number) => {
    const settingsOverride = getGlobalSettings(newBleedWidth);

    const promises = cards.map(card =>
      processCardInternal(card, {
        priority: Priority.HIGH,
        settingsOverride,
        bypassSessionCache: true
      })
    );

    await Promise.allSettled(promises);
  }, [processCardInternal]);

  const cancelProcessing = useCallback(() => {
    imageProcessor.cancelAll();
    inFlight.current = {};
    setImageLoadingMap({});
  }, [imageProcessor]);

  const getLoadingState = useCallback((imageId: string | undefined): "idle" | "loading" | "error" => {
    return imageId ? imageLoadingMap[imageId] ?? "idle" : "idle";
  }, [imageLoadingMap]);

  return { getLoadingState, ensureProcessed, reprocessSelectedImages, cancelProcessing };
}
