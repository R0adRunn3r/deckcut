import { Button } from "flowbite-react";
import {
    ArrowLeft,
    X,
    Image,
    Settings,
    ChevronLeft,
    ChevronRight,
    Pencil,
    Check,
} from "lucide-react";
import { ArtSourceToggle, TabBar } from "../common";
import type { ArtSource } from "../common/ArtSourceToggle";

interface ArtworkModalHeaderProps {
    activeTab: "artwork" | "settings";
    setActiveTab: (tab: "artwork" | "settings") => void;
    selectedFace: "front" | "back";
    onFaceTabChange: (face: "front" | "back") => void;
    tabLabels: { front: string; back: string };
    showCardbackLibrary: boolean;
    setShowCardbackLibrary: (show: boolean) => void;
    previewCardData: unknown;
    setPreviewCardData: (data: null) => void;
    displayName: string | undefined;
    isUploadLibraryItem: boolean;
    isEditingName: boolean;
    editedName: string;
    setEditedName: (name: string) => void;
    setIsEditingName: (editing: boolean) => void;
    onSaveName: () => void;
    modalIndex: number | null;
    allCardsLength: number;
    onClose: () => void;
    artSource: ArtSource;
    setArtSource: (source: ArtSource) => void;
    hasUploadLibraryItems: boolean;
    cardGame?: string;
    canGoPrev: boolean;
    canGoNext: boolean;
    onPrev: () => void;
    onNext: () => void;
}

export function ArtworkModalNavigationArrows({
    canGoPrev,
    canGoNext,
    onPrev,
    onNext,
}: Pick<
    ArtworkModalHeaderProps,
    "canGoPrev" | "canGoNext" | "onPrev" | "onNext"
>) {
    return (
        <>
            {canGoPrev && (
                <button
                    data-window-part=""
                    onClick={onPrev}
                    className="fixed left-2 top-1/2 -translate-y-1/2 z-100001 max-lg:hidden p-3 rounded-full bg-black/30 hover:bg-black/70 text-white/60 hover:text-white transition-all duration-200"
                    title="Previous card (Ctrl+←)"
                    aria-label="Previous card"
                >
                    <ChevronLeft className="w-8 h-8" />
                </button>
            )}
            {canGoNext && (
                <button
                    data-window-part=""
                    onClick={onNext}
                    className="fixed right-2 top-1/2 -translate-y-1/2 z-100001 max-lg:hidden p-3 rounded-full bg-black/30 hover:bg-black/70 text-white/60 hover:text-white transition-all duration-200"
                    title="Next card (Ctrl+→)"
                    aria-label="Next card"
                >
                    <ChevronRight className="w-8 h-8" />
                </button>
            )}
        </>
    );
}

/**
 * Previous and next card in the modal's header, for screens under 1024 px, where the arrows at the sides
 * would cover the content. Touch targets are 44 px.
 */
export function ArtworkModalCardNav({
    modalIndex,
    allCardsLength,
    onPrev,
    onNext,
    vertical = false,
}: Pick<ArtworkModalHeaderProps, "modalIndex" | "allCardsLength" | "onPrev" | "onNext"> & { vertical?: boolean }) {
    if (modalIndex === null || allCardsLength < 2) return null;
    const button = "inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-gray-600 dark:hover:text-white focus:outline-none focus-visible:outline-2 focus-visible:outline-blue-500 dark:focus-visible:outline-blue-400";
    return (
        <div role="group" aria-label="Cards" className={`flex items-center ${vertical ? "flex-col" : ""}`}>
            <button type="button" aria-label="Previous card" className={button} onClick={onPrev}>
                <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
            <span className="min-w-12 text-center text-xs font-medium whitespace-nowrap text-gray-700 tabular-nums dark:text-gray-200">
                <span className="sr-only">Card </span>
                {`${modalIndex + 1} of ${allCardsLength}`}
            </span>
            <button type="button" aria-label="Next card" className={button} onClick={onNext}>
                <ChevronRight className="size-5" aria-hidden="true" />
            </button>
        </div>
    );
}

