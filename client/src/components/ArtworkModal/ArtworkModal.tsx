import { ArtworkBleedSettings } from "../CardEditorModal/ArtworkBleedSettings";
import { ResponsiveModal } from "../common";
import type { ArtSource } from "../common/ArtSourceToggle";
import { ArtworkTabContent } from "./ArtworkTabContent";
import { useState, useEffect, useCallback, useRef } from "react";
import { useArtworkModalStore } from "@/store/artworkModal";
import { db } from "@/db";
import { AdvancedSearch } from "./AdvancedSearch";
import { useSettingsStore } from "@/store/settings";
import { useServerStatusStore } from "@/store/serverStatus";

import { useSelectionStore } from "@/store/selection";
import { useZoomShortcuts } from "@/hooks/useZoomShortcuts";
import { debugLog } from "@/helpers/debug";
import { usePinchToZoom } from "./hooks/usePinchToZoom";
import { useArtworkModalNavigation } from "./hooks/useArtworkModalNavigation";
import { useArtworkApplication } from "./hooks/useArtworkApplication";
import { usePreloadNeighborImages } from "./hooks/usePreloadNeighborImages";
import { DeleteCardbackModal } from "./DeleteCardbackModal";
import {
  ArtworkModalNavigationArrows,
  ArtworkModalSidebarHeader,
  ArtworkModalTabBars,
} from "./ArtworkModalHeader";

import { gameModule, hasCatalogue } from "@/games/registry";
import { ownerOfPicture } from "@/games/descriptions";
import { CATALOGUE_TAB, SECOND_TAB, artTabOf } from "@/games/artTabs";
import { gameOfCard, projectGameOf } from "@/games/legacy";
import { ImageSource } from "@/types";
import { artTabInUse } from "@/games/pictureSource";
import { useArtworkSearch, type ArtPreview } from "./hooks/useArtworkSearch";
import type { Choice } from "./choiceOrder";
import { useCardbackManagement } from "./hooks/useCardbackManagement";
import { useArtworkDisplayMetadata } from "./hooks/useArtworkDisplayMetadata";

