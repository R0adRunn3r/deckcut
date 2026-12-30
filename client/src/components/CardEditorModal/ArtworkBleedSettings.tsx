import { Button } from "flowbite-react";
import { useLayoutEffect, useState, useRef, useCallback } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useArtworkModalStore } from "@/store/artworkModal";
import { useCardEditorModalStore } from "@/store/cardEditorModal";
import { useSettingsStore } from "@/store/settings";
import { useSelectionStore } from "@/store/selection";
import { undoableUpdateCardBleedFill, undoableUpdateCardBleedSettings } from "@/helpers/undoableActions";
import { BleedModeControl } from "./BleedModeControl";
import { getHasBuiltInBleed } from "@/helpers/imageSpecs";
import { db } from "@/db";
import { Palette } from "lucide-react";
import { CardBleedFill } from "@/components/BleedFill/CardBleedFill";
import { bleedStrings } from "@/components/BleedFill/strings";
import { Callout } from "@/components/TwoSided/common/ui";
import { focusRing, hintClass, labelClass } from "@/components/TwoSided/common/styles";

const NO_SELECTION = new Set<string>();
const S = bleedStrings.cardSettings;

function CheckRow({ id, checked, onChange, label, hint }: {
    id: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
    label: string;
    hint: string;
}) {
    return (
        <div className="flex items-start gap-2.5">
            <input
                id={id}
                type="checkbox"
                checked={checked}
                onChange={(e) => onChange(e.target.checked)}
                aria-describedby={`${id}-hint`}
                className={`mt-0.5 size-4 shrink-0 cursor-pointer rounded border-gray-400 text-blue-600 accent-blue-600 dark:border-gray-400 dark:bg-gray-700 ${focusRing}`}
            />
            <div className="min-w-0">
                <label htmlFor={id} className="block cursor-pointer text-sm font-medium text-gray-900 dark:text-white">{label}</label>
                <p id={`${id}-hint`} className={`mt-0.5 ${hintClass}`}>{hint}</p>
            </div>
        </div>
    );
}

interface ArtworkBleedSettingsProps {
    selectedFace: 'front' | 'back';
}

