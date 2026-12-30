import { useEffect, useRef } from "react";
import { useUndoRedoStore } from "../store/undoRedo";
import { useSelectionStore } from "../store/selection";
import { undoableDeleteCardsBatch, undoableDuplicateCardsBatch } from "../helpers/undoableActions";
import { useKeyboardShortcutsStore } from "../store/keyboardShortcuts";
import { useToastStore } from "../store/toast";
import { db } from "../db";

/** Copies the cards to the clipboard as a decklist ("2x Name (set) number"). Returns the number of cards copied. */
async function copySelectedCardNames(uuids: string[]): Promise<number> {
    if (uuids.length === 0) return 0;

    try {
        const cards = await db.cards.bulkGet(uuids);
        const validCards = cards.filter((c): c is NonNullable<typeof c> => c != null);

        // Default card backs are left out; custom backs are kept
        const cardsToExport = validCards.filter(c => !c.usesDefaultCardback);

        if (cardsToExport.length === 0) return 0;

        const cardGroups = new Map<string, { name: string; set?: string; number?: string; count: number }>();
        for (const card of cardsToExport) {
            const name = card.name || 'Unknown';
            const set = card.set?.toLowerCase();
            const number = card.number;
            const key = `${name}|${set || ''}|${number || ''}`;

            const existing = cardGroups.get(key);
            if (existing) {
                existing.count++;
            } else {
                cardGroups.set(key, { name, set, number, count: 1 });
            }
        }

        const lines: string[] = [];
        for (const group of cardGroups.values()) {
            let line = `${group.count}x ${group.name}`;
            if (group.set && group.number) {
                line += ` (${group.set}) ${group.number}`;
            } else if (group.set) {
                line += ` (${group.set})`;
            } else if (group.number) {
                line += ` ${group.number}`;
            }
            lines.push(line);
        }

        const text = lines.join('\n');
        await navigator.clipboard.writeText(text);

        const cardCount = cardsToExport.length;
        useToastStore.getState().showCopyToast(`Copied ${cardCount} card${cardCount !== 1 ? 's' : ''}`);

        return cardCount;
    } catch (err) {
        console.error('Failed to copy card names to clipboard:', err);
        return 0;
    }
}
export function usePageViewHotkeys(allCardUuids: string[], active: boolean = true) {
    const uuidsRef = useRef(allCardUuids);

    useEffect(() => {
        uuidsRef.current = allCardUuids;
    }, [allCardUuids]);

    useEffect(() => {
        if (!active) return;

        const handleKeyDown = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement;
            if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable) {
                return;
            }
            if (e.key === "Escape") {
                const { selectedCards, clearSelection } = useSelectionStore.getState();
                if (selectedCards.size > 0) {
                    e.preventDefault();
                    clearSelection();
                }
                return;
            }

            if (e.key.toLowerCase() === "f" && !e.metaKey && !e.ctrlKey) {
                const { selectedCards, toggleFlip } = useSelectionStore.getState();
                if (selectedCards.size > 0) {
                    e.preventDefault();
                    // toggleFlip flips the whole selection when given one of its cards
                    const firstUuid = selectedCards.values().next().value;
                    if (firstUuid) {
                        toggleFlip(firstUuid);
                    }
                }
                return;
            }

            const isMac = navigator.platform.toUpperCase().includes('MAC');
            const modifierActive = isMac ? e.metaKey : e.ctrlKey;

            if (modifierActive) {
                switch (e.key.toLowerCase()) {
                    case "z":
                        if (e.shiftKey) {
                            e.preventDefault();
                            void useUndoRedoStore.getState().redo();
                        } else {
                            e.preventDefault();
                            void useUndoRedoStore.getState().undo();
                        }
                        break;
                    case "a":
                        e.preventDefault();
                        useSelectionStore.getState().selectAll(uuidsRef.current);
                        break;
                    case "d": {
                        e.preventDefault();
                        const { selectedCards: cardsTodup } = useSelectionStore.getState();
                        if (cardsTodup.size > 0) {
                            void undoableDuplicateCardsBatch(Array.from(cardsTodup));
                        }
                        break;
                    }
                    case "c": {
                        e.preventDefault();
                        const { selectedCards: cardsToCopy } = useSelectionStore.getState();
                        if (cardsToCopy.size > 0) {
                            void copySelectedCardNames(Array.from(cardsToCopy));
                        }
                        break;
                    }
                    case "x": {
                        e.preventDefault();
                        const { selectedCards: cardsToCut, clearSelection: clearForCut } = useSelectionStore.getState();
                        if (cardsToCut.size > 0) {
                            const uuidsArray = Array.from(cardsToCut);
                            void copySelectedCardNames(uuidsArray).then(() => {
                                void undoableDeleteCardsBatch(uuidsArray);
                                clearForCut();
                            });
                        }
                        break;
                    }
                }

                if (e.key === "/" || e.key === "\\") {
                    e.preventDefault();
                    useKeyboardShortcutsStore.getState().openModal();
                }
            }

            if (e.key === "Delete" && modifierActive) {
                e.preventDefault();
                const { selectedCards: cardsToDelete, clearSelection } = useSelectionStore.getState();
                if (cardsToDelete.size > 0) {
                    void undoableDeleteCardsBatch(Array.from(cardsToDelete));
                    clearSelection();
                }
            }
        };

        document.addEventListener("keydown", handleKeyDown);

        return () => {
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [active]);
}