export function ArtworkModal() {
  const [applyToAll, setApplyToAll] = useState(false);
  // Whether the other cards that await the same choice get it too
  const [withOthersWaiting, setWithOthersWaiting] = useState(true);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [selectedFace, setSelectedFace] = useState<"front" | "back">(
    () => useArtworkModalStore.getState().initialFace,
  );
  const [activeTab, setActiveTab] = useState<"artwork" | "settings">(
    () => useArtworkModalStore.getState().initialTab,
  );
  const [artSource, setArtSource] = useState<ArtSource>(CATALOGUE_TAB);
  const [mpcFiltersCollapsed, setMpcFiltersCollapsed] = useState(true);
  const [isEditingName, setIsEditingName] = useState(false);
  const [editedName, setEditedName] = useState("");
  // Shown as chosen while the choice is being applied
  const [selectedArtState, setSelectedArtState] = useState<{
    cardUuid: string;
    artId: string;
    choice: Choice;
  } | null>(null);
  const [lastOpenCardUuid, setLastOpenCardUuid] = useState<string | undefined>(
    undefined,
  );
  const [zoomLevel, setZoomLevel] = useState(1);

  const isModalOpen = useArtworkModalStore((state) => state.open);
  const modalCard = useArtworkModalStore((state) => state.card);
  const modalIndex = useArtworkModalStore((state) => state.index);
  const allCards = useArtworkModalStore((state) => state.allCards);
  const initialTab = useArtworkModalStore((state) => state.initialTab);
  const initialFace = useArtworkModalStore((state) => state.initialFace);
  const initialArtSource = useArtworkModalStore(
    (state) => state.initialArtSource,
  );
  const initialOpenAdvancedSearch = useArtworkModalStore(
    (state) => state.initialOpenAdvancedSearch,
  );
  const closeModal = useArtworkModalStore((state) => state.closeModal);
  const goToNextCard = useArtworkModalStore((state) => state.goToNextCard);
  const goToPrevCard = useArtworkModalStore((state) => state.goToPrevCard);

  const canGoPrev = modalIndex !== null && allCards.length > 1;
  const canGoNext = modalIndex !== null && allCards.length > 1;
  const navigationDirection = useArtworkModalStore((state) => state.navigationDirection);
  usePreloadNeighborImages({ allCards, currentIndex: modalIndex, navigationDirection, enabled: isModalOpen });

  const defaultCardbackId = useSettingsStore(
    (state) => state.defaultCardbackId,
  );
  const setDefaultCardbackId = useSettingsStore(
    (state) => state.setDefaultCardbackId,
  );

  const prefetchedData = useArtworkModalStore((s) => s.prefetchedData);

  // The card's own game, not the project's, decides what can be searched: without a catalogue, only uploads and card backs
  const projectGame = useSettingsStore((state) => projectGameOf(state));
  const cardGame = modalCard ? gameOfCard(modalCard, projectGame) : projectGame;
  const cardHasCatalogue = hasCatalogue(cardGame);

  const { isSearching, preview, setPreview, showPreview, clearPreview, guessCard } = useArtworkSearch();

  const {
    propsToRender,
    isDFC,
    tabLabels,
    showCardbackButton,
    isUploadLibraryItem,
    hasUploadLibraryItems,
    secondFaceName,
    faceChosen,
  } = useArtworkDisplayMetadata({
    isModalOpen,
    modalCard,
    initialFace,
    selectedFace,
    prefetchedData,
    preview,
    selectedArtState,
    setArtSource,
    setSelectedFace,
  });

  const {
    showCardbackLibrary,
    setShowCardbackLibrary,
    pendingDeleteId,
    pendingDeleteName,
    dontShowAgain,
    setDontShowAgain,
    handleSelectCardback,
    handleSetAsDefaultCardback,
    handleRequestDelete,
    handleExecuteDelete,
    confirmDelete,
    cancelDelete,
  } = useCardbackManagement({
    isModalOpen,
    modalCard,
    selectedFace,
    applyToAll,
    defaultCardbackId,
    setDefaultCardbackId,
  });

  const {
    modalCard: rModalCard,
    linkedBackCard: rLinkedBackCard,
    selectedFace: rSelectedFace,
    previewPrint: rPreviewPrint,
    displayName: rDisplayName,
    displaySelectedArtId: rDisplaySelectedArtId,
    finalProcessedDisplayUrl: rFinalProcessedDisplayUrl,
    activeCard: rActiveCard,
  } = propsToRender;

  // The back of a two-faced card lists its second face's pictures, whatever is on the back
  const shownName = isDFC && rSelectedFace === "back" && !rPreviewPrint && !isUploadLibraryItem ? tabLabels.back : rDisplayName;

  if (isModalOpen && modalCard?.uuid && modalCard.uuid !== lastOpenCardUuid) {
    setLastOpenCardUuid(modalCard.uuid);
    setPreview(null);
    setApplyToAll(false);
    setWithOthersWaiting(true);
    setIsSearchOpen(initialOpenAdvancedSearch && hasCatalogue(gameOfCard(modalCard, projectGameOf(useSettingsStore.getState()))));
    setShowCardbackLibrary(false);
    setActiveTab(initialTab);
    setSelectedFace(initialFace);
    const game = gameOfCard(modalCard, projectGameOf(useSettingsStore.getState()));
    const sources = gameModule(game).sources;
    let newSource: ArtSource = artTabInUse(game);
    if (initialArtSource) {
      newSource = initialArtSource;
    } else if (modalCard.imageId) {
      newSource = modalCard.isUserUpload
        ? ImageSource.UploadLibrary
        : artTabOf(game, ownerOfPicture(modalCard.imageId)?.source);
    }
    if (!hasCatalogue(game)) {
      newSource = ImageSource.UploadLibrary;
    } else if (sources.length < 2) {
      newSource = CATALOGUE_TAB;
    }
    if (newSource === SECOND_TAB && sources[1]?.needsServer && useServerStatusStore.getState().status === "unavailable") {
      newSource = CATALOGUE_TAB;
    }
    setArtSource(newSource);
  }

  useEffect(() => {
    if (!isModalOpen) {
      setLastOpenCardUuid(undefined);
    } else if (modalCard && initialFace) {
      // Flips the card only when needed: opening the modal must not write anything otherwise
      const selection = useSelectionStore.getState();
      const wanted = initialFace === "back";
      if (selection.flippedCards.has(modalCard.uuid) !== wanted) {
        selection.setFlipped([modalCard.uuid], wanted);
      }
    }
  }, [isModalOpen, modalCard, initialFace]);

  const handleFaceTabChange = useCallback((face: "front" | "back") => {
    // Nothing that arrives later may switch the face the user chose
    faceChosen();
    setSelectedFace(face);
  }, [faceChosen]);

  const showChosen = useCallback((cardUuid: string, artId: string, choice: Choice) => {
    setSelectedArtState({ cardUuid, artId, choice });
  }, []);
  const forgetChosen = useCallback((choice: Choice) => {
    setSelectedArtState((shown) => (shown?.choice === choice ? null : shown));
  }, []);

  // A card whose lookup failed: its game is asked what the name most likely means. Never for a card that awaits the user's choice
  useEffect(() => {
    if (
      isModalOpen &&
      modalCard &&
      !modalCard.imageId &&
      !modalCard.awaitsChoice &&
      !preview &&
      hasCatalogue(gameOfCard(modalCard, projectGameOf(useSettingsStore.getState())))
    ) {
      void guessCard(modalCard, gameOfCard(modalCard, projectGameOf(useSettingsStore.getState())));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isModalOpen, modalCard?.uuid, modalCard?.imageId]);

  const handleSaveName = useCallback(async () => {
    if (!editedName.trim() || !rActiveCard) return;
    const newName = editedName.trim();
    await db.cards.update(rActiveCard.uuid, { name: newName });
    if (rActiveCard.uuid === modalCard?.uuid) {
      const updated = await db.cards.get(rActiveCard.uuid);
      if (updated) {
        useArtworkModalStore.getState().updateCard(updated);
      }
    }
    setIsEditingName(false);
  }, [editedName, rActiveCard, modalCard]);

  const lastAutoAppliedRef = useRef<ArtPreview | null>(null);

  // A guess is applied as soon as it is shown, unless the user has made a choice for that card
  useEffect(() => {
    if (!preview?.guess || lastAutoAppliedRef.current === preview) return;
    if (!rActiveCard || rActiveCard.uuid !== preview.cardUuid) {
      // The modal has moved to another card
      if (!isModalOpen || (modalCard && modalCard.uuid !== preview.cardUuid && rLinkedBackCard?.uuid !== preview.cardUuid)) {
        setPreview((current) => (current === preview ? null : current));
      }
      return;
    }
    lastAutoAppliedRef.current = preview;
    debugLog("[ArtworkModal] auto-apply: applying the guess:", preview.print.ref);
    void handleSelectPrinting(preview.print, 0, { replacing: true, guess: preview.guess });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview, rActiveCard?.uuid, isModalOpen]);

  const { handleSelectPrinting, handleSelectMpcArt, handleSelectUploadLibraryArt } =
    useArtworkApplication({
      activeCard: rActiveCard,
      modalCard: rModalCard,
      selectedFace: rSelectedFace,
      applyToAll,
      withOthersWaiting,
      secondFaceName,
      showChosen,
      forgetChosen,
      clearPreview,
      handleFaceTabChange,
    });

  useZoomShortcuts({
    setZoom: setZoomLevel,
    isOpen: isModalOpen && activeTab === "artwork",
    minZoom: 0.5,
    maxZoom: 3,
  });

  const { containerRef: contentRef } = usePinchToZoom({
    zoomLevel,
    setZoomLevel,
  });

  const handleGoToNextCard = useCallback(() => {
    if (canGoNext) goToNextCard();
  }, [canGoNext, goToNextCard]);

  const handleGoToPrevCard = useCallback(() => {
    if (canGoPrev) goToPrevCard();
  }, [canGoPrev, goToPrevCard]);

  useArtworkModalNavigation({
    isModalOpen,
    isSearching,
    isEditingName,
    canGoPrev,
    canGoNext,
    onPrev: handleGoToPrevCard,
    onNext: handleGoToNextCard,
  });

  // On close, focus returns to the card that was shown
  const lastShownUuid = useRef<string | null>(null);
  useEffect(() => {
    if (modalCard) lastShownUuid.current = modalCard.uuid;
  }, [modalCard]);
  const cardOnPage = useCallback(
    () => document.querySelector<HTMLElement>(`[data-dnd-sortable-item="${lastShownUuid.current}"]`),
    [],
  );

  if (!modalCard && isModalOpen) {
    return null;
  }

  return (
    <>
      {isModalOpen && (
        <ArtworkModalNavigationArrows
          canGoPrev={canGoPrev}
          canGoNext={canGoNext}
          onPrev={handleGoToPrevCard}
          onNext={handleGoToNextCard}
        />
      )}
      <ResponsiveModal
        isOpen={isModalOpen}
        onClose={pendingDeleteId ? () => { } : closeModal}
        mobileLandscapeSidebar
        label={`Select Artwork for ${shownName ?? ""}`}
        returnFocusTo={cardOnPage}
        header={
          <ArtworkModalSidebarHeader
            previewCardData={rPreviewPrint}
            showCardbackLibrary={showCardbackLibrary}
            setPreviewCardData={() => setPreview(null)}
            setShowCardbackLibrary={setShowCardbackLibrary}
            displayName={shownName}
            isUploadLibraryItem={isUploadLibraryItem}
            isEditingName={isEditingName}
            editedName={editedName}
            setEditedName={setEditedName}
            setIsEditingName={setIsEditingName}
            onSaveName={handleSaveName}
            modalIndex={modalIndex}
            allCardsLength={allCards.length}
            onClose={closeModal}
            activeTab={activeTab}
            artSource={artSource}
            setArtSource={setArtSource}
            hasUploadLibraryItems={hasUploadLibraryItems}
            cardGame={cardGame}
            onPrev={handleGoToPrevCard}
            onNext={handleGoToNextCard}
          />
        }
      >
        <div
          ref={contentRef}
          className="flex-1 flex flex-col overflow-hidden max-lg:landscape:overflow-auto min-h-0"
        >
          <ArtworkModalTabBars
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            selectedFace={rSelectedFace}
            onFaceTabChange={handleFaceTabChange}
            tabLabels={tabLabels}
            showCardbackLibrary={showCardbackLibrary}
            setShowCardbackLibrary={setShowCardbackLibrary}
            onClose={closeModal}
            modalIndex={modalIndex}
            allCardsLength={allCards.length}
            onPrev={handleGoToPrevCard}
            onNext={handleGoToNextCard}
          />
          {activeTab === "artwork" && (
            <ArtworkTabContent
              modalCard={rModalCard}
              linkedBackCard={rLinkedBackCard}
              selectedFace={rSelectedFace}
              isDFC={isDFC}
              previewCardData={rPreviewPrint}
              showCardbackLibrary={showCardbackLibrary}
              setShowCardbackLibrary={setShowCardbackLibrary}
              applyToAll={applyToAll}
              setApplyToAll={setApplyToAll}
              withOthersWaiting={withOthersWaiting}
              setWithOthersWaiting={setWithOthersWaiting}
              tabLabels={tabLabels}
              defaultCardbackId={defaultCardbackId}
              hasUploadLibraryItems={hasUploadLibraryItems}
              displayName={rDisplayName}
              displaySelectedArtId={rDisplaySelectedArtId}
              finalProcessedDisplayUrl={rFinalProcessedDisplayUrl}
              zoomLevel={zoomLevel}
              onOpenSearch={() => setIsSearchOpen(true)}
              onSelectCardback={handleSelectCardback}
              onSetAsDefaultCardback={handleSetAsDefaultCardback}
              onSelectPrinting={(print, face, amongCards) => handleSelectPrinting(print, face, amongCards ? { replacing: true } : { keepName: true })}
              onSelectMpcArt={handleSelectMpcArt}
              onSelectUploadLibraryArt={handleSelectUploadLibraryArt}
              onClose={closeModal}
              onRequestDelete={handleRequestDelete}
              onExecuteDelete={handleExecuteDelete}
              artSource={artSource}
              setArtSource={setArtSource}
              mpcFiltersCollapsed={mpcFiltersCollapsed}
              onMpcFiltersCollapsedChange={setMpcFiltersCollapsed}
              cardGame={cardGame}
              activeTab={activeTab}
              setActiveTab={setActiveTab}
              setSelectedFace={handleFaceTabChange}
              setZoomLevel={setZoomLevel}
              showCardbackButtonProp={showCardbackButton ?? undefined}
            />
          )}
          {activeTab === "settings" && modalCard && (
            <div className="flex flex-col flex-1 min-h-0 rounded-b-2xl overflow-hidden">
              <ArtworkBleedSettings selectedFace={selectedFace} />
            </div>
          )}
        </div>
      </ResponsiveModal>
      <AdvancedSearch
        isOpen={isSearchOpen && cardHasCatalogue}
        onClose={() => setIsSearchOpen(false)}
        game={cardGame}
        onSelectPrinting={(print, shownFace) => {
          // A front takes the printing's front, and its other face comes with it; a back takes the face that was shown
          debugLog("[ArtworkModal] onSelectPrinting:", print.ref);
          const face = rSelectedFace === "back" ? shownFace : 0;
          if (rActiveCard) showPreview(rActiveCard.uuid, print, face);
          void handleSelectPrinting(print, face, { replacing: true });
        }}
        onSelectCard={(name, mpcImageUrl) => {
          debugLog("[ArtworkModal] onSelectCard:", {
            name,
            mpcImageUrl: mpcImageUrl?.substring(0, 80),
            currentArtSource: artSource,
          });
          if (mpcImageUrl) {
            debugLog(
              "[ArtworkModal] onSelectCard: second source - calling handleSelectMpcArt",
            );
            const identifier = mpcImageUrl.split("id=")[1] || "";
            void handleSelectMpcArt({
              identifier,
              name,
              smallThumbnailUrl: "",
              mediumThumbnailUrl: "",
              dpi: 0,
              tags: [],
              sourceName: "",
              source: "",
              extension: "",
              size: 0,
            }, { replacing: true });
            setIsSearchOpen(false);
          }
        }}
        onUploadLibraryItemSelect={(upload) => {
          void handleSelectUploadLibraryArt(upload);
          setArtSource(ImageSource.UploadLibrary);
          setIsSearchOpen(false);
        }}
        initialSource={artSource}
      />
      <DeleteCardbackModal
        pendingDeleteId={pendingDeleteId}
        pendingDeleteName={pendingDeleteName}
        defaultCardbackId={defaultCardbackId}
        dontShowAgain={dontShowAgain}
        onDontShowAgainChange={setDontShowAgain}
        onConfirm={confirmDelete}
        onCancel={cancelDelete}
      />
    </>
  );
}
