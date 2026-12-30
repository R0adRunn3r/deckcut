import { memo, useRef, useCallback, useEffect } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { Check, RefreshCw } from "lucide-react";
import { useArtworkModalStore } from "@/store";
import { useSelectionStore } from "@/store/selection";
import { useCardFindStore } from "@/store/cardFind";
import { usePictureFailures } from "@/store/pictureFailures";
import { PlaceholderCard } from "@/components/common";
import type { CardOption } from "@/types";
import { FindFlash } from "./FindFlash";
import { preloadCardModals } from "../cardModals";

export interface CardControlLayout {
    card: CardOption;
    globalIndex: number;
    screenX: number;
    screenY: number;
    width: number;
    height: number;
    hasImage: boolean;
    back?: CardOption;
}

interface CardControlsOverlayProps {
    cardLayouts: CardControlLayout[];
    allCards: CardOption[]; // for moving between cards in the modal
    containerWidth: number;
    containerHeight: number;
    scrollContainerRef: React.RefObject<HTMLDivElement | null>;
    mobile?: boolean;
    disabled?: boolean;
    zoom: number;
    onRangeSelect?: (index: number) => void;
    setContextMenu: (menu: {
        visible: boolean;
        x: number;
        y: number;
        cardUuid: string;
    }) => void;
}

const CardControl = memo(function CardControl({
    card,
    globalIndex,
    screenX,
    screenY,
    width,
    height,
    hasImage,
    back,
    allCards,
    mobile,
    disabled,
    zoom,
    onRangeSelect,
    setContextMenu,
}: CardControlLayout & {
    allCards: CardOption[];
    mobile?: boolean;
    disabled?: boolean;
    zoom: number;
    onRangeSelect?: (index: number) => void;
    setContextMenu: (menu: {
        visible: boolean;
        x: number;
        y: number;
        cardUuid: string;
    }) => void;
}) {
    const openArtworkModal = useArtworkModalStore((state) => state.openModal);

    const isSelected = useSelectionStore((state) => state.selectedCards.has(card.uuid));
    const toggleSelection = useSelectionStore((state) => state.toggleSelection);
    const hasAnySelection = useSelectionStore((state) => state.selectedCards.size > 0);
    const isFlipped = useSelectionStore((state) => state.flippedCards.has(card.uuid));
    const toggleFlip = useSelectionStore((state) => state.toggleFlip);
    const shown = isFlipped && back ? back : card;
    const hasFailed = usePictureFailures((state) => !hasImage && !!shown.imageId && state.failed.has(shown.imageId));
    const tryAgain = usePictureFailures((state) => state.tryAgain);
    // Selected per card, so that only the found card renders again
    const flashToken = useCardFindStore((state) => (state.flash?.uuid === card.uuid ? state.flash.token : null));

    const { attributes, listeners, setNodeRef, transition, isDragging } = useSortable({
        id: card.uuid,
        disabled: disabled,
    });

    // useSortable's transform is left out: the positions already follow the order during a drag, and the card would move twice
    const style = {
        transition,
    };

    const clickTimeoutRef = useRef<NodeJS.Timeout | null>(null);

    const handleCardClick = useCallback((e: React.MouseEvent) => {
        if (e.shiftKey && onRangeSelect) {
            e.preventDefault();
            e.stopPropagation();
            onRangeSelect(globalIndex);
            return;
        }

        if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            e.stopPropagation();
            toggleSelection(card.uuid, globalIndex);
            return;
        }

        if (mobile) {
            if (clickTimeoutRef.current) {
                clearTimeout(clickTimeoutRef.current);
                clickTimeoutRef.current = null;
                e.preventDefault();
                e.stopPropagation();
                setContextMenu({
                    visible: true,
                    x: e.clientX,
                    y: e.clientY,
                    cardUuid: card.uuid,
                });
            } else {
                clickTimeoutRef.current = setTimeout(() => {
                    openArtworkModal({
                        card,
                        index: globalIndex,
                        allCards,
                        initialTab: isSelected ? 'settings' : 'artwork',
                        initialFace: isFlipped ? 'back' : 'front',
                    });
                    clickTimeoutRef.current = null;
                }, 300);
            }
        } else {
            openArtworkModal({
                card,
                index: globalIndex,
                allCards,
                initialTab: isSelected ? 'settings' : 'artwork',
                initialFace: isFlipped ? 'back' : 'front',
            });
        }
    }, [allCards, card, globalIndex, isFlipped, isSelected, mobile, onRangeSelect, openArtworkModal, setContextMenu, toggleSelection]);

    const handleContextMenu = useCallback((e: React.MouseEvent) => {
        e.preventDefault();
        if (!mobile) {
            setContextMenu({
                visible: true,
                x: e.clientX,
                y: e.clientY,
                cardUuid: card.uuid,
            });
        }
    }, [card.uuid, mobile, setContextMenu]);

    const handleCheckboxClick = useCallback((e: React.MouseEvent) => {
        e.stopPropagation();
        if (e.shiftKey && onRangeSelect) {
            onRangeSelect(globalIndex);
        } else {
            toggleSelection(card.uuid, globalIndex);
        }
    }, [card.uuid, globalIndex, onRangeSelect, toggleSelection]);

    const handleFlipClick = useCallback((e: React.MouseEvent) => {
        e.stopPropagation();
        toggleFlip(card.uuid);
    }, [card.uuid, toggleFlip]);

    return (
        <div
            ref={setNodeRef}
            {...attributes}
            data-dnd-sortable-item={card.uuid}
            {...listeners}
            className={`absolute group ${isDragging ? 'opacity-0 z-50' : ''} ${mobile ? 'touch-action-none' : ''}`}
            style={{
                left: screenX,
                top: screenY,
                width,
                height,
                pointerEvents: 'auto',
                ...style,
            }}
            onClick={handleCardClick}
            onContextMenu={handleContextMenu}
            onPointerEnter={preloadCardModals}
            onPointerDownCapture={preloadCardModals}
            onFocusCapture={preloadCardModals}
        >
            {flashToken !== null && <FindFlash key={flashToken} />}

            {/* Laid out at zoom 1 and scaled, so that the buttons grow and shrink with the card */}
            <div
                className="absolute top-0 left-0 pointer-events-none"
                style={{
                    width: width / zoom,
                    height: height / zoom,
                    transform: `scale(${zoom})`,
                    transformOrigin: 'top left',
                }}
            >
                <div className="absolute inset-0">
                    {!hasImage && (
                        <PlaceholderCard
                            name={hasFailed ? shown.name : card.name}
                            error={card.lookupError}
                            onTryAgain={hasFailed ? () => tryAgain([shown.imageId!]) : undefined}
                            toChoose={card.awaitsChoice}
                            onErrorClick={(e) => {
                                e.stopPropagation();
                                openArtworkModal({
                                    card,
                                    index: globalIndex,
                                    allCards,
                                    initialTab: 'artwork',
                                    // A card that awaits a choice has its candidates listed in the modal itself
                                    initialOpenAdvancedSearch: !card.awaitsChoice,
                                });
                            }}
                        />
                    )}

                    {isSelected && (
                        <div className="absolute inset-0 bg-blue-500/10 pointer-events-none z-10 border-4 border-blue-500" />
                    )}

                    <div
                        className={`absolute left-1 top-1 ${mobile ? 'w-7 h-7' : 'w-5 h-5'} rounded border-2 flex items-center justify-center cursor-pointer z-20 transition-opacity pointer-events-auto ${isSelected
                            ? 'bg-blue-600 border-blue-600 opacity-100'
                            : hasAnySelection
                                ? 'bg-white/80 border-gray-400 opacity-100'
                                : mobile
                                    ? 'bg-white/80 border-gray-400 opacity-50'
                                    : 'bg-white/80 border-gray-400 opacity-0 group-hover:opacity-100'
                            }`}
                        onClick={handleCheckboxClick}
                        title="Select card"
                    >
                        {isSelected && <Check className={`${mobile ? 'w-4 h-4' : 'w-3.5 h-3.5'} text-white`} />}
                    </div>

                    <div
                        data-testid="flip-button"
                        className={`absolute ${mobile ? 'right-[4px] top-1 w-8 h-8' : 'right-[4px] top-1 w-6 h-6'} rounded-sm flex items-center justify-center cursor-pointer group-hover:opacity-100 select-none z-20 transition-colors pointer-events-auto ${isFlipped
                            ? 'bg-blue-500 text-white opacity-100'
                            : 'bg-white text-gray-700 opacity-50 hover:bg-gray-100'
                            }`}
                        title={isFlipped ? "Show front" : "Show back"}
                        onClick={handleFlipClick}
                    >
                        <RefreshCw className={`${mobile ? 'w-5 h-5' : 'w-3.5 h-3.5'}`} />
                    </div>
                </div>
            </div>
        </div>
    );
});

