import { useEffect, useMemo, useCallback, useRef, useState } from "react";
import { FileUp, Eye, Settings } from "lucide-react";

import { useLiveQuery } from "dexie-react-hooks";
import type { CardOption } from "../../../shared/types";

import { ResizeHandle } from "../components/CardEditorModal/ResizeHandle";
import { ToastContainer } from "../components/common";
import { PageView, PageSettingsControls } from "../components/PageView";
import { UploadSection } from "../components/UploadSection";
import { ImageDropAndPaste } from "../components/Upload/ImageDropAndPaste";
import { TwoSidedWizardMount } from "../components/TwoSided/wizard/TwoSidedWizardMount";
import { SHOW_SETTINGS_EVENT } from "../components/TwoSided/panel/reveal";

import { useImageProcessing } from "../hooks/useImageProcessing";
import { useProcessingMonitor } from "../hooks/useProcessingMonitor";
import { useCardEnrichment } from "../hooks/useCardEnrichment";
import { useSettingsStore, useProjectStore, useUserPreferencesStore } from "../store";
import { useLoadingStore } from "../store/loading";
import { db, type Image } from "../db";
import { ImageProcessor, Priority } from "../helpers/imageProcessor";
import { rebalanceCardOrders } from "@/helpers/dbUtils";
import { enforceImageCacheLimits, enforceMetadataCacheLimits } from "../helpers/cacheUtils";
import { queueBulkPreRender } from "../helpers/effectCache";
import { hasActiveAdjustments } from "../helpers/adjustmentUtils";
import { ensureBuiltinCardbacksInDb } from "../helpers/cardbackLibrary";
import { initializeFlipState, useSelectionStore } from "../store/selection";
import { useFilteredAndSortedCards } from "../hooks/useFilteredAndSortedCards";

import { getExpectedBleedWidth, getHasBuiltInBleed, getEffectiveBleedMode, isAutomaticBleed, preparedReadingIsCurrent, type GlobalSettings } from "../helpers/imageSpecs";
import { CONSTANTS } from "@/constants/commonConstants";
import { projectPreparedDpi } from "@/helpers/pdf/resolution";
import { expectedRenderKey, preparedRenderKey } from "@/helpers/bleedFill";
import { cardGeometryKey } from "@/helpers/cardSize";
import { cardSizeOf } from "@/store/settings";
import { backfillSourceSize, sizeNotLookedFor } from "@/helpers/pictureSize";
import { projectCardsWithPictures, rereadAutomaticBleed } from "@/helpers/automaticBleed";
import { earlierPreparationStands } from "@/helpers/earlierPreparation";
import { hasEarlierEdges } from "@/helpers/pictureEdges";

// Stable references, so effects do not re-run while the queries load
const EMPTY_CARDS: CardOption[] = [];
const EMPTY_IMAGES: Image[] = [];
/** px. Below this width even a window with a mouse shows one view at a time: two 320 px side panels leave under 260 px for the sheet */
const NARROW_WINDOW = 900;