export function ArtworkBleedSettings({ selectedFace }: ArtworkBleedSettingsProps) {
    const modalCard = useArtworkModalStore((state) => state.card);
    const closeModal = useArtworkModalStore((state) => state.closeModal);

    const linkedBackCard = useLiveQuery(
        () => (modalCard?.linkedBackId ? db.cards.get(modalCard.linkedBackId) : undefined),
        [modalCard?.linkedBackId]
    );

    const activeCard = selectedFace === 'back' && linkedBackCard ? linkedBackCard : modalCard;

    // The modal's copy of the card dates from when it opened; the bleed type needs the stored one
    const storedFront = useLiveQuery(
        () => (modalCard?.uuid ? db.cards.get(modalCard.uuid) : undefined),
        [modalCard?.uuid]
    );
    const liveFront = storedFront && storedFront.uuid === modalCard?.uuid ? storedFront : modalCard;
    const fillCard = selectedFace === 'back' && linkedBackCard ? linkedBackCard : liveFront;

    const activeImage = useLiveQuery(
        () => (activeCard?.imageId ? db.images.get(activeCard.imageId) : undefined),
        [activeCard?.imageId]
    );

    const globalBleedWidth = useSettingsStore((state) => state.bleedEdgeWidth);

    const [sameAsFront, setSameAsFront] = useState(true);
    const globalSourceAmount = useSettingsStore((state) => state.withBleedSourceAmount);
    const [hasBleedBuiltIn, setHasBleedBuiltIn] = useState<boolean>(false);
    const [sourceMode, setSourceMode] = useState<'default' | 'manual'>('default');
    const [providedBleedAmount, setProvidedBleedAmount] = useState<number>(3.175);
    const [targetMode, setTargetMode] = useState<'default' | 'manual' | 'none'>('default');
    const [manualTargetAmount, setManualTargetAmount] = useState<number>(3.175);

    const userEditedRef = useRef(false);
    const lastCardUuidRef = useRef<string | null>(null);
    const lastBackCardImageIdRef = useRef<string | null>(null);

    // Layout effects, here and for saving: a click on controls that have just been drawn must find them
    // already set to the card, and must be the change that is saved
    useLayoutEffect(() => {
        if (activeCard) {
            userEditedRef.current = false;
            setHasBleedBuiltIn(getHasBuiltInBleed(activeCard) ?? false);
            if (activeCard.existingBleedMm !== undefined) {
                setSourceMode('manual');
                setProvidedBleedAmount(activeCard.existingBleedMm);
            } else {
                setSourceMode('default');
                setProvidedBleedAmount(globalSourceAmount);
            }
            if (activeCard.bleedMode === 'none') {
                setTargetMode('none');
            } else if (activeCard.generateBleedMm !== undefined) {
                setTargetMode('manual');
                setManualTargetAmount(activeCard.generateBleedMm);
            } else {
                setTargetMode('default');
                setManualTargetAmount(globalBleedWidth);
            }
            const cardChanged = lastCardUuidRef.current !== modalCard?.uuid;
            const backCardChanged = lastBackCardImageIdRef.current !== linkedBackCard?.imageId;
            
            lastCardUuidRef.current = modalCard?.uuid ?? null;
            lastBackCardImageIdRef.current = linkedBackCard?.imageId ?? null;
            
            if ((cardChanged || backCardChanged) && selectedFace === 'back' && modalCard && linkedBackCard) {
                const settingsMatch =
                    modalCard.bleedMode === linkedBackCard.bleedMode &&
                    modalCard.generateBleedMm === linkedBackCard.generateBleedMm &&
                    modalCard.bleedFill === linkedBackCard.bleedFill &&
                    modalCard.bleedFillColor === linkedBackCard.bleedFillColor;
                setSameAsFront(settingsMatch);
            }
        }
    }, [activeCard, globalBleedWidth, globalSourceAmount, selectedFace, modalCard, linkedBackCard]);

    const isBackTab = selectedFace === 'back';
    const hasLinkedBack = !!linkedBackCard;
    const selectedCards: Set<string> = useSelectionStore((state) => state.selectedCards) ?? NO_SELECTION;
    const fillTargets = activeCard
        ? (!isBackTab && selectedCards.size > 1 && modalCard && selectedCards.has(modalCard.uuid) ? Array.from(selectedCards) : [activeCard.uuid])
        : [];

    const editSameAsFront = useCallback((v: boolean) => { userEditedRef.current = true; setSameAsFront(v); }, []);
    const editHasBleedBuiltIn = useCallback((v: boolean) => { userEditedRef.current = true; setHasBleedBuiltIn(v); }, []);
    const editSourceMode = useCallback((v: 'default' | 'manual') => { userEditedRef.current = true; setSourceMode(v); }, []);
    const editProvidedBleedAmount = useCallback((v: number) => { userEditedRef.current = true; setProvidedBleedAmount(v); }, []);
    const editTargetMode = useCallback((v: 'default' | 'manual' | 'none') => { userEditedRef.current = true; setTargetMode(v); }, []);
    const editManualTargetAmount = useCallback((v: number) => { userEditedRef.current = true; setManualTargetAmount(v); }, []);

    useLayoutEffect(() => {
        if (!userEditedRef.current) return;
        userEditedRef.current = false;

        const persistSettings = async () => {
            if (!activeCard) return;

            let bleedMode: 'generate' | 'none' | undefined;
            let existingBleedMm: number | undefined;
            let generateBleedMm: number | undefined;

            if (isBackTab && sameAsFront && modalCard) {
                await undoableUpdateCardBleedSettings(
                    [activeCard.uuid],
                    {
                        hasBuiltInBleed: getHasBuiltInBleed(activeCard), // a property of the back's own image, as is existingBleedMm
                        bleedMode: modalCard.bleedMode,
                        existingBleedMm: activeCard.existingBleedMm,
                        generateBleedMm: modalCard.generateBleedMm
                    }
                );
                await undoableUpdateCardBleedFill([activeCard.uuid], {
                    bleedFill: liveFront?.bleedFill ?? null,
                    bleedFillColor: liveFront?.bleedFillColor ?? null,
                });
                return;
            }

            if (hasBleedBuiltIn) {
                existingBleedMm = sourceMode === 'manual' ? providedBleedAmount : undefined;
            } else {
                existingBleedMm = undefined;
            }

            if (targetMode === 'none') {
                bleedMode = 'none';
                generateBleedMm = undefined;
            } else if (targetMode === 'manual') {
                bleedMode = 'generate';
                generateBleedMm = manualTargetAmount;
            } else {
                bleedMode = undefined;
                generateBleedMm = undefined;
            }

            const selectedCards = useSelectionStore.getState().selectedCards;
            const cardUuids = !isBackTab && selectedCards.size > 1 && modalCard && selectedCards.has(modalCard.uuid)
                ? Array.from(selectedCards)
                : [activeCard.uuid];

            await undoableUpdateCardBleedSettings(
                cardUuids,
                {
                    hasBuiltInBleed: hasBleedBuiltIn,
                    bleedMode,
                    existingBleedMm,
                    generateBleedMm
                }
            );
        };

        void persistSettings();
    }, [hasBleedBuiltIn, sourceMode, providedBleedAmount, targetMode, manualTargetAmount, sameAsFront, isBackTab, activeCard, modalCard, liveFront]);

    if (isBackTab && !hasLinkedBack) {
        return (
            <div className="p-4 px-4 sm:px-16">
                <Callout tone="info" title={S.noBackTitle}>
                    <p>{S.noBackBody}</p>
                </Callout>
            </div>
        );
    }

    return (
        <div className="flex flex-col h-full bg-white dark:bg-gray-700 max-h-full overflow-hidden">
            <div className="flex-1 overflow-y-auto p-4 px-4 sm:px-16 space-y-6 min-h-0">
                {selectedFace === 'back' && linkedBackCard && (
                    <CheckRow id="same-as-front" checked={sameAsFront} onChange={editSameAsFront} label={S.sameAsFront} hint={S.sameAsFrontHint} />
                )}
                {(selectedFace === 'front' || !sameAsFront) && (
                    <div className="space-y-6">
                        <div>
                            <h3 className="text-base font-semibold text-gray-900 dark:text-white">{S.heading}</h3>
                            <p className={`mt-0.5 ${hintClass}`}>{fillTargets.length > 1 ? S.headingHintMany(fillTargets.length) : S.headingHint}</p>
                        </div>
                        <div className="space-y-3">
                            <CheckRow id="has-bleed-built-in" checked={hasBleedBuiltIn} onChange={editHasBleedBuiltIn} label={S.builtIn} hint={S.builtInHint} />
                            {hasBleedBuiltIn && (
                                <div className="ml-7 space-y-1.5">
                                    <h4 className={labelClass}>{S.builtInAmount}</h4>
                                    <BleedModeControl
                                        idPrefix="source"
                                        groupName="source-mode"
                                        mode={sourceMode}
                                        onModeChange={editSourceMode}
                                        defaultLabel={S.sameAsProject}
                                        manualLabel={S.otherAmount}
                                        amount={providedBleedAmount}
                                        onAmountChange={editProvidedBleedAmount}
                                        showNone={false}
                                        valueDefault="default"
                                    />
                                    <p className={hintClass}>{S.builtInAmountHint}</p>
                                </div>
                            )}
                        </div>
                        <div className="space-y-1.5">
                            <h4 className={labelClass}>{S.width}</h4>
                            <BleedModeControl
                                idPrefix="target"
                                groupName="target-mode"
                                mode={targetMode}
                                onModeChange={editTargetMode}
                                defaultLabel={S.sameAsProject}
                                manualLabel={S.otherWidth}
                                noneLabel={S.none}
                                amount={manualTargetAmount}
                                onAmountChange={editManualTargetAmount}
                                valueDefault="default"
                            />
                            <p className={hintClass}>{hasBleedBuiltIn ? S.widthHintWith : S.widthHintWithout}</p>
                        </div>
                        {fillCard && <CardBleedFill card={fillCard} uuids={fillTargets} selectionNote={false} />}
                    </div>
                )}
            </div>
            <div className="flex-none p-4 px-4 sm:px-16 border-t border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 z-10">
                {activeCard && (
                    <Button
                        color="light"
                        className="w-full"
                        onClick={() => {
                            closeModal();
                            useCardEditorModalStore.getState().openModal({
                                card: activeCard,
                                image: activeImage ?? null,
                                initialFace: selectedFace
                            });
                        }}
                    >
                        <Palette className="w-4 h-4 mr-2" />
                        Adjust Art
                    </Button>
                )}
            </div>
        </div>
    );
}
