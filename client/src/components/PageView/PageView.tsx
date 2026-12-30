import { useMemo, useState, useRef, useCallback, useEffect } from "react";
import {
  DndContext,
  DragOverlay,
  closestCenter,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragStartEvent,
  type DragEndEvent,
  type DragOverEvent,
} from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy, arrayMove } from "@dnd-kit/sortable";
import { useSelectionStore } from "@/store/selection";
import { useSettingsStore } from "@/store";
import { gameModule } from "@/games/registry";
import { projectGameOf } from "@/games/legacy";
import { emptyPreviewStrings } from "../Games/strings";
import { undoableReorderCards, undoableReorderMultipleCards } from "@/helpers/undoableActions";
import { rebalanceCardOrders } from "@/helpers/dbUtils";
import { type Image, db } from "@/db";
import { useArtworkModalStore } from "@/store/artworkModal";
import { useCardEditorModalStore } from "@/store/cardEditorModal";
import { ImageSource, type CardOption, type DarkenMode } from "@/types";
import type { useImageProcessing } from "@/hooks/useImageProcessing";
import fullLogo from "../../assets/fullLogo.png";
import {
  getCardTargetBleed,
  computeCardLayouts,
  chunkCards,
} from "@/helpers/layout";
import PixiVirtualCanvas, { type CardWithGlobalLayout, type PageLayoutInfo } from "../PixiPage/PixiVirtualCanvas";
import { hashOverrides } from "@/helpers/overridesHash";
import { PageViewFloatingControls } from "./PageComponents/PageViewFloatingControls";
import { CardControlsOverlay, type CardControlLayout } from "./PageComponents/CardControlsOverlay";
import { PageViewContextMenu } from "./PageComponents/PageViewContextMenu";
import { PageViewSelectionBar } from "./PageComponents/PageViewSelectionBar";
import { CardFindBar } from "./CardFindBar";
import { computeRevealScroll, type FindableCard } from "./cardFind";
import { useCardFindStore } from "@/store/cardFind";
import { PAGE_VIEW_ROOT_ATTR } from "@/helpers/interactionGuards";
import { CardModalsMount } from "./CardModalsMount";
import { KeyboardShortcutsModal } from "../common";
import { usePageViewHotkeys } from "@/hooks/usePageViewHotkeys";
import { usePageViewZoom } from "@/hooks/usePageViewZoom";
import { PullToRefresh } from "../PullToRefresh";
import { CONSTANTS } from "@/constants/commonConstants";
import type { PreparedPictureRecord } from "@/helpers/imageSpecs";

type PageViewProps = {
  getLoadingState: ReturnType<typeof useImageProcessing>["getLoadingState"];
  ensureProcessed: ReturnType<typeof useImageProcessing>["ensureProcessed"];
  images: Image[];
  cards: CardOption[];
  allCards: CardOption[];
  mobile?: boolean;
  active?: boolean;
};