export function ArtworkModalSidebarHeader({
    previewCardData,
    showCardbackLibrary,
    setPreviewCardData,
    setShowCardbackLibrary,
    displayName,
    isUploadLibraryItem,
    isEditingName,
    editedName,
    setEditedName,
    setIsEditingName,
    onSaveName,
    modalIndex,
    allCardsLength,
    onClose,
    activeTab,
    artSource,
    setArtSource,
    hasUploadLibraryItems,
    cardGame,
    onPrev,
    onNext,
}: Omit<
    ArtworkModalHeaderProps,
    | "setActiveTab"
    | "selectedFace"
    | "onFaceTabChange"
    | "tabLabels"
    | "canGoPrev"
    | "canGoNext"
>) {
    return (
        <div className="landscape-sidebar-header border-b border-gray-200 dark:border-gray-600 max-lg:portrait:hidden">
            <button
                type="button"
                aria-label="Close"
                onClick={onClose}
                className="p-2 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors lg:order-last"
            >
                <X className="w-5 h-5" />
            </button>
            <div className="landscape-sidebar-row">
                {(previewCardData || showCardbackLibrary) && (
                    <Button
                        size="sm"
                        aria-label={previewCardData ? "Back" : "Back to the artwork"}
                        onClick={() =>
                            previewCardData
                                ? setPreviewCardData(null)
                                : setShowCardbackLibrary(false)
                        }
                        className="max-lg:landscape:w-full"
                    >
                        <ArrowLeft className="size-5" />
                    </Button>
                )}
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white hidden lg:flex items-center gap-2">
                    {showCardbackLibrary ? (
                        "Choose Cardback"
                    ) : isEditingName ? (
                        <>
                            <span>Select Artwork for</span>
                            <input
                                type="text"
                                value={editedName}
                                onChange={(e) => setEditedName(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                        onSaveName();
                                    } else if (e.key === "Escape") {
                                        e.stopPropagation(); // the modal stays open
                                        setIsEditingName(false);
                                    }
                                }}
                                className="px-2 py-1 text-lg font-semibold border rounded bg-white dark:bg-gray-800 dark:border-gray-600"
                                autoFocus
                            />
                            <button
                                onClick={onSaveName}
                                className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded"
                                title="Save name"
                            >
                                <Check className="w-4 h-4 text-green-600" />
                            </button>
                        </>
                    ) : (
                        <>
                            {`Select Artwork for ${displayName}`}
                            {isUploadLibraryItem && (
                                <button
                                    onClick={() => {
                                        setEditedName(displayName || "");
                                        setIsEditingName(true);
                                    }}
                                    className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded"
                                    title="Edit card name"
                                >
                                    <Pencil className="w-4 h-4 text-gray-500" />
                                </button>
                            )}
                            {modalIndex !== null && allCardsLength > 1 && (
                                <span className="h-10 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 whitespace-nowrap text-xs flex items-center overflow-hidden">
                                    <span className="h-full flex items-center px-2 text-gray-900 dark:text-white">
                                        {modalIndex + 1}
                                    </span>
                                    <span className="w-px h-full bg-gray-300 dark:bg-gray-500" />
                                    <span className="h-full flex items-center px-2 text-gray-500 dark:text-gray-300 bg-gray-50 dark:bg-gray-600">
                                        {allCardsLength}
                                    </span>
                                </span>
                            )}
                        </>
                    )}
                </h3>
            </div>
            {/* On phones in landscape the header is this column */}
            <div className="hidden max-lg:landscape:flex">
                <ArtworkModalCardNav modalIndex={modalIndex} allCardsLength={allCardsLength} onPrev={onPrev} onNext={onNext} vertical />
            </div>
            <div className="landscape-spacer" />
            {activeTab === "artwork" && !showCardbackLibrary && (
                <div className="hidden max-lg:landscape:block">
                    <ArtSourceToggle
                        value={artSource}
                        onChange={setArtSource}
                        showUploadLibrary={hasUploadLibraryItems}
                        game={cardGame}
                        vertical
                        reversed
                    />
                </div>
            )}
        </div>
    );
}

export function ArtworkModalTabBars({
    activeTab,
    setActiveTab,
    selectedFace,
    onFaceTabChange,
    tabLabels,
    showCardbackLibrary,
    setShowCardbackLibrary,
    onClose,
    modalIndex,
    allCardsLength,
    onPrev,
    onNext,
}: Pick<
    ArtworkModalHeaderProps,
    | "activeTab"
    | "setActiveTab"
    | "selectedFace"
    | "onFaceTabChange"
    | "tabLabels"
    | "showCardbackLibrary"
    | "setShowCardbackLibrary"
    | "onClose"
    | "modalIndex"
    | "allCardsLength"
    | "onPrev"
    | "onNext"
>) {
    if (showCardbackLibrary) {
        // Other layouts have this in the modal's header
        return (
            <div className="hidden max-lg:portrait:flex shrink-0 items-center gap-1 border-b border-gray-200 bg-white px-1 pt-1 dark:border-gray-600 dark:bg-gray-700">
                <button
                    type="button"
                    aria-label="Back to the artwork"
                    onClick={() => setShowCardbackLibrary(false)}
                    className="inline-flex size-11 items-center justify-center text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                >
                    <ArrowLeft className="w-5 h-5" />
                </button>
                <h3 className="flex-1 truncate text-lg font-semibold text-gray-900 dark:text-white">Choose Cardback</h3>
                <button
                    type="button"
                    aria-label="Close"
                    onClick={onClose}
                    className="inline-flex size-11 items-center justify-center text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                >
                    <X className="w-5 h-5" />
                </button>
            </div>
        );
    }
    return (
        <div className="hidden lg:block max-lg:portrait:block">
            <div className="flex items-start justify-between">
                <div className="flex-1 overflow-hidden">
                    <TabBar
                        tabs={[
                            { id: "front" as const, label: tabLabels.front },
                            { id: "back" as const, label: tabLabels.back },
                        ]}
                        activeTab={selectedFace}
                        onTabChange={(face) =>
                            onFaceTabChange(face as "front" | "back")
                        }
                        variant="primary"
                    />
                </div>
                <div className="lg:hidden flex shrink-0 items-center gap-1 self-stretch border-b border-gray-200 bg-white px-1 pt-1 dark:border-gray-600 dark:bg-gray-700">
                    <ArtworkModalCardNav modalIndex={modalIndex} allCardsLength={allCardsLength} onPrev={onPrev} onNext={onNext} />
                    <button
                        type="button"
                        aria-label="Close"
                        onClick={onClose}
                        className="inline-flex size-11 items-center justify-center text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors max-lg:landscape:order-first"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>
            </div>
            <TabBar
                tabs={[
                    {
                        id: "artwork" as const,
                        label: "Artwork",
                        icon: <Image className="w-5 h-5" />,
                    },
                    {
                        id: "settings" as const,
                        label: "Settings",
                        icon: <Settings className="w-5 h-5" />,
                    },
                ]}
                activeTab={activeTab}
                onTabChange={(tab) => setActiveTab(tab as "artwork" | "settings")}
                variant="secondary"
            />
        </div>
    );
}