export default function ProxyBuilderPage() {
  const bleedEdge = useSettingsStore((state) => state.bleedEdge);
  const bleedEdgeWidth = useSettingsStore((state) => state.bleedEdgeWidth);
  const bleedEdgeUnit = useSettingsStore((state) => state.bleedEdgeUnit);
  const withBleedSourceAmount = useSettingsStore((state) => state.withBleedSourceAmount);
  const withBleedTargetMode = useSettingsStore((state) => state.withBleedTargetMode);
  const withBleedTargetAmount = useSettingsStore((state) => state.withBleedTargetAmount);
  const noBleedTargetMode = useSettingsStore((state) => state.noBleedTargetMode);
  const noBleedTargetAmount = useSettingsStore((state) => state.noBleedTargetAmount);
  const bleedFill = useSettingsStore((state) => state.bleedFill);
  const bleedSolidMode = useSettingsStore((state) => state.bleedSolidMode);
  const bleedSolidColor = useSettingsStore((state) => state.bleedSolidColor);
  const keepTransparency = useSettingsStore((state) => state.keepTransparency);
  const resampleFilter = useSettingsStore((state) => state.resampleFilter);
  const cardGeometry = useSettingsStore((state) => cardGeometryKey(cardSizeOf(state), state.pictureFit));

  const filterManaCost = useSettingsStore((state) => state.filterManaCost);
  const filterColors = useSettingsStore((state) => state.filterColors);
  const filterTypes = useSettingsStore((state) => state.filterTypes);
  const filterCategories = useSettingsStore((state) => state.filterCategories);
  const filterMatchType = useSettingsStore((state) => state.filterMatchType);

  const bleedEdgeWidthMm = bleedEdgeUnit === 'in' ? bleedEdgeWidth * CONSTANTS.MM_PER_IN : bleedEdgeWidth;

  const settingsPanelWidth = useUserPreferencesStore((state) => state.preferences?.settingsPanelWidth ?? 320);
  const setSettingsPanelWidth = useUserPreferencesStore((state) => state.setSettingsPanelWidth);
  const isSettingsPanelCollapsed = useUserPreferencesStore((state) => state.preferences?.isSettingsPanelCollapsed ?? false);
  const setIsSettingsPanelCollapsed = useUserPreferencesStore((state) => state.setIsSettingsPanelCollapsed);
  const toggleSettingsPanel = useCallback(() => setIsSettingsPanelCollapsed(!isSettingsPanelCollapsed), [isSettingsPanelCollapsed, setIsSettingsPanelCollapsed]);

  const imageProcessor = useMemo(() => ImageProcessor.getInstance(), []);

  useProcessingMonitor(imageProcessor);

  const isUploadPanelCollapsed = useUserPreferencesStore((state) => state.preferences?.isUploadPanelCollapsed ?? false);
  const setIsUploadPanelCollapsed = useUserPreferencesStore((state) => state.setIsUploadPanelCollapsed);
  const toggleUploadPanel = useCallback(() => setIsUploadPanelCollapsed(!isUploadPanelCollapsed), [isUploadPanelCollapsed, setIsUploadPanelCollapsed]);
  const uploadPanelWidth = useUserPreferencesStore((state) => state.preferences?.uploadPanelWidth ?? 320);
  const setUploadPanelWidth = useUserPreferencesStore((state) => state.setUploadPanelWidth);

  const [isMobile, setIsMobile] = useState(false);
  const [isLandscape, setIsLandscape] = useState(() => {
    if (typeof window !== 'undefined') {
      return window.matchMedia("(orientation: landscape)").matches;
    }
    return false;
  });
  const [activeMobileView, setActiveMobileView] = useState<"upload" | "preview" | "settings">(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem("activeMobileView");
      if (saved === "upload" || saved === "preview" || saved === "settings") {
        return saved;
      }
    }
    return "preview";
  });

  const lastWidth = useRef(typeof window !== 'undefined' ? window.innerWidth : 0);

  useEffect(() => {
    localStorage.setItem("activeMobileView", activeMobileView);
  }, [activeMobileView]);

  // A link to a settings section, followed from another view, brings Settings forward
  useEffect(() => {
    if (!isMobile) return;
    const showSettings = () => setActiveMobileView("settings");
    window.addEventListener(SHOW_SETTINGS_EVENT, showSettings);
    return () => window.removeEventListener(SHOW_SETTINGS_EVENT, showSettings);
  }, [isMobile]);

  useEffect(() => {
    const checkLayout = () => {
      const width = window.innerWidth;

      const isTouch = window.matchMedia("(pointer: coarse)").matches;
      const hasHover = window.matchMedia("(hover: hover)").matches;

      // One view at a time on phones, tablets held upright, and windows too narrow for three columns
      const isMobileDevice = hasHover ? width < NARROW_WINDOW : (width < 768 || (isTouch && width < 1024));

      setIsMobile(isMobileDevice);

      const isLandscapeQuery = window.matchMedia("(orientation: landscape)").matches;
      setIsLandscape(isLandscapeQuery);

      lastWidth.current = width;
    };

    checkLayout();
    window.addEventListener("resize", checkLayout);
    return () => window.removeEventListener("resize", checkLayout);
  }, []);

  const createResizeHandler = useCallback((
    getWidth: () => number,
    setWidth: (w: number) => void,
    isCollapsed: boolean,
    toggle: () => void,
    invertDelta: boolean = false
  ) => (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = getWidth();
    let hasExpanded = !isCollapsed;

    const handleMouseMove = (e: MouseEvent) => {
      const delta = invertDelta ? (startX - e.clientX) : (e.clientX - startX);

      if (!hasExpanded && Math.abs(delta) > 3) {
        toggle();
        hasExpanded = true;
      }

      setWidth(Math.max(320, Math.min(600, startWidth + delta)));
    };

    const handleMouseUp = () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };

    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
  }, []);

  const handleMouseDown = useMemo(
    () => createResizeHandler(() => settingsPanelWidth, setSettingsPanelWidth, isSettingsPanelCollapsed, toggleSettingsPanel, true),
    [createResizeHandler, settingsPanelWidth, setSettingsPanelWidth, isSettingsPanelCollapsed, toggleSettingsPanel]
  );

  const handleUploadPanelMouseDown = useMemo(
    () => createResizeHandler(() => uploadPanelWidth, setUploadPanelWidth, isUploadPanelCollapsed, toggleUploadPanel, false),
    [createResizeHandler, uploadPanelWidth, setUploadPanelWidth, isUploadPanelCollapsed, toggleUploadPanel]
  );

  // Must run before card processing, which could otherwise use stale cached cardbacks
  useEffect(() => {
    void ensureBuiltinCardbacksInDb();
  }, []);

  useEffect(() => {
    void initializeFlipState();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      enforceImageCacheLimits();
      enforceMetadataCacheLimits();
    }, 500);
    return () => clearTimeout(timer);
  }, []);

  // Capped resolution of background-prepared images (see preparedExportDpi)
  const dpi = useSettingsStore((state) => projectPreparedDpi(state));

  // Works around useLiveQuery not always re-rendering when displayBlob changes on an existing record
  const imageVersion = useLoadingStore((state) => state.imageVersion);

  const currentProjectId = useProjectStore((state) => state.currentProjectId);
  const activeProjectIdRef = useRef(currentProjectId);
  useEffect(() => { activeProjectIdRef.current = currentProjectId; }, [currentProjectId]);

  const allCardsQuery = useLiveQuery(async () => {
    if (!currentProjectId) return [];
    return db.cards
      .where('projectId').equals(currentProjectId)
      .sortBy('order');
  }, [currentProjectId]);

  // Orders are fractional; rebalancing on project switch keeps them within floating-point precision
  useEffect(() => {
    if (currentProjectId) {
      const timer = setTimeout(() => {
        void rebalanceCardOrders(currentProjectId);
      }, 200);
      return () => clearTimeout(timer);
    }
  }, [currentProjectId]);

  const allImagesQuery = useLiveQuery(async () => {
    const images: Image[] = [];
    await db.images.each((img) => {
      // originalBlob is left out of the UI state to prevent running out of memory
      const { originalBlob: _, ...rest } = img;
      images.push(rest as Image);
    });
    return images;
  }, [imageVersion, currentProjectId]);

  const allCards = allCardsQuery ?? EMPTY_CARDS;
  const { filteredAndSortedCards, idsToFlip } = useFilteredAndSortedCards(allCards);

  const setFlipped = useSelectionStore((state) => state.setFlipped);

  const filtersHash = useMemo(() => {
    return [
      filterManaCost.join(','),
      [...filterColors].sort().join(','),
      [...filterTypes].sort().join(','),
      [...filterCategories].sort().join(','),
      filterMatchType
    ].join('|');
  }, [filterManaCost, filterColors, filterTypes, filterCategories, filterMatchType]);

  const prevFiltersHash = useRef<string | null>(null);

  useEffect(() => {
    // Flip only when the filters change, so the user's own flips are kept
    const filtersChanged = prevFiltersHash.current !== filtersHash;

    if (filtersChanged) {
      prevFiltersHash.current = filtersHash;

      if (idsToFlip && idsToFlip.length > 0) {
        const toTrue = idsToFlip.filter(x => x.targetState).map(x => x.uuid);
        const toFalse = idsToFlip.filter(x => !x.targetState).map(x => x.uuid);

        if (toTrue.length > 0) setFlipped(toTrue, true);
        if (toFalse.length > 0) setFlipped(toFalse, false);
      }
    }
  }, [idsToFlip, setFlipped, filtersHash]);
  const allImages = allImagesQuery ?? EMPTY_IMAGES;

  const cardCount = allCards.length;

  const { getLoadingState, ensureProcessed, reprocessSelectedImages, cancelProcessing } =
    useImageProcessing({
      unit: "mm",
      bleedEdgeWidth: (() => {
        const val = bleedEdge ? bleedEdgeWidthMm : 0;
        return val;
      })(),
      imageProcessor,
    });

  useCardEnrichment();

  useEffect(() => {
    if (!allCards) return;

    const processUnprocessed = async () => {
      // Automatic bleed must be read for this card size first; if a card changes, the query re-runs this effect
      if ((await rereadAutomaticBleed(allCards)) > 0) return;

      // Cursor iteration without originalBlob, to avoid loading every large blob at once
      const imagesById = new Map<string, Image>();
      await db.images.each((img) => {
        const { originalBlob: _, ...rest } = img;
        imagesById.set(img.id, rest as Image);
      });

      const imageIdToRepresentativeCard = new Map<string, CardOption>();

      const state = useSettingsStore.getState();
      const settings: GlobalSettings = {
        bleedEdgeWidth: bleedEdge ? bleedEdgeWidthMm : 0,
        bleedEdgeUnit,
        withBleedSourceAmount: state.withBleedSourceAmount,
        withBleedTargetMode: state.withBleedTargetMode,
        withBleedTargetAmount: state.withBleedTargetAmount,
        noBleedTargetMode: state.noBleedTargetMode,
        noBleedTargetAmount: state.noBleedTargetAmount,
      };

      const allCardsAndBacks: CardOption[] = [];
      const backCards = await db.cards.where('linkedFrontId').notEqual('').toArray();
      const backCardMap = new Map(backCards.map(bc => [bc.linkedFrontId, bc]));

      for (const card of allCards) {
        allCardsAndBacks.push(card);
        const back = backCardMap.get(card.uuid);
        if (back) {
          allCardsAndBacks.push(back);
        }
      }

      for (const card of allCardsAndBacks) {
        if (!card.imageId) continue;

        if (imageIdToRepresentativeCard.has(card.imageId)) continue;

        let img = imagesById.get(card.imageId);

        if (!img?.displayBlob || !img?.displayBlobDarkened || !img?.exportBlob) {
          imageIdToRepresentativeCard.set(card.imageId, card);
          continue;
        }

        // Older records lack the picture's size: read it once from the file header
        if (sizeNotLookedFor(img)) {
          const size = await backfillSourceSize(card.imageId);
          if (size) {
            img = { ...img, ...size };
            imagesById.set(card.imageId, img);
          }
        }

        const expectedBleedWidth = getExpectedBleedWidth(card, settings.bleedEdgeWidth, settings);
        const hasBuiltInBleed = getHasBuiltInBleed(card);
        const effectiveBleedMode = getEffectiveBleedMode(card, settings);

        const isDpiMatch = img.exportDpi === dpi;
        const isBleedMatch = img.exportBleedWidth !== undefined && Math.abs(img.exportBleedWidth - expectedBleedWidth) < 0.001;
        // Automatic card: compare the reading for this card size, not the stored flag
        const isBuiltInBleedMatch = isAutomaticBleed(card) ? preparedReadingIsCurrent(card, state, img) : img.generatedHasBuiltInBleed === hasBuiltInBleed;
        const isBleedModeMatch = img.generatedBleedMode === effectiveBleedMode;
        const isFillMatch = preparedRenderKey(img) === expectedRenderKey(card, state, img);
        // Prepared before card sizes were recorded: valid only if the placement is unchanged
        const isPlacedAsNow = earlierPreparationStands(card, state, img);

        const isProcessed = isDpiMatch && isBleedMatch && isBuiltInBleedMatch && isBleedModeMatch && isFillMatch && isPlacedAsNow &&
          !(await hasEarlierEdges(img));

        if (!isProcessed) {
          imageIdToRepresentativeCard.set(card.imageId, card);
        }
      }

      const uniqueUnprocessedCount = imageIdToRepresentativeCard.size;
      if (uniqueUnprocessedCount > 0) {
        for (const card of imageIdToRepresentativeCard.values()) {
          void ensureProcessed(card, Priority.LOW);
        }
      }
    };

    const timer = setTimeout(() => processUnprocessed(), 200);
    return () => clearTimeout(timer);
  }, [allCards, ensureProcessed, dpi, bleedEdge, bleedEdgeWidthMm, bleedEdgeUnit, cardGeometry]);

  const prevDpi = useRef(dpi);
  const prevBleedEdge = useRef(bleedEdge);
  const prevBleedEdgeWidth = useRef(bleedEdgeWidthMm);
  const prevWithBleedSourceAmount = useRef(withBleedSourceAmount);
  const prevWithBleedTargetMode = useRef(withBleedTargetMode);
  const prevWithBleedTargetAmount = useRef(withBleedTargetAmount);
  const prevNoBleedTargetMode = useRef(noBleedTargetMode);
  const prevNoBleedTargetAmount = useRef(noBleedTargetAmount);
  const prevBleedFill = useRef(bleedFill);
  const prevBleedSolidMode = useRef(bleedSolidMode);
  const prevBleedSolidColor = useRef(bleedSolidColor);
  const prevKeepTransparency = useRef(keepTransparency);
  const prevResampleFilter = useRef(resampleFilter);
  const prevCardGeometry = useRef(cardGeometry);

  useEffect(() => {
    const dpiChanged = prevDpi.current !== dpi;
    const bleedEdgeChanged = prevBleedEdge.current !== bleedEdge;
    const bleedWidthChanged = prevBleedEdgeWidth.current !== bleedEdgeWidthMm;

    const bleedSettingsChanged =
      prevWithBleedSourceAmount.current !== withBleedSourceAmount ||
      prevWithBleedTargetMode.current !== withBleedTargetMode ||
      prevWithBleedTargetAmount.current !== withBleedTargetAmount ||
      prevNoBleedTargetMode.current !== noBleedTargetMode ||
      prevNoBleedTargetAmount.current !== noBleedTargetAmount;
    const fillChanged =
      prevBleedFill.current !== bleedFill ||
      prevBleedSolidMode.current !== bleedSolidMode ||
      prevBleedSolidColor.current !== bleedSolidColor ||
      prevKeepTransparency.current !== keepTransparency ||
      prevResampleFilter.current !== resampleFilter ||
      prevCardGeometry.current !== cardGeometry;

    prevDpi.current = dpi;
    prevBleedEdge.current = bleedEdge;
    prevBleedEdgeWidth.current = bleedEdgeWidthMm;
    prevWithBleedSourceAmount.current = withBleedSourceAmount;
    prevWithBleedTargetMode.current = withBleedTargetMode;
    prevWithBleedTargetAmount.current = withBleedTargetAmount;
    prevNoBleedTargetMode.current = noBleedTargetMode;
    prevNoBleedTargetAmount.current = noBleedTargetAmount;
    prevBleedFill.current = bleedFill;
    prevBleedSolidMode.current = bleedSolidMode;
    prevBleedSolidColor.current = bleedSolidColor;
    prevKeepTransparency.current = keepTransparency;
    prevResampleFilter.current = resampleFilter;
    prevCardGeometry.current = cardGeometry;

    if (!dpiChanged && !bleedEdgeChanged && !bleedWidthChanged && !bleedSettingsChanged && !fillChanged) {
      return;
    }

    const timer = setTimeout(async () => {
      cancelProcessing();

      // Only the open project: others are prepared for their own settings when opened
      const cardsWithImages = await projectCardsWithPictures(activeProjectIdRef.current);
      await rereadAutomaticBleed(cardsWithImages);

      if (cardsWithImages.length === 0) return;

      const state = useSettingsStore.getState();
      const settings: GlobalSettings = {
        bleedEdgeWidth: bleedEdge ? bleedEdgeWidthMm : 0,
        bleedEdgeUnit,
        withBleedSourceAmount: state.withBleedSourceAmount,
        withBleedTargetMode: state.withBleedTargetMode,
        withBleedTargetAmount: state.withBleedTargetAmount,
        noBleedTargetMode: state.noBleedTargetMode,
        noBleedTargetAmount: state.noBleedTargetAmount,
      };

      const imageMap = new Map<string, Image>();
      await db.images.each((img) => {
        const { originalBlob: _, ...rest } = img;
        imageMap.set(img.id, rest as Image);
      });

      const withEarlierEdges = new Set<string>();
      await Promise.all([...imageMap.values()].map(async (img) => { if (await hasEarlierEdges(img)) withEarlierEdges.add(img.id); }));

      const cardsToReprocess = cardsWithImages.filter(card => {
        if (!card.imageId) return false;
        const img = imageMap.get(card.imageId);
        if (!img) return true;

        const expectedBleedWidth = getExpectedBleedWidth(card, settings.bleedEdgeWidth, settings);

        if (img.exportDpi !== dpi) return true;

        if (img.exportBleedWidth === undefined) return true;
        const diff = Math.abs(img.exportBleedWidth - expectedBleedWidth);
        if (diff > 0.001) return true;

        if (!img.displayBlob || !img.exportBlob) return true;

        if (preparedRenderKey(img) !== expectedRenderKey(card, state, img)) return true;

        // The render key does not cover an automatic card's bleed reading
        if (!preparedReadingIsCurrent(card, state, img)) return true;

        // Prepared before card sizes were recorded, and placed differently now
        if (!earlierPreparationStands(card, state, img)) return true;

        // Outdated edges: any pending job for these was cancelled above
        if (withEarlierEdges.has(card.imageId)) return true;

        return false;
      });

      if (cardsToReprocess.length > 0) {
        void reprocessSelectedImages(cardsToReprocess, bleedEdge ? bleedEdgeWidthMm : 0);

        // Effects are rendered from the reprocessed images, so give those time to finish
        if (dpiChanged || fillChanged) {
          setTimeout(async () => {
            const freshImages = await db.images.toArray();
            const freshImageMap = new Map(freshImages.map(i => [i.id, i]));

            const effectTasks = cardsToReprocess
              .filter(card => {
                const img = card.imageId ? freshImageMap.get(card.imageId) : undefined;
                return card.overrides && hasActiveAdjustments(card.overrides) && img?.exportBlob;
              })
              .map(card => ({
                card,
                exportBlob: freshImageMap.get(card.imageId!)!.exportBlob!,
                fillKey: preparedRenderKey(freshImageMap.get(card.imageId!)),
              }));

            if (effectTasks.length > 0) {
              queueBulkPreRender(effectTasks);
            }
          }, 2000);
        }
      }
    }, 500);

    return () => clearTimeout(timer);
  }, [
    allCards, ensureProcessed, dpi, bleedEdgeUnit,
    withBleedSourceAmount, withBleedTargetMode, withBleedTargetAmount,
    noBleedTargetMode, noBleedTargetAmount, bleedFill, bleedSolidMode, bleedSolidColor, keepTransparency, resampleFilter, cardGeometry,
    reprocessSelectedImages, cancelProcessing, bleedEdge, bleedEdgeWidthMm
  ]);

  // TwoSidedWizardMount is the second child of both layouts, so it stays mounted when they switch
  if (isMobile) {
    return (<>
      <div className={`flex ${isLandscape ? 'flex-row' : 'flex-col'} h-dvh overflow-hidden bg-gray-50 dark:bg-gray-900`}>
        <div className={`
          ${isLandscape
            ? 'w-20 h-full border-r flex-col pt-4 pb-4 justify-center gap-8'
            : 'h-16 w-full border-t flex-row items-center justify-around px-4 order-last'
          }
          bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 flex shrink-0 z-50
        `}>
          <button
            onClick={() => setActiveMobileView("upload")}
            className={`flex flex-col items-center gap-1 p-2 rounded-lg transition-colors ${activeMobileView === "upload"
              ? "text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/20"
              : "text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700"
              }`}
          >
            <FileUp className="size-6" />
            <span className="text-xs font-medium">Upload</span>
          </button>

          <button
            onClick={() => setActiveMobileView("preview")}
            className={`flex flex-col items-center gap-1 p-2 rounded-lg transition-colors ${activeMobileView === "preview"
              ? "text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/20"
              : "text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700"
              }`}
          >
            <Eye className="size-6" />
            <span className="text-xs font-medium">Preview</span>
          </button>

          <button
            onClick={() => setActiveMobileView("settings")}
            className={`flex flex-col items-center gap-1 p-2 rounded-lg transition-colors ${activeMobileView === "settings"
              ? "text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/20"
              : "text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700"
              }`}
          >
            <Settings className="size-6" />
            <span className="text-xs font-medium">Settings</span>
          </button>
        </div>

        <div className="flex-1 overflow-hidden relative">
          <ImageDropAndPaste />
          <div className={activeMobileView === "upload" ? "block h-full" : "hidden"}>
            <UploadSection
              isCollapsed={false}
              cardCount={cardCount}
              mobile={true}
              onUploadComplete={() => setActiveMobileView("preview")}
            />
          </div>

          {/* visibility:hidden instead of display:none, which corrupts the WebGL canvas on Android */}
          <div
            className="h-full"
            style={{
              visibility: activeMobileView === "preview" ? "visible" : "hidden",
              position: activeMobileView === "preview" ? "relative" : "absolute",
              inset: 0,
              pointerEvents: activeMobileView === "preview" ? "auto" : "none",
            }}
          >
            <PageView
              getLoadingState={getLoadingState}
              ensureProcessed={ensureProcessed}
              cards={filteredAndSortedCards}
              allCards={allCards}
              images={allImages}
              mobile={true}
              active={activeMobileView === "preview"}
            />
            <ToastContainer />
          </div>

          <div className={activeMobileView === "settings" ? "block h-full" : "hidden"}>
            <PageSettingsControls
              reprocessSelectedImages={reprocessSelectedImages}
              cancelProcessing={cancelProcessing}
              cards={allCards}
              mobile={true}
            />
          </div>
        </div>
      </div >
      <TwoSidedWizardMount />
    </>);
  }

  return (<>
    <div className="flex flex-col h-dvh overflow-hidden">
      <ImageDropAndPaste />
      <div className="flex flex-row flex-1 overflow-hidden relative">
        <div
          className="relative transition-all duration-200 ease-in-out z-30 h-full overflow-hidden border-r border-gray-300 dark:border-gray-600"
          style={{
            width: isUploadPanelCollapsed ? 60 : uploadPanelWidth,
            minWidth: isUploadPanelCollapsed ? 60 : 320,
          }}
        >
          <UploadSection
            isCollapsed={isUploadPanelCollapsed}
            onToggle={toggleUploadPanel}
            cardCount={cardCount}
          />
        </div>
        <ResizeHandle
          isCollapsed={isUploadPanelCollapsed}
          onToggle={toggleUploadPanel}
          onResizeStart={handleUploadPanelMouseDown}
          onReset={() => {
            setUploadPanelWidth(320);
            if (isUploadPanelCollapsed) toggleUploadPanel();
          }}
          className="-ml-2 -mr-2"
          side="left"
        />

        <div className="flex-1 overflow-hidden relative h-full">
          <PageView
            getLoadingState={getLoadingState}
            ensureProcessed={ensureProcessed}
            cards={filteredAndSortedCards}
            allCards={allCards}
            images={allImages}
          />

          <ToastContainer />
        </div>
        <ResizeHandle
          isCollapsed={isSettingsPanelCollapsed}
          onToggle={toggleSettingsPanel}
          onResizeStart={handleMouseDown}
          onReset={() => {
            setSettingsPanelWidth(320);
            if (isSettingsPanelCollapsed) toggleSettingsPanel();
          }}
          className="-ml-2 -mr-2"
          side="right"
        />
        <div
          className="h-full overflow-hidden border-l border-gray-300 dark:border-gray-600"
          style={{
            width: isSettingsPanelCollapsed ? 60 : settingsPanelWidth,
            minWidth: isSettingsPanelCollapsed ? 60 : 320,
          }}
        >
          <PageSettingsControls
            reprocessSelectedImages={reprocessSelectedImages}
            cancelProcessing={cancelProcessing}
            cards={allCards}
          />
        </div>
      </div>
    </div>
    <TwoSidedWizardMount />
  </>);
}

