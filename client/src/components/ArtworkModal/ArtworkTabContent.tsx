import { useState } from "react";
import { Button, Checkbox } from "flowbite-react";
import { Search, Filter, Image, Settings } from "lucide-react";
import { ToggleButtonGroup, ArtSourceToggle, FloatingZoomPanel } from "../common";
import { CardArtContent } from "../common/CardArtContent";
import type { ArtSource } from "../common/ArtSourceToggle";
import type { UploadLibraryItem } from '@/helpers/uploadLibrary';
import { CardbackLibrary } from "./CardbackLibrary";
import { DefaultCardbackCheckbox } from "./DefaultCardbackCheckbox";
import { ImageSource, type CardOption } from "../../../../shared/types";
import type { MpcAutofillCard } from "@/helpers/mpcAutofillApi";
import type { GameId, Printing } from "@/games/types";
import { gameModule, hasCatalogue } from "@/games/registry";
import { CATALOGUE_TAB, SECOND_TAB } from "@/games/artTabs";
import { PictureNotice } from "../Games/PictureNotice";
import { askedOf, askedOfPrint, useCataloguePrintings } from "@/hooks/useCataloguePrintings";
import { useSelectionStore } from "@/store/selection";
import { useLiveQuery } from "dexie-react-hooks";
import { chooseStrings } from "./strings";
import { othersWaitingWith } from "./waitingCards";

function CardbackIcon() {
    return (
        <svg className="h-6 w-5 mr-2" viewBox="0 0 50 70" fill="none">
            <rect x="0" y="0" width="50" height="70" rx="4" fill="#1a1a1a" />
            <rect x="3" y="3" width="44" height="64" rx="2" fill="#8B6914" />
            <ellipse cx="25" cy="35" rx="17" ry="24" fill="#4A5899" />
            <ellipse cx="25" cy="35" rx="14" ry="20" fill="#C4956A" />
        </svg>
    );
}

export interface ArtworkTabContentProps {
    modalCard: CardOption | null;
    linkedBackCard: CardOption | undefined;
    selectedFace: 'front' | 'back';
    isDFC: boolean;
    /** The printing that is replacing the card, while it is applied */
    previewCardData: Printing | null;
    showCardbackLibrary: boolean;
    setShowCardbackLibrary: (val: boolean) => void;
    applyToAll: boolean;
    setApplyToAll: (val: boolean) => void;
    /** Whether the other cards that await the same choice get it too */
    withOthersWaiting?: boolean;
    setWithOthersWaiting?: (val: boolean) => void;
    tabLabels: { front: string; back: string };
    defaultCardbackId: string;
    hasUploadLibraryItems: boolean;
    displayName?: string;
    displaySelectedArtId: string | undefined;
    finalProcessedDisplayUrl: string | null;
    zoomLevel: number;
    onOpenSearch: () => void;
    onSelectCardback: (id: string, name: string) => void;
    onSetAsDefaultCardback: (id: string, name: string) => void;
    /** `face`: the one shown. `amongCards`: the pictures were of several cards, and the card becomes the chosen one */
    onSelectPrinting: (print: Printing, face: 0 | 1, amongCards?: boolean) => void;
    onSelectMpcArt: (card: MpcAutofillCard) => void;
    onSelectUploadLibraryArt?: (upload: UploadLibraryItem) => void;
    onClose: () => void;
    onRequestDelete: (cardbackId: string, cardbackName: string) => void;
    onExecuteDelete: (cardbackId: string) => Promise<void>;
    artSource: ArtSource;
    setArtSource: (source: ArtSource) => void;
    mpcFiltersCollapsed?: boolean;
    onMpcFiltersCollapsedChange?: (collapsed: boolean) => void;
    activeTab?: 'artwork' | 'settings';
    setActiveTab?: (tab: 'artwork' | 'settings') => void;
    setSelectedFace?: (face: 'front' | 'back') => void;
    setZoomLevel?: (level: number) => void;
    showCardbackButtonProp?: boolean;
    /** A game without a catalogue offers only the user's own pictures and the card backs */
    cardGame?: GameId;
}