export function PageView({ cards, allCards, images, mobile, active = true }: PageViewProps) {
  const pageSizeUnit = useSettingsStore((s) => s.pageSizeUnit);
  const pageWidth = useSettingsStore((s) => s.pageWidth);
  const pageHeight = useSettingsStore((s) => s.pageHeight);
  const columns = useSettingsStore((s) => s.columns);
  const rows = useSettingsStore((s) => s.rows);
  const cardWidthMm = useSettingsStore((s) => s.cardWidthMm);
  const cardHeightMm = useSettingsStore((s) => s.cardHeightMm);
  const cardCornerRadiusMm = useSettingsStore((s) => s.cardCornerRadiusMm);
  const zoom = useSettingsStore((s) => s.zoom);
  // A game with no card search starts from the user's own pictures
  const hasCardSearch = useSettingsStore((s) => !!gameModule(projectGameOf(s)).catalogue);
  const setZoom = useSettingsStore((s) => s.setZoom);
  const darkenMode = useSettingsStore((s) => s.darkenMode);
  const cardPositionX = useSettingsStore((s) => s.cardPositionX);
  const cardPositionY = useSettingsStore((s) => s.cardPositionY);
  const useCustomBackOffset = useSettingsStore((s) => s.useCustomBackOffset);
  const cardBackPositionX = useSettingsStore((s) => s.cardBackPositionX);
  const cardBackPositionY = useSettingsStore((s) => s.cardBackPositionY);
  const cardSpacingMm = useSettingsStore((s) => s.cardSpacingMm);
  const bleedEdge = useSettingsStore((s) => s.bleedEdge);
  const bleedEdgeWidth = useSettingsStore((s) => s.bleedEdgeWidth);
  const bleedEdgeUnit = useSettingsStore((s) => s.bleedEdgeUnit);
  const guideWidth = useSettingsStore((s) => s.guideWidth);
  const cutLineStyle = useSettingsStore((s) => s.cutLineStyle);
  const perCardGuideStyle = useSettingsStore((s) => s.perCardGuideStyle);
  const guideColor = useSettingsStore((s) => s.guideColor);
  const guidePlacement = useSettingsStore((s) => s.guidePlacement);
  const cutGuideLengthMm = useSettingsStore((s) => s.cutGuideLengthMm);
  const registrationMarks = useSettingsStore((s) => s.registrationMarks);
  const registrationMarksPortrait = useSettingsStore((s) => s.registrationMarksPortrait);

  const flippedCards = useSelectionStore((s) => s.flippedCards);

  // Front cards only: Ctrl+A must not select the backs
  const allCardUuids = useMemo(() => cards.filter(c => !c.linkedFrontId).map(c => c.uuid), [cards]);
  usePageViewHotkeys(allCardUuids);

  const [contextMenu, setContextMenu] = useState<{
    visible: boolean;
    x: number;
    y: number;
    cardUuid: string | null;
  }>({ visible: false, x: 0, y: 0, cardUuid: null });

  const sensors = useSensors(
    useSensor(MouseSensor, {
      activationConstraint: { distance: 8 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 200, tolerance: 5 },
    })
  );

  const [activeId, setActiveId] = useState<string | null>(null);

  const { scrollContainerRef: scrollRef, isPinching, updateCenterOffset } = usePageViewZoom({
    zoom,
    setZoom,
    mobile,
    active,
    pageWidth,
    pageHeight,
  });

  const [scrollTop, setScrollTop] = useState(0);
  const [containerHeight, setContainerHeight] = useState(600);
  const [containerWidth, setContainerWidth] = useState(800);
  const [renderedCardUuids, setRenderedCardUuids] = useState<Set<string>>(new Set());

  const pageCapacity = columns * rows;
  const mobileZoomFactor = mobile ? 0.4 : 1;
  const effectiveZoom = zoom * mobileZoomFactor;
  const pageWidthPx = pageWidth * (pageSizeUnit === 'in' ? CONSTANTS.SCREEN_DPI : CONSTANTS.DISPLAY_MM_TO_PX);
  const pageHeightPx = pageHeight * (pageSizeUnit === 'in' ? CONSTANTS.SCREEN_DPI : CONSTANTS.DISPLAY_MM_TO_PX);
  const effectiveBleedWidth = bleedEdge ? (bleedEdgeUnit === 'in' ? bleedEdgeWidth * CONSTANTS.MM_PER_IN : bleedEdgeWidth) : 0;
  // The space above the first page matches the gap at its sides, within limits
  const scaledPageWidth = pageWidthPx * effectiveZoom;
  const sideGap = Math.max(0, (containerWidth - scaledPageWidth) / 2);
  const topPaddingPx = mobile
    ? Math.min(sideGap, 32)
    : Math.min(Math.max(0, sideGap - CONSTANTS.PAGE_GAP_PX), 100);

  const sourceSettings = useMemo(() => ({
    withBleedSourceAmount: useSettingsStore.getState().withBleedSourceAmount,
    withBleedTargetMode: useSettingsStore.getState().withBleedTargetMode,
    withBleedTargetAmount: useSettingsStore.getState().withBleedTargetAmount,
    noBleedTargetMode: useSettingsStore.getState().noBleedTargetMode,
    noBleedTargetAmount: useSettingsStore.getState().noBleedTargetAmount,
    bleedEdgeWidth: effectiveBleedWidth,
  }), [effectiveBleedWidth]);

  // The canvas follows the same media query as the CSS dark theme
  const [isDarkMode, setIsDarkMode] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setIsDarkMode(e.matches);
    mediaQuery.addEventListener('change', handler);
    return () => mediaQuery.removeEventListener('change', handler);
  }, []);

  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    setScrollTop((e.target as HTMLDivElement).scrollTop);
    updateCenterOffset();
  }, [updateCenterOffset]);

  // Clearing the cards remounts the canvas: its WebGL context may have been lost during image processing
  const [pixiKey, setPixiKey] = useState(0);
  const prevCardsLengthRef = useRef(cards.length);
  useEffect(() => {
    if (prevCardsLengthRef.current > 0 && cards.length === 0) {
      setPixiKey(k => k + 1);
    }
    prevCardsLengthRef.current = cards.length;
  }, [cards.length]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    setContainerHeight(el.clientHeight);
    setContainerWidth(el.clientWidth);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        setContainerHeight(entry.contentRect.height);
        setContainerWidth(entry.contentRect.width);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [scrollRef]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;

    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey) {
        const isInside = container.contains(e.target as Node);
        if (isInside) {
          e.preventDefault();
          const sensitivity = 0.001;
          const delta = -e.deltaY * sensitivity;
          const currentZoom = useSettingsStore.getState().zoom;
          const newZoom = Math.min(Math.max(0.1, currentZoom + delta), 5);
          setZoom(newZoom);
        }
      }
    };

    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleWheel);
  }, [scrollRef, setZoom]);

  // Zoom shortcuts and Escape; Ctrl+A is in usePageViewHotkeys
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (useArtworkModalStore.getState().open || useCardEditorModalStore.getState().open) {
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        useSelectionStore.getState().clearSelection();
        return;
      }

      if (!e.ctrlKey && !e.metaKey) return;

      const zoomStep = 0.1;
      const currentZoom = useSettingsStore.getState().zoom;

      if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        setZoom(Math.min(5, currentZoom + zoomStep));
      }
      else if (e.key === '-') {
        e.preventDefault();
        setZoom(Math.max(0.1, currentZoom - zoomStep));
      }
      else if (e.key === '0') {
        e.preventDefault();
        setZoom(1.0);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [setZoom, cards]);

  const visibleCards = useMemo(() => {
    return cards.filter((c) => !c.linkedFrontId);
  }, [cards]);

  // The order on screen, which changes during a drag before it is saved
  const [localCards, setLocalCards] = useState<CardOption[]>([]);

  // A ref, for the async handleDragEnd
  const localCardsRef = useRef<CardOption[]>([]);
  useEffect(() => {
    localCardsRef.current = localCards;
  }, [localCards]);


  const [isOptimistic, setIsOptimistic] = useState(false);
  const [blockDbUpdates, setBlockDbUpdates] = useState(false);
  const lastOptimisticOrder = useRef<string[]>([]);
  const dragStartOrderRef = useRef<{ cardUuid: string; oldOrder: number } | null>(null);

  const multiDragState = useRef<{
    isMultiDrag: boolean;
    draggedCards: CardOption[];
    originalLocalCards: CardOption[];
    activeId: string | null;
    ghostIds: Set<string>;
  }>({
    isMultiDrag: false,
    draggedCards: [],
    originalLocalCards: [],
    activeId: null,
    ghostIds: new Set(),
  });

  useEffect(() => {
    if (blockDbUpdates) return;

    if (isOptimistic) {
      const currentOrder = visibleCards.map((c) => c.uuid);
      const expectedOrder = lastOptimisticOrder.current;

      if (JSON.stringify(currentOrder) === JSON.stringify(expectedOrder)) {
        setIsOptimistic(false);
        setLocalCards(visibleCards);
      }
    } else {
      if (!activeId) {
        setLocalCards(visibleCards);
      }
    }
  }, [visibleCards, activeId, isOptimistic, blockDbUpdates]);

  const selectRange = useSelectionStore((s) => s.selectRange);
  const lastClickedIndex = useSelectionStore((s) => s.lastClickedIndex);
  const handleRangeSelect = useCallback((targetIndex: number) => {
    if (lastClickedIndex !== null) {
      selectRange(localCards.map(c => c.uuid), targetIndex);
    }
  }, [lastClickedIndex, selectRange, localCards]);

  const handleDragStart = useCallback((event: DragStartEvent) => {
    const cardUuid = event.active.id as string;
    const card = localCards.find(c => c.uuid === cardUuid);
    const selectionStore = useSelectionStore.getState();

    const isMultiSelect = selectionStore.selectedCards.has(cardUuid) && selectionStore.selectedCards.size > 1;

    if (isMultiSelect) {
      const draggedCards = localCards.filter(c => selectionStore.selectedCards.has(c.uuid));
      multiDragState.current = {
        isMultiDrag: true,
        draggedCards,
        originalLocalCards: [...localCards],
        activeId: cardUuid,
        ghostIds: new Set(),
      };

      // While dragging, the dragged card (the leader) stands for the whole selection in the grid
      const remainingCards = localCards.filter(c => !selectionStore.selectedCards.has(c.uuid));
      const leaderOriginalIndex = localCards.findIndex(c => c.uuid === cardUuid);
      const insertIndex = Math.min(leaderOriginalIndex, remainingCards.length);

      const newLocalCards = [...remainingCards];
      if (card) {
        newLocalCards.splice(insertIndex, 0, card);
      }

      // Deferred: dnd-kit must capture the nodes first
      setTimeout(() => {
        setLocalCards(newLocalCards);
      }, 50);
    } else {
      multiDragState.current = {
        isMultiDrag: false,
        draggedCards: [],
        originalLocalCards: [],
        activeId: null,
        ghostIds: new Set(),
      };
      if (card) {
        dragStartOrderRef.current = { cardUuid, oldOrder: card.order };
      }
    }

    setActiveId(cardUuid);
    setIsOptimistic(true);
    setBlockDbUpdates(true);
  }, [localCards]);

  const dragOverTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const handleDragOver = useCallback((event: DragOverEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    if (dragOverTimeoutRef.current) {
      clearTimeout(dragOverTimeoutRef.current);
    }

    dragOverTimeoutRef.current = setTimeout(() => {
      const currentLocalCards = localCardsRef.current;
      const activeId = active.id;
      const overId = over.id;

      const oldIndex = currentLocalCards.findIndex((c) => c.uuid === activeId);
      const newIndex = currentLocalCards.findIndex((c) => c.uuid === overId);

      if (oldIndex !== -1 && newIndex !== -1 && oldIndex !== newIndex) {
        setLocalCards((items) => {
          return arrayMove(items, oldIndex, newIndex);
        });
      }
    }, 100);
  }, []);

  const handleDragEnd = useCallback(async (event: DragEndEvent) => {
    const { active, over } = event;

    setActiveId(null);
    setTimeout(() => {
      setBlockDbUpdates(false);
    }, 500);

    if (!over) {
      if (multiDragState.current.isMultiDrag) {
        setLocalCards(multiDragState.current.originalLocalCards);
      } else {
        setLocalCards(localCardsRef.current);
      }

      multiDragState.current = { isMultiDrag: false, draggedCards: [], originalLocalCards: [], activeId: null, ghostIds: new Set() };
      return;
    }

    if (multiDragState.current.isMultiDrag) {
      const { draggedCards, activeId: leaderId } = multiDragState.current;

      const leaderIndex = localCardsRef.current.findIndex(c => c.uuid === leaderId);
      if (leaderIndex === -1) {
        setLocalCards(multiDragState.current.originalLocalCards);
        return;
      }

      const cardsWithoutLeader = localCardsRef.current.filter(c => c.uuid !== leaderId);
      const newLocalCards = [
        ...cardsWithoutLeader.slice(0, leaderIndex),
        ...draggedCards,
        ...cardsWithoutLeader.slice(leaderIndex)
      ];

      setLocalCards(newLocalCards);
      lastOptimisticOrder.current = newLocalCards.map(c => c.uuid);

      const adjustments: { uuid: string; oldOrder: number; newOrder: number }[] = [];

      // Every card is recorded, so that one Undo reverts the whole rebalance
      newLocalCards.forEach((card, index) => {
        const newOrder = (index + 1) * 10;
        const original = multiDragState.current.originalLocalCards.find(c => c.uuid === card.uuid);

        if (original && original.order !== newOrder) {
          adjustments.push({ uuid: card.uuid, oldOrder: original.order, newOrder });
        }
      });

      await undoableReorderMultipleCards(adjustments);

      const projectId = newLocalCards[0]?.projectId;
      if (projectId) await rebalanceCardOrders(projectId);

      multiDragState.current = { isMultiDrag: false, draggedCards: [], originalLocalCards: [], activeId: null, ghostIds: new Set() };
      return;
    }

    // A single card: handleDragOver has already put localCardsRef in the final order
    const finalCards = localCardsRef.current;
    const finalIndex = finalCards.findIndex((c) => c.uuid === active.id);
    if (finalIndex === -1) return;

    setLocalCards(finalCards);
    lastOptimisticOrder.current = finalCards.map((c) => c.uuid);

    const prevCard = finalCards[finalIndex - 1];
    const nextCard = finalCards[finalIndex + 1];

    let newOrder: number;

    if (!prevCard) {
      newOrder = (nextCard?.order || 0) - 10;
    } else if (!nextCard) {
      newOrder = (prevCard?.order || 0) + 10;
    } else {
      newOrder = (prevCard.order + nextCard.order) / 2.0;
    }

    if (Math.abs(newOrder - (prevCard?.order || 0)) < 0.001 || Math.abs(newOrder - (nextCard?.order || 0)) < 0.001) {
      // No room left between the neighbours' order values: save the move, then rebalance the project
      const dragInfo = dragStartOrderRef.current;
      if (dragInfo && dragInfo.cardUuid === active.id) {
        await undoableReorderCards(dragInfo.cardUuid, dragInfo.oldOrder, newOrder);
      } else {
        await db.cards.update(active.id as string, { order: newOrder });
      }
      dragStartOrderRef.current = null;

      const projectId = localCardsRef.current[0]?.projectId;
      if (projectId) await rebalanceCardOrders(projectId);
      return;
    }

    const dragInfo = dragStartOrderRef.current;
    if (dragInfo && dragInfo.cardUuid === active.id) {
      await undoableReorderCards(dragInfo.cardUuid, dragInfo.oldOrder, newOrder);
    } else {
      await db.cards.update(active.id as string, { order: newOrder });
    }
    dragStartOrderRef.current = null;
  }, []);

  // From visibleCards, not localCards: the list must stay stable during a drag
  const sortableIds = useMemo(() => visibleCards.map(c => c.uuid), [visibleCards]);

  const backCardMap = useMemo(() => {
    const map = new Map<string, CardOption>();
    for (const card of allCards) {
      if (card.linkedFrontId) {
        map.set(card.linkedFrontId, card);
      }
    }
    return map;
  }, [allCards]);

  const pageUuids = useMemo(
    () => chunkCards(visibleCards, pageCapacity).map((page) => page.map((c) => c.uuid)),
    [visibleCards, pageCapacity]
  );

  const findableCards = useMemo((): FindableCard[] => visibleCards.map((card) => {
    const back = backCardMap.get(card.uuid);
    return {
      uuid: card.uuid,
      name: card.name,
      backName: back && !back.usesDefaultCardback ? back.name : undefined,
    };
  }), [visibleCards, backCardMap]);

  const imageDataById = useMemo(() => {
    const map = new Map<string, { displayBlob?: Blob; originalBlob?: Blob; baseDisplayBlob?: Blob; darknessFactor?: number; source?: ImageSource; picture: PreparedPictureRecord }>();
    for (const img of images) {
      map.set(img.id, {
        displayBlob: img.displayBlob,
        originalBlob: img.originalBlob,
        baseDisplayBlob: img.baseDisplayBlob,
        darknessFactor: img.darknessFactor,
        source: img.source,
        picture: { sourceWidth: img.sourceWidth, sourceHeight: img.sourceHeight, generatedHasBuiltInBleed: img.generatedHasBuiltInBleed },
      });
    }
    return map;
  }, [images]);

  // For the drag overlay
  const processedImageUrlsRef = useRef<Map<string, string>>(new Map());
  const processedImageUrls = useMemo(() => {
    const urls: Record<string, string> = {};
    const currentIds = new Set<string>();
    for (const [id, data] of imageDataById.entries()) {
      if (data.displayBlob) {
        currentIds.add(id);
        if (!processedImageUrlsRef.current.has(id)) {
          processedImageUrlsRef.current.set(id, URL.createObjectURL(data.displayBlob));
        }
        urls[id] = processedImageUrlsRef.current.get(id)!;
      }
    }
    for (const [id, url] of processedImageUrlsRef.current.entries()) {
      if (!currentIds.has(id)) {
        URL.revokeObjectURL(url);
        processedImageUrlsRef.current.delete(id);
      }
    }
    return urls;
  }, [imageDataById]);

  const pageCount = Math.max(1, Math.ceil(localCards.length / pageCapacity));
  const totalContentHeight = pageCount * pageHeightPx + (pageCount + 1) * CONSTANTS.PAGE_GAP_PX + topPaddingPx;

  const pixiPages = useMemo((): PageLayoutInfo[] => {
    return Array.from({ length: pageCount }, (_, i) => ({
      pageIndex: i,
      pageWidthPx: pageWidthPx,
      pageHeightPx: pageHeightPx,
      pageYOffset: topPaddingPx + CONSTANTS.PAGE_GAP_PX + i * (pageHeightPx + CONSTANTS.PAGE_GAP_PX),
    }));
  }, [pageCount, pageWidthPx, pageHeightPx, topPaddingPx]);

  // Grid cells have one size, whatever each card's bleed, so that the layout does not shift when cards are added
  const fixedCardWidthMm = cardWidthMm + effectiveBleedWidth * 2;
  const fixedCardHeightMm = cardHeightMm + effectiveBleedWidth * 2;

  // Dependency keys that detect changes inside the overrides
  const frontCardOverridesKey = localCards.map(c => `${c.overrides?.brightness}:${c.overrides?.contrast}:${c.overrides?.saturation}:${c.overrides?.holoEffect}:${c.overrides?.holoAnimation}`).join(',');
  const backCardOverridesKey = Array.from(backCardMap.values()).map(bc => `${bc.overrides?.brightness}:${bc.overrides?.contrast}:${bc.overrides?.saturation}:${bc.overrides?.holoEffect}:${bc.overrides?.holoAnimation}`).join(',');

  const globalPixiCards = useMemo((): CardWithGlobalLayout[] => {
    const pageWidthMm = pageWidth * (pageSizeUnit === 'in' ? CONSTANTS.MM_PER_IN : 1);
    const pageHeightMm = pageHeight * (pageSizeUnit === 'in' ? CONSTANTS.MM_PER_IN : 1);

    const gridWidthMm = columns * fixedCardWidthMm + (columns - 1) * cardSpacingMm;
    const gridHeightMm = rows * fixedCardHeightMm + (rows - 1) * cardSpacingMm;

    const result: CardWithGlobalLayout[] = [];
    const pages = chunkCards(localCards, pageCapacity);

    pages.forEach((page, pageIndex) => {
      // The back offset applies to a page only when all its cards are flipped
      const isPageFullyFlipped = page.length > 0 && page.every(c => flippedCards.has(c.uuid));
      const useBackOffsets = useCustomBackOffset && isPageFullyFlipped;

      const effectiveCardPositionX = useBackOffsets ? cardBackPositionX : cardPositionX;
      const effectiveCardPositionY = useBackOffsets ? cardBackPositionY : cardPositionY;

      const gridStartXMm = (pageWidthMm - gridWidthMm) / 2 + effectiveCardPositionX;
      const gridStartYMm = (pageHeightMm - gridHeightMm) / 2 + effectiveCardPositionY;

      const layouts = computeCardLayouts(page, sourceSettings, effectiveBleedWidth, { widthMm: cardWidthMm, heightMm: cardHeightMm });

      page.forEach((card, index) => {
        const layout = layouts[index];
        const col = index % columns;
        const row = Math.floor(index / columns);

        // Centred in its grid cell
        const cellXMm = gridStartXMm + col * (fixedCardWidthMm + cardSpacingMm);
        const cellYMm = gridStartYMm + row * (fixedCardHeightMm + cardSpacingMm);
        const xMm = cellXMm + (fixedCardWidthMm - layout.cardWidthMm) / 2;
        const yMm = cellYMm + (fixedCardHeightMm - layout.cardHeightMm) / 2;

        const imageData = card.imageId ? imageDataById.get(card.imageId) : undefined;
        const backCard = backCardMap.get(card.uuid);
        const backImageData = backCard?.imageId ? imageDataById.get(backCard.imageId) : undefined;

        // Built-in cardbacks are drawn from their 1200 DPI original, unless a prepared version exists (a trimmed bleed, for example)
        const useHighResFront = card.imageId && card.source === ImageSource.Cardback && imageData?.originalBlob && !imageData?.baseDisplayBlob;
        const useHighResBack = backCard?.imageId && backCard.source === ImageSource.Cardback && backImageData?.originalBlob && !backImageData?.baseDisplayBlob;

        const frontBlob = imageData?.baseDisplayBlob || (useHighResFront ? imageData?.originalBlob : imageData?.displayBlob);
        const backBlob = backImageData?.baseDisplayBlob || (useHighResBack ? backImageData?.originalBlob : backImageData?.displayBlob);

        if (backCard?.source === ImageSource.Cardback) {
            console.log(`[PageView] Back card ${backCard.imageId} - baseDisplay: ${!!backImageData?.baseDisplayBlob}, display: ${!!backImageData?.displayBlob}, original: ${!!backImageData?.originalBlob}, highResBack: ${useHighResBack}, final size: ${backBlob?.size}`);
        }

        // Included even without a displayBlob, so that the canvas notices when the image is ready
        result.push({
          card,
          imageBlob: frontBlob,
          backBlob: backBlob,
          frontImageId: card.imageId,
          backImageId: backCard?.imageId,
          backOverrides: backCard?.overrides,
          backCard,
          darknessFactor: imageData?.darknessFactor ?? 0.5,
          picture: imageData?.picture,
          backPicture: backImageData?.picture,
          imageSource: imageData?.source,
          backImageSource: backImageData?.source,
          globalX: xMm * CONSTANTS.DISPLAY_MM_TO_PX,
          globalY: topPaddingPx + CONSTANTS.PAGE_GAP_PX + pageIndex * (pageHeightPx + CONSTANTS.PAGE_GAP_PX) + yMm * CONSTANTS.DISPLAY_MM_TO_PX,
          width: layout.cardWidthMm * CONSTANTS.DISPLAY_MM_TO_PX,
          height: layout.cardHeightMm * CONSTANTS.DISPLAY_MM_TO_PX,
          bleedMm: layout.bleedMm,
          backBleedMm: backCard ? getCardTargetBleed(backCard, sourceSettings, effectiveBleedWidth) : undefined,
          overridesHash: hashOverrides(card.overrides),
          backOverridesHash: hashOverrides(backCard?.overrides),
        });
      });
    });

    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localCards, pageCapacity, pageWidth, pageHeight, pageSizeUnit, columns, rows, cardSpacingMm, cardPositionX, cardPositionY, useCustomBackOffset, cardBackPositionX, cardBackPositionY, sourceSettings, effectiveBleedWidth, backCardMap, imageDataById, pageHeightPx, fixedCardWidthMm, fixedCardHeightMm, cardWidthMm, cardHeightMm, topPaddingPx, frontCardOverridesKey, backCardOverridesKey, flippedCards]);

  const perCardGuideColorNum = parseInt(guideColor.replace('#', ''), 16);

  const cardControlLayouts = useMemo((): CardControlLayout[] => {
    const viewportTop = scrollTop - 100;
    const viewportBottom = scrollTop + containerHeight + 100;

    return globalPixiCards
      .map((pixiCard, index) => {
        const contentX = Math.round(pixiCard.globalX * effectiveZoom);
        const contentY = Math.round(pixiCard.globalY * effectiveZoom);
        const width = Math.round(pixiCard.width * effectiveZoom);
        const height = Math.round(pixiCard.height * effectiveZoom);
        const cardBottom = contentY + height;
        if (cardBottom < viewportTop || contentY > viewportBottom) {
          return null;
        }

        const isFlipped = flippedCards.has(pixiCard.card.uuid);
        const isBlankBack = isFlipped && pixiCard.backImageId === 'cardback_builtin_blank';

        return {
          card: pixiCard.card,
          globalIndex: index,
          screenX: contentX,
          screenY: contentY,
          width,
          height,
          // A blank back has no image to wait for: no spinner
          hasImage: renderedCardUuids.has(pixiCard.card.uuid) || isBlankBack,
          ...(pixiCard.backCard ? { back: pixiCard.backCard } : {}),
        };
      })
      .filter((layout): layout is CardControlLayout => layout !== null);
  }, [globalPixiCards, effectiveZoom, scrollTop, containerHeight, renderedCardUuids, flippedCards]);

  // Keeps a revealed card clear of the floating controls along the bottom (px)
  const bottomInset = mobile ? 150 : 110;

  const contentRef = useRef<HTMLDivElement>(null);
  const revealCard = useCallback((uuid: string) => {
    const container = scrollRef.current;
    const pixiCard = globalPixiCards.find((c) => c.card.uuid === uuid);
    if (!container || !pixiCard) return;
    const target = computeRevealScroll(
      {
        top: pixiCard.globalY * effectiveZoom,
        left: (contentRef.current?.offsetLeft ?? 0) + pixiCard.globalX * effectiveZoom,
        width: pixiCard.width * effectiveZoom,
        height: pixiCard.height * effectiveZoom,
      },
      container,
      { bottomInset }
    );
    const flash = () => useCardFindStore.getState().flashCard(uuid);
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!target || reduceMotion) {
      if (target) container.scrollTo(target);
      flash();
      return;
    }
    // Highlighted after the scroll, so that the ring does not drift from the canvas
    let done = false;
    const flashOnce = () => {
      if (done) return;
      done = true;
      container.removeEventListener('scrollend', flashOnce);
      flash();
    };
    container.addEventListener('scrollend', flashOnce);
    setTimeout(flashOnce, 700); // browsers without scrollend
    container.scrollTo({ ...target, behavior: 'smooth' });
  }, [scrollRef, globalPixiCards, effectiveZoom, bottomInset]);

  return (
    <>
      <div
        {...{ [PAGE_VIEW_ROOT_ATTR]: "" }}
        className={`w-full h-full overflow-hidden bg-gray-200 dark:bg-gray-800 ${mobile ? 'landscape:pl-6' : ''}`}
      >
        <PullToRefresh
          ref={scrollRef}
          onScroll={handleScroll}
          className="w-full h-full"
          style={{ touchAction: mobile ? 'auto' : 'none', scrollbarGutter: 'stable', scrollPaddingBottom: bottomInset }}
          disabled={!mobile || isPinching}
        >
          {cards.length === 0 ? (
            <div className={`flex flex-col items-center ${!mobile ? 'pt-[30vh]' : ''}  justify-center h-full px-4 text-center select-none`}>
              <div className={`flex flex-col ${!mobile ? 'md:flex-row' : ''} flex-wrap items-center justify-center gap-x-4 gap-y-3 mt-4 md:mt-0`}>
                <span className={`text-3xl ${!mobile ? 'sm:text-4xl md:text-5xl lg:text-7xl' : ''} font-bold text-gray-900 dark:text-white`}>
                  Welcome to
                </span>
                <img
                  src={fullLogo}
                  alt="Deckcut Logo"
                  className={`h-24 ${!mobile ? 'sm:h-32 md:h-40 lg:h-36' : ''} w-auto object-contain`}
                />
              </div>
              <p className="font-medium text-lg md:text-xl text-gray-600 dark:text-white mt-4">
                {hasCardSearch ? emptyPreviewStrings.list(!!mobile) : emptyPreviewStrings.pictures(!!mobile)}
              </p>
            </div>
          ) : (
            // As tall as all the pages; the canvas inside is only as large as the viewport and stays in place
            <div
              ref={contentRef}
              className="mx-auto relative"
              style={{
                width: pageWidthPx * effectiveZoom,
                height: totalContentHeight * effectiveZoom,
              }}
            >
              <div
                className="sticky top-0"
                style={{
                  width: pageWidthPx * effectiveZoom,
                  height: containerHeight,
                }}
              >
                <PixiVirtualCanvas
                  key={pixiKey}
                  cards={globalPixiCards}
                  pages={pixiPages}
                  viewportWidth={pageWidthPx * effectiveZoom}
                  viewportHeight={containerHeight}
                  scrollTop={scrollTop}
                  scrollContainerRef={scrollRef}
                  zoom={effectiveZoom}
                  globalDarkenMode={darkenMode as DarkenMode}
                  flippedCards={flippedCards}
                  activeId={activeId}
                  guideWidth={guideWidth}
                  cutLineStyle={cutLineStyle}
                  perCardGuideStyle={perCardGuideStyle}
                  perCardGuideColor={perCardGuideColorNum}
                  perCardGuidePlacement={guidePlacement}
                  cutGuideLengthMm={cutGuideLengthMm}
                  registrationMarks={registrationMarks}
                  registrationMarksPortrait={registrationMarksPortrait}
                  isDarkMode={isDarkMode}
                  onRenderedCardsChange={setRenderedCardUuids}
                  style={{
                    width: pageWidthPx * effectiveZoom,
                    height: containerHeight,
                  }}
                />

                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragStart={handleDragStart}
                  onDragOver={handleDragOver}
                  onDragEnd={handleDragEnd}
                >
                  <SortableContext items={sortableIds} strategy={rectSortingStrategy}>
                    <CardControlsOverlay
                      cardLayouts={cardControlLayouts}
                      allCards={localCards}
                      containerWidth={pageWidthPx * effectiveZoom}
                      containerHeight={containerHeight}
                      scrollContainerRef={scrollRef}
                      mobile={mobile}
                      zoom={effectiveZoom}
                      onRangeSelect={handleRangeSelect}
                      setContextMenu={setContextMenu}
                    />
                  </SortableContext>

                  <DragOverlay zIndex={50}>
                    {activeId && (() => {
                      if (multiDragState.current.isMultiDrag) {
                        const stackCards = multiDragState.current.draggedCards;
                        const count = stackCards.length;
                        const leaderId = multiDragState.current.activeId;

                        // A stack of three at most, the leader last (on top)
                        const others = stackCards.filter(c => c.uuid !== leaderId).slice(0, 2);
                        const leader = stackCards.find(c => c.uuid === leaderId);
                        const displayStack = leader ? [...others, leader] : others;

                        return (
                          <div className="relative">
                            {displayStack.map((card, index) => {
                              const isTop = card.uuid === leaderId;

                              const bleedMm = getCardTargetBleed(card, sourceSettings, effectiveBleedWidth);
                              const cardWidth = (cardWidthMm + bleedMm * 2) * CONSTANTS.DISPLAY_MM_TO_PX * effectiveZoom;
                              const cardHeight = (cardHeightMm + bleedMm * 2) * CONSTANTS.DISPLAY_MM_TO_PX * effectiveZoom;

                              const imageUrl = card.imageId ? processedImageUrls[card.imageId] : undefined;
                              if (!imageUrl) return null;

                              const depth = displayStack.length - 1 - index;

                              return (
                                <div
                                  key={card.uuid}
                                  className="absolute shadow-2xl rounded-lg"
                                  style={{
                                    width: cardWidth,
                                    height: cardHeight,
                                    zIndex: isTop ? 10 : 0,
                                    transform: isTop ? 'none' : `translate(${depth * 4}px, ${depth * 4}px) rotate(${depth * (index % 2 === 0 ? -2 : 2)}deg)`,
                                    top: 0,
                                    left: 0,
                                  }}
                                >
                                  <img
                                    src={imageUrl}
                                    className="w-full h-full object-cover rounded-lg"
                                    alt=""
                                  />
                                  {isTop && count > 1 && (
                                    <div className="absolute -top-3 -right-3 bg-blue-600 text-white w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm shadow-md border-2 border-white z-30">
                                      {count}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        );
                      }

                      const card = visibleCards.find(c => c.uuid === activeId);
                      if (!card) return null;

                      const bleedMm = getCardTargetBleed(card, sourceSettings, effectiveBleedWidth);
                      const cardWidth = (cardWidthMm + bleedMm * 2) * CONSTANTS.DISPLAY_MM_TO_PX * effectiveZoom;
                      const cardHeight = (cardHeightMm + bleedMm * 2) * CONSTANTS.DISPLAY_MM_TO_PX * effectiveZoom;
                      const bleedPx = bleedMm * CONSTANTS.DISPLAY_MM_TO_PX * effectiveZoom;
                      const baseWidth = cardWidth - 2 * bleedPx;
                      const baseHeight = cardHeight - 2 * bleedPx;
                      const cornerRadius = cardCornerRadiusMm * CONSTANTS.DISPLAY_MM_TO_PX * effectiveZoom;

                      const imageUrl = card.imageId ? processedImageUrls[card.imageId] : undefined;
                      if (!imageUrl) return null;

                      const isFlipped = flippedCards.has(card.uuid);

                      return (
                        <div
                          className="relative shadow-2xl rounded-lg overflow-visible z-10"
                          style={{ width: cardWidth, height: cardHeight }}
                        >
                          <img
                            src={imageUrl}
                            className="w-full h-full object-cover rounded-lg"
                            alt=""
                          />
                          <div className={`absolute right-[4px] top-6 w-4 h-4 rounded-sm flex items-center justify-center z-20 ${isFlipped ? 'bg-blue-500 text-white' : 'bg-white text-gray-700'}`}>
                            <svg className="w-2.5 h-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15" />
                            </svg>
                          </div>

                          {perCardGuideStyle !== 'none' && guideWidth > 0 && (
                            <svg
                              className="absolute pointer-events-none"
                              style={{
                                left: bleedPx,
                                top: bleedPx,
                                width: baseWidth,
                                height: baseHeight,
                              }}
                              viewBox={`0 0 ${baseWidth} ${baseHeight}`}
                            >
                              <rect
                                x={guideWidth / 2}
                                y={guideWidth / 2}
                                width={baseWidth - guideWidth}
                                height={baseHeight - guideWidth}
                                rx={perCardGuideStyle.includes('rounded') ? cornerRadius : 0}
                                ry={perCardGuideStyle.includes('rounded') ? cornerRadius : 0}
                                fill="none"
                                stroke={guideColor}
                                strokeWidth={guideWidth}
                              />
                            </svg>
                          )}
                        </div>
                      )
                    })()}
                  </DragOverlay>
                </DndContext>
              </div>
            </div>
          )}
        </PullToRefresh>
      </div>

      <PageViewFloatingControls mobile={mobile} hasCards={cards.length > 0} />

      <CardFindBar cards={findableCards} onReveal={revealCard} mobile={mobile} active={active} />

      <PageViewSelectionBar pages={pageUuids} mobile={mobile} />

      <PageViewContextMenu
        contextMenu={contextMenu}
        setContextMenu={setContextMenu}
        cards={cards}
        allCards={allCards}
        flippedCards={flippedCards}
        pages={pageUuids}
      />

      <CardModalsMount />

      <KeyboardShortcutsModal />
    </>
  );
}