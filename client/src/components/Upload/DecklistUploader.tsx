import { neutralButtonClass } from "@/components/common/buttonStyles";
import { ModalBox } from "@/components/common/ModalBox";
import { useEffect, useId, useRef, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { Button, Modal, ModalBody, ModalHeader, Textarea } from "flowbite-react";
import { Search, Sparkles } from "lucide-react";
import { toIntent } from "@/helpers/importParsers";
import { gameModule, games, ownerOfPicture } from "@/games/registry";
import { gamesInProject, projectGameOf } from "@/games/legacy";
import { artTabOf } from "@/games/artTabs";
import { changeGame } from "@/games/changeGame";
import { useArtTabInUse } from "@/games/pictureSource";
import type { ImportIntent } from "@/helpers/importParsers";
import { addRemoteImage } from "@/helpers/dbUtils";
import { db } from "@/db";
import { useCardsStore, useSettingsStore, useProjectStore } from "@/store";
import { useLoadingStore } from "@/store/loading";
// Not from the folder's index, which would pull the artwork modal into this chunk
import { AdvancedSearch } from "../ArtworkModal/AdvancedSearch";
import { handleAutoImportTokens } from "@/helpers/tokenImportHelper";
import { useToastStore } from "@/store/toast";
import { useCardImport, type ImportReport } from "@/hooks/useCardImport";
import { DecklistFormatHelp } from "./DecklistFormatHelp";
import { showImportSummary } from "./importSummary";
import { readPaste } from "./readLink";
import { listOf } from "./listOf";
import { unreachedStrings } from "./strings";
import { PrintingPreferencesFields } from "./PrintingPreferencesFields";
import { CardSizeControl } from "../CardSize/CardSizeControl";
import { cardSizeStrings } from "../CardSize/strings";
import { GameList } from "../Games/GameList";
import { GameChangeNotice } from "../Games/GameChangeNotice";
import { GameNotices } from "../Games/GameNotices";
import { PictureFailures } from "../Games/PictureFailures";
import { PictureSourceHeading } from "../Games/PictureSourceMenu";
import { addCardsStrings } from "../Games/strings";
import { useCanFetch } from "../Games/useCanFetch";

type Props = {
    mobile?: boolean;
    cardCount: number;
    onUploadComplete?: () => void;
};

export function DecklistUploader({ mobile, cardCount, onUploadComplete }: Props) {
    const [deckText, setDeckText] = useState("");
    /** Message shown when the text in the box gave no cards */
    const [boxProblem, setBoxProblem] = useState<string | null>(null);
    const [isReadingLink, setIsReadingLink] = useState(false);
    /** The text of the box when the running import ends; null leaves it unchanged */
    const boxAfterImport = useRef<(report: ImportReport) => string | null>(() => "");
    const box = useRef<HTMLTextAreaElement>(null);
    const fetchButton = useRef<HTMLButtonElement>(null);
    const pressedByKeyboard = useRef(false);
    /** The box holds lines that an import left out, for the user to correct */
    const holdsLeftOut = useRef(false);
    const tokenFetchController = useRef<AbortController | null>(null);
    const ids = useId();
    const gameButtonId = `${ids}-game`;
    const gameLabelId = `${ids}-game-label`;
    const cardSizeMenuId = `${ids}-card-size`;
    const boxProblemId = `${ids}-box-problem`;

    const setLoadingTask = useLoadingStore((state) => state.setLoadingTask);
    const projectGame = useSettingsStore((s) => projectGameOf(s));
    const game = gameModule(projectGame);
    const { capabilities } = game;
    const hasCardSearch = !!game.list && !!game.catalogue;
    const canFetch = useCanFetch(projectGame);
    const preferredArtSource = useArtTabInUse(projectGame);
    const clearAllCardsAndImages = useCardsStore((state) => state.clearAllCardsAndImages);
    const { processCards, cancel: cancelCardFetch } = useCardImport({
        onComplete: (report) => {
            const text = boxAfterImport.current(report);
            if (text !== null) setDeckText(text);
            onUploadComplete?.();
        }
    });

    const [showClearConfirmModal, setShowClearConfirmModal] = useState(false);
    const [showNoTokensModal, setShowNoTokensModal] = useState(false);
    const [isAdvancedSearchOpen, setIsAdvancedSearchOpen] = useState(false);

    const currentProjectId = useProjectStore((state) => state.currentProjectId);
    const frontCardCount = useLiveQuery(async () => {
        if (!currentProjectId) return 0;
        return db.cards.where('projectId').equals(currentProjectId).filter((c) => !c.linkedFrontId).count();
    }, [currentProjectId]);
    // Tokens are offered for the project's game and for the games of its cards
    const cardsHaveTokens = useLiveQuery(async () => {
        if (!currentProjectId) return false;
        const cards = await db.cards.where('projectId').equals(currentProjectId).toArray();
        return gamesInProject(game.id, cards).some((id) => gameModule(id).capabilities.tokens);
    }, [currentProjectId, game.id], false);
    const hasTokensToFetch = useLiveQuery(async () => {
        if (!currentProjectId) return false;
        const cards = await db.cards
            .where('projectId').equals(currentProjectId)
            .filter(c => !!c.needs_token)
            .toArray();
        return cards.length > 0;
    }, [currentProjectId]);

    const handleSubmit = async () => {
        const text = deckText.trim();
        if (!text || isReadingLink) return;

        setBoxProblem(null);
        let isAsked = false;
        const reading = await readPaste(text, game, () => {
            isAsked = true;
            setIsReadingLink(true);
            setLoadingTask("Fetching cards");
        });
        if (isAsked) {
            setIsReadingLink(false);
            setLoadingTask(null);
        }
        if ("problem" in reading) {
            setBoxProblem(reading.problem);
            return;
        }

        const { lines, leftOut } = reading;
        const intents = lines.map(toIntent).map(i => ({
            ...i,
            sourcePreference: i.sourcePreference || preferredArtSource
        }));

        if (!intents.length) {
            showImportSummary(leftOut, []);
            return;
        }
        const isWhole = ({ unreached }: ImportReport) => unreached?.lines.size === lines.length;
        // Lines whose catalogue could not be reached stay for another try; the whole text when none was answered
        boxAfterImport.current = (report) => {
            if (isWhole(report)) return null;
            const { unreached } = report;
            const waiting = unreached ? listOf(lines.filter((line) => unreached.lines.has(line)), lines) : "";
            return [...leftOut, ...(waiting ? [waiting] : [])].join("\n");
        };
        onUploadComplete?.();
        const report = await processCards(intents, { handBack: true });
        if (!report) return;
        holdsLeftOut.current = leftOut.length > 0 || !!report.unreached;
        showImportSummary(leftOut, report.corrected, report.printingsNotFound, report);
        if (report.unreached) {
            const problem = unreachedStrings.inBox(report.unreached.message, isWhole(report));
            setBoxProblem(problem);
            // On mobile the box is on another tab by now
            if (mobile) useToastStore.getState().showErrorToast(problem);
        }
    };

    /**
     * An import empties the box and disables the button, which loses keyboard focus:
     * the effect below moves it to the box.
     */
    const handleFetch = async (event: MouseEvent) => {
        // Not on mobile, where focusing the box opens the on-screen keyboard
        pressedByKeyboard.current = event.detail === 0 && !mobile;
        await handleSubmit();
    };

    // On every render: the box is emptied some time after the import has ended
    useEffect(() => {
        const button = fetchButton.current;
        if (!pressedByKeyboard.current || !button?.disabled || deckText.trim()) return;
        pressedByKeyboard.current = false;
        const focused = document.activeElement;
        // Only when the user has not moved elsewhere
        if (!focused || focused === document.body || focused === button) box.current?.focus();
    });

    const handleAddCard = async (cardName: string, mpcImageUrl?: string, specificPrint?: { set: string; number: string; ref?: string }) => {
        // A card added from the search must not clear lines the user still has to correct
        boxAfterImport.current = () => (holdsLeftOut.current ? null : "");

        // The picture is known: no catalogue lookup
        if (mpcImageUrl) {
            onUploadComplete?.();

            // "Forest (Ukiyo)" -> "Forest"
            const baseNameMatch = cardName.match(/^([^(]+)/);
            const baseName = baseNameMatch ? baseNameMatch[1].trim() : cardName;

            const imageId = await addRemoteImage([mpcImageUrl], 1, ownerOfPicture(mpcImageUrl)?.source ?? game.sources[1]?.id ?? "");

            const intent: ImportIntent = {
                name: baseName,
                quantity: 1,
                localImageId: imageId,
                isToken: false,
                sourcePreference: 'manual'
            };

            await processCards([intent]);
            useSettingsStore.getState().setSortBy("manual");
            return;
        }

        const intent: ImportIntent = {
            name: cardName,
            quantity: 1,
            set: specificPrint?.set,
            number: specificPrint?.number,
            isToken: false,
            sourcePreference: artTabOf(projectGame, game.sources[0]?.id),
            // Where cards share names and versions share numbers, only the catalogue's own id is unique
            ...(game.catalogue?.sharedNames === "ask" ? {
                line: { raw: cardName, asked: cardName, quantity: 1, name: cardName, ...specificPrint },
            } : {}),
        };

        await processCards([intent]);
    };

    const handleAddTokens = async (silent: boolean = false) => {
        if (tokenFetchController.current) {
            tokenFetchController.current.abort();
        }
        tokenFetchController.current = new AbortController();

        try {
            await handleAutoImportTokens({
                silent,
                signal: tokenFetchController.current.signal,
                onComplete: () => {
                    onUploadComplete?.();
                },
                onNoTokens: () => {
                    if (!silent) {
                        setShowNoTokensModal(true);
                    }
                }
            });
        } catch (err: unknown) {
            if (err instanceof Error && err.name !== "AbortError") {
                useToastStore.getState().showErrorToast(err.message || "Something went wrong while fetching tokens.");
            }
        } finally {
            tokenFetchController.current = null;
        }
    };

    const handleClear = async () => {
        const count = await db.cards.count();
        if (count === 0) {
            await confirmClear();
            setShowClearConfirmModal(false);
        } else {
            setShowClearConfirmModal(true);
        }
    };

    const confirmClear = async () => {
        setLoadingTask("Clearing Images");

        cancelCardFetch();

        if (tokenFetchController.current) {
            tokenFetchController.current.abort();
            tokenFetchController.current = null;
        }

        try {
            await clearAllCardsAndImages();
        } catch (err: unknown) {
            if (err instanceof Error) {
                useToastStore.getState().showErrorToast(err.message || "Failed to clear images.");
            } else {
                useToastStore.getState().showErrorToast("An unknown error occurred while clearing images.");
            }
        } finally {
            setLoadingTask(null);
            setShowClearConfirmModal(false);
        }
    };

    return (
        <div className={`space-y-4 ${mobile ? 'landscape:flex landscape:flex-col landscape:h-full landscape:space-y-0 landscape:gap-4' : ''}`}>
            <div className="space-y-3">
                <div>
                    <label id={gameLabelId} htmlFor={gameButtonId} className="block font-medium dark:text-white">{cardSizeStrings.game}</label>
                    <GameList
                        id={gameButtonId}
                        labelId={gameLabelId}
                        value={projectGame}
                        valueName={game.name}
                        games={games()}
                        onChange={(next) => {
                            setBoxProblem(null);
                            void changeGame(next);
                        }}
                    />
                </div>
                <GameChangeNotice
                    cardCount={frontCardCount}
                    focusAfterKeep={() => document.getElementById(cardSizeMenuId)?.focus()}
                    focusAfterClose={() => document.getElementById(gameButtonId)?.focus()}
                />
                <CardSizeControl presetId={cardSizeMenuId} />
            </div>

            {hasCardSearch && game.list ? (
                <div className={`space-y-1 ${mobile ? 'landscape:flex-1 landscape:flex landscape:flex-col' : ''}`}>
                    <PictureSourceHeading game={projectGame}>
                        <h6 className="font-medium dark:text-white">{addCardsStrings.heading}</h6>
                    </PictureSourceHeading>
                    <GameNotices game={game} />
                    <PictureFailures />

                    <Textarea
                        ref={box}
                        aria-label="Decklist"
                        className={`h-52 ${mobile ? 'landscape:flex-1 landscape:[&::-webkit-scrollbar]:hidden landscape:[-ms-overflow-style:none] landscape:[scrollbar-width:none]' : ''} resize-none text-base p-3`}
                        placeholder={game.list.placeholder || addCardsStrings.placeholder}
                        value={deckText}
                        aria-invalid={boxProblem ? true : undefined}
                        aria-describedby={boxProblem ? boxProblemId : undefined}
                        onChange={(e) => {
                            setDeckText(e.target.value);
                            setBoxProblem(null);
                            if (!e.target.value.trim()) holdsLeftOut.current = false;
                        }}
                        onKeyDown={(e) => {
                            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && deckText.trim() && canFetch) {
                                e.preventDefault();
                                handleSubmit();
                            }
                        }}
                    />
                    {boxProblem && (
                        <p id={boxProblemId} role="alert" className="text-sm text-red-600 dark:text-red-400">{boxProblem}</p>
                    )}
                    {game.list.formats.length > 0 && (
                        <DecklistFormatHelp formats={game.list.formats} languageHelp={capabilities.languageHelp} />
                    )}
                </div>
            ) : (
                <div className="space-y-1">
                    <h6 className="font-medium dark:text-white">{addCardsStrings.heading}</h6>
                    <PictureFailures />
                    <p className="text-sm text-gray-600 dark:text-gray-300">{addCardsStrings.noSearch}</p>
                </div>
            )}

            {hasCardSearch && capabilities.printingOptions.length > 0 && (
                <PrintingPreferencesFields options={capabilities.printingOptions} mobile={mobile} />
            )}

            <div className="flex flex-col gap-3">
                {hasCardSearch && (
                    <Button color="blue" size="lg" ref={fetchButton} onClick={handleFetch} disabled={!deckText.trim() || !canFetch || isReadingLink}>
                        Fetch Cards
                    </Button>
                )}
                <Button
                    color="red"
                    outline
                    size="lg"
                    onClick={handleClear}
                    disabled={cardCount === 0}
                >
                    Clear Cards
                </Button>
                {game.catalogue?.search && (
                    <Button
                        color="light"
                        className={neutralButtonClass}
                        size="lg"
                        onClick={() => setIsAdvancedSearchOpen(true)}
                        disabled={!canFetch}
                    >
                        <Search className="w-5 h-5 mr-2" />
                        Advanced Search
                    </Button>
                )}
                {(capabilities.tokens || cardsHaveTokens) && (
                    <Button
                        color="light"
                        className={neutralButtonClass}
                        size="lg"
                        onClick={() => handleAddTokens()}
                        disabled={!hasTokensToFetch}
                    >
                        <Sparkles className="w-5 h-5 mr-2" />
                        Add Associated Tokens
                    </Button>
                )}
            </div>

            {isAdvancedSearchOpen && game.catalogue?.search && (
                <AdvancedSearch
                    isOpen={isAdvancedSearchOpen}
                    onClose={() => setIsAdvancedSearchOpen(false)}
                    onSelectCard={handleAddCard}
                    keepOpenOnAdd={true}
                    initialSource={preferredArtSource}
                />
            )}

            <Modal
                show={showNoTokensModal}
                onClose={() => setShowNoTokensModal(false)}
                size="md"
                dismissible
            >
                <ModalHeader>No Tokens Found</ModalHeader>
                <ModalBody>
                    <p className="text-base text-gray-500 dark:text-gray-300">
                        No new tokens were found. Either your cards don&apos;t have associated tokens, or all tokens are already in your collection.
                    </p>
                    <div className="flex justify-end mt-4">
                        <Button
                            color="gray"
                            onClick={() => setShowNoTokensModal(false)}
                        >
                            OK
                        </Button>
                    </div>
                </ModalBody>
            </Modal>

            {showClearConfirmModal && createPortal(
                <div className="fixed inset-0 z-100 bg-gray-900/50 flex items-center justify-center">
                    <ModalBox label="Confirm Clear Cards" onClose={() => setShowClearConfirmModal(false)} className="bg-white dark:bg-gray-800 p-6 rounded shadow-md w-96 text-center">
                        <div className="mb-4 text-lg font-semibold text-gray-800 dark:text-white">
                            Confirm Clear Cards
                        </div>
                        <div className="mb-5 text-lg font-normal text-gray-500 dark:text-gray-400">
                            Are you sure you want to clear all cards? This action cannot be
                            undone.
                        </div>
                        <div className="flex justify-center gap-4">
                            <Button
                                color="failure"
                                className="bg-red-600 hover:bg-red-700 text-white"
                                onClick={confirmClear}
                            >
                                Yes, I'm sure
                            </Button>
                            <Button
                                color="gray"
                                onClick={() => setShowClearConfirmModal(false)}
                            >
                                No, cancel
                            </Button>
                        </div>
                    </ModalBox>
                </div>,
                document.body
            )}
        </div>
    );
}