/** The HTML controls (selection, flip, drag, click) placed over the cards that PixiVirtualCanvas draws. */
export const CardControlsOverlay = memo(function CardControlsOverlay({
    cardLayouts,
    allCards,
    containerWidth,
    containerHeight,
    scrollContainerRef,
    mobile,
    disabled,
    zoom,
    onRangeSelect,
    setContextMenu,
}: CardControlsOverlayProps) {
    const innerRef = useRef<HTMLDivElement>(null);

    // Scrolls outside React's render cycle, to stay aligned with the canvas
    useEffect(() => {
        const scrollContainer = scrollContainerRef.current;
        const inner = innerRef.current;
        if (!scrollContainer || !inner) return;

        const handleScroll = () => {
            inner.style.transform = `translateY(${-scrollContainer.scrollTop}px)`;
        };

        handleScroll();

        scrollContainer.addEventListener('scroll', handleScroll, { passive: true });
        return () => scrollContainer.removeEventListener('scroll', handleScroll);
    }, [scrollContainerRef]);

    return (
        <div
            // "clip", not "hidden": the browser scrolls a hidden box when focus goes to a card below the fold,
            // which would shift this layer off the pictures
            className="absolute top-0 left-0 pointer-events-none overflow-clip"
            style={{
                width: containerWidth,
                height: containerHeight,
            }}
        >
            <div ref={innerRef}>
                {cardLayouts.map((layout) => (
                    <CardControl
                        key={layout.card.uuid}
                        {...layout}
                        allCards={allCards}
                        mobile={mobile}
                        disabled={disabled}
                        zoom={zoom}
                        onRangeSelect={onRangeSelect}
                        setContextMenu={setContextMenu}
                    />
                ))}
            </div>
        </div>
    );
});

export default CardControlsOverlay;