export function ArtworkTabContent({
    modalCard,
    linkedBackCard,
    selectedFace,
    isDFC,
    previewCardData,
    showCardbackLibrary,
    setShowCardbackLibrary,
    applyToAll,
    setApplyToAll,
    withOthersWaiting = true,
    setWithOthersWaiting,
    tabLabels,
    defaultCardbackId,
    hasUploadLibraryItems,
    displayName,
    displaySelectedArtId,
    finalProcessedDisplayUrl,
    zoomLevel,
    onOpenSearch,
    onSelectCardback,
    onSetAsDefaultCardback,
    onSelectPrinting,
    onSelectMpcArt,
    onSelectUploadLibraryArt,
    onClose,
    onRequestDelete,
    onExecuteDelete,
    artSource,
    setArtSource,
    activeTab,
    setActiveTab,
    setSelectedFace,
    setZoomLevel,
    showCardbackButtonProp,
    cardGame,
}: ArtworkTabContentProps) {
    const [mpcFiltersCollapsed, onMpcFiltersCollapsedChange] = useState(() => {
        if (typeof window !== 'undefined') {
            return window.innerWidth < 1024;
        }
        return true;
    });
    const [activeFilterCount, setActiveFilterCount] = useState(0);

    const isUsingCardbackLibrary = linkedBackCard?.imageId ? (linkedBackCard.source === ImageSource.Cardback || linkedBackCard.imageId.startsWith('cardback_')) : false;
    // A single-faced card's back is chosen in the card back library, unless it has a picture of its own;
    // a two-faced card always lists its second face's pictures
    const backHasPictures = isDFC || (!!linkedBackCard && !isUsingCardbackLibrary);
    const showCardbackButton = !showCardbackLibrary && (showCardbackButtonProp ?? (selectedFace === 'back' && backHasPictures));
    const showCardbackLibraryGrid = selectedFace === 'back' && !previewCardData && (showCardbackLibrary || !backHasPictures);
    const showArtworkGrid = !showCardbackLibraryGrid;

    const othersWaiting = useLiveQuery(async () => (modalCard?.awaitsChoice ? (await othersWaitingWith(modalCard)).length : 0), [modalCard], 0);
    // With several cards selected, a choice applies to the selection
    const selectionDecides = useSelectionStore((state) => state.selectedCards.size > 1 && !!modalCard && state.selectedCards.has(modalCard.uuid));

    // What would search a missing catalogue or second source is not mounted at all
    const catalogue = cardGame === undefined || hasCatalogue(cardGame);
    const secondSource = catalogue && gameModule(cardGame).sources.length > 1;
    // For the back of a two-faced card the catalogue is asked for the front's printings,
    // while the community source lists the second face under its own name
    const secondFace = isDFC && selectedFace === 'back';
    const shownName = displayName || modalCard?.name || '';
    const ofFront = secondFace && !previewCardData;
    const catalogueQuery = ofFront ? modalCard?.name ?? '' : shownName;
    // Tells apart cards that share a name, in the games that have them
    const listedCard = !ofFront && selectedFace === 'back' && linkedBackCard ? linkedBackCard : modalCard;
    const asked = previewCardData ? askedOfPrint(previewCardData) : askedOf(listedCard);
    const namesAreShared = catalogue && gameModule(cardGame).catalogue?.sharedNames === 'ask';
    const listed = useCataloguePrintings(cardGame ?? '', catalogueQuery, !!cardGame && namesAreShared && showArtworkGrid, asked);

    if (!modalCard) return null;

    const waits = !!modalCard.awaitsChoice && selectedFace === 'front';
    const secondSourceQuery = secondFace ? tabLabels.back : shownName;
    // Uploads are searched by the same name, except a back that is itself an upload: by its own
    const uploadsQuery = secondFace && !linkedBackCard?.isUserUpload ? tabLabels.back : shownName;

    return (
        <div className="flex flex-col flex-1 min-h-0 rounded-b-2xl overflow-hidden">
            <header className="flex-none bg-white dark:bg-gray-700 p-6 pb-4 space-y-4">
                <div className="hidden max-lg:landscape:flex gap-2 mb-2">
                    <div className="flex-1">
                        <ToggleButtonGroup
                            options={[
                                { id: 'front' as const, label: tabLabels.front },
                                { id: 'back' as const, label: tabLabels.back },
                            ]}
                            value={selectedFace}
                            onChange={(val) => {
                                setSelectedFace?.(val);
                                if (val === 'back' && !backHasPictures) {
                                    setShowCardbackLibrary(true);
                                }
                            }}
                        />
                    </div>
                    <div>
                        <ToggleButtonGroup
                            options={[
                                { id: 'artwork' as const, icon: <Image className="w-5 h-5" />, label: 'Art' },
                                { id: 'settings' as const, icon: <Settings className="w-5 h-5" />, label: 'Settings' },
                            ]}
                            value={activeTab || 'artwork'}
                            onChange={(val) => setActiveTab?.(val)}
                        />
                    </div>
                </div>

                {showCardbackButton && (
                    <Button color="light" onClick={() => setShowCardbackLibrary(true)} title="Use a cardback from the library instead" className="w-full">
                        <CardbackIcon />
                        Use Cardback
                    </Button>
                )}


                {(!waits || (othersWaiting > 0 && !selectionDecides)) && <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                    {waits ? (
                        <label className="flex items-center gap-2 cursor-pointer pointer-coarse:min-h-11">
                            <Checkbox
                                checked={withOthersWaiting}
                                onChange={(e) => setWithOthersWaiting?.(e.target.checked)}
                                className="size-5"
                            />
                            <span className="text-base dark:text-white">{chooseStrings.alsoFor(othersWaiting, modalCard.name)}</span>
                        </label>
                    ) : (
                    <label className="flex items-center gap-2 cursor-pointer">
                        <Checkbox
                            checked={applyToAll}
                            onChange={(e) => setApplyToAll(e.target.checked)}
                            className="size-5"
                            data-testid="apply-to-all-checkbox"
                        />
                        <span className="text-base dark:text-white">Apply to all cards named "{modalCard.name}"</span>
                    </label>
                    )}

                    {selectedFace === 'back' && linkedBackCard && (
                        <div className="flex items-center gap-2">
                            <DefaultCardbackCheckbox
                                linkedBackCard={linkedBackCard}
                                modalCard={modalCard}
                                defaultCardbackId={defaultCardbackId}
                            />
                        </div>
                    )}
                </div>}

                {listed.choice && artSource === CATALOGUE_TAB && (
                    <p className="text-sm text-gray-700 dark:text-gray-200">{chooseStrings.above(listed.choice, listed.prints.length, catalogueQuery)}</p>
                )}

                {showCardbackLibraryGrid && linkedBackCard && isUsingCardbackLibrary && (
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                        {linkedBackCard.imageId !== defaultCardbackId && (
                            <Button size="sm" color="light" className="shrink-0" onClick={() => onSetAsDefaultCardback(linkedBackCard.imageId!, linkedBackCard.name)}>
                                Set as default cardback
                            </Button>
                        )}
                        <span className="text-sm text-gray-600 dark:text-gray-300">
                            {linkedBackCard.imageId === defaultCardbackId
                                ? "This is the default cardback of the project: every card that uses the default has it."
                                : "For the whole project: every card that uses the default cardback changes with it."}
                        </span>
                    </div>
                )}
            </header>

            <main className="relative flex-1 pt-0 flex flex-col overflow-hidden min-h-0">
                {showCardbackLibraryGrid && (
                    <CardbackLibrary
                        linkedBackCard={linkedBackCard}
                        modalCard={modalCard}
                        defaultCardbackId={defaultCardbackId}
                        onSelectCardback={onSelectCardback}
                        onSetAsDefaultCardback={onSetAsDefaultCardback}
                        onClose={onClose}
                        onRequestDelete={onRequestDelete}
                        onExecuteDelete={onExecuteDelete}
                        cardSize={zoomLevel}
                        filtersCollapsed={mpcFiltersCollapsed}
                    />
                )
                }

                {
                    showArtworkGrid && catalogue && (
                        <div className={artSource === CATALOGUE_TAB ? 'flex-1 flex flex-col min-h-0' : 'hidden'}>
                            <CardArtContent
                                key={cardGame}
                                game={cardGame}
                                artSource={CATALOGUE_TAB}
                                mode="prints"
                                query={catalogueQuery}
                                card={asked}
                                cardSize={zoomLevel}
                                face={secondFace ? 1 : 0}
                                selectedArtId={displaySelectedArtId}
                                processedDisplayUrl={finalProcessedDisplayUrl}
                                onSelectCard={() => { }}
                                onSelectPrinting={listed.choice ? (print, face) => onSelectPrinting(print, face, true) : onSelectPrinting}
                                containerClassStyle="flex-1 h-full"
                                isActive={artSource === CATALOGUE_TAB}
                                cardTypeLine={modalCard.type_line}
                                filtersCollapsed={mpcFiltersCollapsed}
                                onFilterCountChange={setActiveFilterCount}
                            />
                        </div>
                    )
                }

                {/* Hidden with CSS rather than unmounted, to keep its state */}
                {
                    showArtworkGrid && secondSource && (
                        <div className={artSource === SECOND_TAB ? 'flex-1 flex flex-col min-h-0' : 'hidden'}>
                            <CardArtContent
                                key={cardGame}
                                game={cardGame}
                                artSource={SECOND_TAB}
                                mode="prints"
                                query={secondSourceQuery}
                                cardSize={zoomLevel}
                                selectedArtId={displaySelectedArtId}
                                onSelectCard={() => { }}
                                onSelectMpcCard={onSelectMpcArt}
                                onSwitchSource={() => setArtSource(CATALOGUE_TAB)}
                                autoSearch={true}
                                filtersCollapsed={mpcFiltersCollapsed}
                                onFilterCountChange={setActiveFilterCount}
                                containerClassStyle="flex-1 h-full"
                                isActive={artSource === SECOND_TAB}
                                cardTypeLine={modalCard.type_line}
                            />
                        </div>
                    )
                }

                {showArtworkGrid && (
                    <div className={artSource === 'upload-library' ? 'flex-1 flex flex-col min-h-0' : 'hidden'}>
                        <CardArtContent
                            game={cardGame}
                            artSource="upload-library"
                            query={uploadsQuery}
                            cardSize={zoomLevel}
                            onSelectCard={() => { }}
                            onUploadLibraryItemSelect={onSelectUploadLibraryArt}
                            containerClassStyle="flex-1 h-full"
                            isActive={artSource === 'upload-library'}
                            filtersCollapsed={mpcFiltersCollapsed}
                            onFilterCountChange={setActiveFilterCount}
                            selectedFace={selectedFace}
                        />
                    </div>
                )}
                {(showArtworkGrid || showCardbackLibraryGrid) && setZoomLevel && (
                    <FloatingZoomPanel
                        zoom={zoomLevel}
                        onZoomChange={setZoomLevel}
                        minZoom={0.1}
                        maxZoom={5}
                        className="hidden lg:block"
                    />
                )}
            </main>

            <footer className="flex-none p-4 bg-white dark:bg-gray-700 border-t border-gray-200 dark:border-gray-600 flex flex-col gap-2">
                {/* Mobile portrait only: desktop has it inline, landscape in the sidebar */}
                {!showCardbackLibraryGrid && (
                    <div className="lg:hidden max-lg:landscape:hidden">
                        <ArtSourceToggle
                            value={artSource}
                            onChange={setArtSource}
                            showUploadLibrary={hasUploadLibraryItems}
                            game={cardGame}
                            className="w-full"
                        />
                    </div>
                )}

                <div className="flex gap-2 items-center">
                    {!showCardbackLibraryGrid && (
                        <div className="hidden lg:block">
                            <ArtSourceToggle
                                value={artSource}
                                onChange={setArtSource}
                                showUploadLibrary={hasUploadLibraryItems}
                                game={cardGame}
                                vertical={false}
                            />
                        </div>
                    )}

                    {(showArtworkGrid || showCardbackLibraryGrid) && (
                        <button
                            onClick={() => onMpcFiltersCollapsedChange?.(!mpcFiltersCollapsed)}
                            className={`flex items-center justify-center h-10 w-10 rounded-lg border transition-colors ${mpcFiltersCollapsed
                                ? 'text-gray-600 dark:text-gray-300 border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700'
                                : 'text-blue-600 dark:text-blue-400 border-blue-500 dark:border-blue-400 bg-blue-50 dark:bg-blue-900/30'
                                }`}
                            title={mpcFiltersCollapsed ? 'Show Filters' : 'Hide Filters'}
                        >
                            <div className="relative">
                                <Filter className="w-5 h-5" strokeWidth={2.5} />
                                {activeFilterCount > 0 && (
                                    <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white ring-2 ring-white dark:ring-gray-800">
                                        {activeFilterCount}
                                    </span>
                                )}
                            </div>
                        </button>
                    )}

                    {catalogue && (
                        <Button className="flex-1" color="blue" onClick={onOpenSearch}>
                            <Search className="w-4 h-4 mr-2" />
                            Search for a different card...
                        </Button>
                    )}
                </div>

                {/* The notice the picture source requires */}
                {cardGame && catalogue && showArtworkGrid && artSource === CATALOGUE_TAB && <PictureNotice game={cardGame} />}
            </footer>
        </div >
    );
}
