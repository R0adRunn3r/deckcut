import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Pipette, RotateCcw, ScanEye } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useSettingsStore } from "@/store/settings";
import { undoableUpdateCardBleedFill } from "@/helpers/undoableActions";
import { getCardBorderColor } from "@/helpers/cardBorderColor";
import { BLEED_FILLS, normaliseHexColor, resolveBleedFill } from "@/helpers/bleedFill";
import type { BorderColorResult } from "@/helpers/borderColor";
import type { CardOption } from "@/types";
import { Callout } from "@/components/TwoSided/common/ui";
import { ghostButton, hintClass, labelClass, neutralButton } from "@/components/TwoSided/common/styles";
import { FillTypeChoice, type FillOption } from "./FillTypeChoice";
import { ColorField } from "./ColorField";
import { PicturePicker } from "./PicturePicker";
import { revealNearest } from "@/components/common/revealNearest";
import { cardFillView, changeForChoice, solidColourIfChosen, solidComesFromBorder, type FillChoice } from "./cardFill";
import { bleedStrings as S, fillTypeStrings } from "./strings";

type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> };
const eyeDropper = (): EyeDropperCtor | null =>
    typeof window !== "undefined" && "EyeDropper" in window ? (window as unknown as { EyeDropper: EyeDropperCtor }).EyeDropper : null;

/**
 * A card's bleed type and, for a solid fill, its colour.
 * `uuids`: the cards a change applies to. `selectionNote`: off when the surrounding block already says so.
 */
export function CardBleedFill({ card, uuids, selectionNote = true }: { card: CardOption; uuids: string[]; selectionNote?: boolean }) {
    const project = useSettingsStore(useShallow((s) => ({ bleedFill: s.bleedFill, bleedSolidMode: s.bleedSolidMode, bleedSolidColor: s.bleedSolidColor })));
    const bleedOn = useSettingsStore((s) => s.bleedEdge);
    const ids = useId();
    const [border, setBorder] = useState<{ imageId: string; result: BorderColorResult | null } | null>(null);
    const [choosing, setChoosing] = useState(false);
    const [picking, setPicking] = useState(false);
    const pickButton = useRef<HTMLButtonElement>(null);
    const chooseButton = useRef<HTMLButtonElement>(null);
    // These open below their buttons, often past the bottom of the card window
    const colourBox = useRef<HTMLDivElement>(null);
    const pictureBox = useRef<HTMLDivElement>(null);
    useEffect(() => { if (choosing) revealNearest(colourBox.current); }, [choosing]);
    useEffect(() => { if (picking) revealNearest(pictureBox.current); }, [picking]);
    // Measured even when the fill is not solid: the "Solid colour" option shows it
    const needsBorder = bleedOn && solidComesFromBorder(card, project);
    const imageId = card.imageId ?? null;

    useEffect(() => {
        if (!needsBorder || !imageId) return;
        let cancelled = false;
        void getCardBorderColor(card).then((result) => { if (!cancelled) setBorder({ imageId, result }); }).catch(() => { if (!cancelled) setBorder({ imageId, result: null }); });
        return () => { cancelled = true; };
    }, [needsBorder, imageId, card]);

    const measured = !imageId ? null : border?.imageId === imageId ? border.result : undefined;
    const view = cardFillView(card, project, measured);
    const projectType = resolveBleedFill(undefined, project).type;
    const solidColour = solidColourIfChosen(card, project, measured);

    const options = useMemo<Array<FillOption<FillChoice>>>(() => [
        { value: "follow", title: S.card.follow, description: view.followNote, picture: projectType, solidColor: solidColour, wide: true },
        ...BLEED_FILLS.map((t) => ({ value: t as FillChoice, title: fillTypeStrings[t].name, description: fillTypeStrings[t].suits, picture: t, solidColor: solidColour })),
    ], [view.followNote, projectType, solidColour]);

    const choose = (choice: FillChoice) => { void undoableUpdateCardBleedFill(uuids, changeForChoice(choice)); };
    const setColour = (hex: string | null) => { void undoableUpdateCardBleedFill(uuids, { bleedFillColor: hex }); };
    const Dropper = eyeDropper();
    const fromScreen = async () => {
        if (!Dropper) return;
        try {
            const r = await new Dropper().open();
            const hex = normaliseHexColor(r.sRGBHex);
            if (hex) setColour(hex);
        } catch {
            // Closed without picking
        }
    };

    return (
        <div className="flex flex-col gap-2">
            <h4 id={`${ids}-label`} className={labelClass}>{S.card.typeLabel}</h4>
            {!bleedOn && <p id={`${ids}-off`} className={hintClass}>{S.card.bleedOff}</p>}
            {selectionNote && uuids.length > 1 && <p className={hintClass}>{S.card.many(uuids.length)}</p>}
            <FillTypeChoice<FillChoice>
                name={`${ids}-fill`}
                labelledBy={`${ids}-label`}
                describedBy={bleedOn ? undefined : `${ids}-off`}
                value={view.choice}
                onChange={choose}
                options={options}
                disabled={!bleedOn}
                className="sm:grid-cols-2"
            />

            {bleedOn && view.showSolid && (
                <section aria-labelledby={`${ids}-colour`} className="mt-2 flex flex-col gap-2.5">
                    <span id={`${ids}-colour`} className={labelClass}>{S.card.colourLabel}</span>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1" aria-live="polite">
                        {view.colour && (
                            <span className="inline-flex items-center gap-2">
                                <span aria-hidden="true" className="size-7 rounded-md border border-gray-300 dark:border-gray-500" style={{ backgroundColor: view.colour }} />
                                <span className="font-mono text-sm text-gray-900 uppercase dark:text-white">{view.colour}</span>
                            </span>
                        )}
                        <span className="text-xs text-gray-600 dark:text-gray-300">{view.measuring ? S.card.measuring : view.sourceWords}</span>
                    </div>

                    {view.advice && (
                        <Callout
                            tone="info"
                            title={view.advice === "noDominant" ? S.card.noDominantTitle : S.card.noBorderTitle}
                            actions={
                                <button
                                    type="button"
                                    className={`${neutralButton("sm")} self-start`}
                                    onClick={() => {
                                        choose("mirror");
                                        // The clicked button disappears, so the focus moves to the chosen option
                                        document.querySelector<HTMLInputElement>(`input[name="${ids}-fill"][value="mirror"]`)?.focus();
                                    }}
                                >
                                    {S.card.useMirror}
                                </button>
                            }
                        >
                            <p>{view.advice === "noDominant" ? S.card.noDominantBody : S.card.noBorderBody}</p>
                        </Callout>
                    )}

                    <div className="flex flex-wrap gap-2">
                        <button ref={chooseButton} type="button" aria-expanded={choosing} className={neutralButton("sm")} onClick={() => setChoosing(!choosing)}>{S.card.chooseAnother}</button>
                        {imageId && (
                            <button ref={pickButton} type="button" aria-expanded={picking} className={neutralButton("sm")} onClick={() => setPicking(!picking)}>
                                <Pipette className="size-3.5" aria-hidden="true" />
                                {picking ? S.card.pickDone : S.card.pickFromPicture}
                            </button>
                        )}
                        {Dropper && (
                            <button type="button" className={neutralButton("sm")} onClick={() => { void fromScreen(); }}>
                                <ScanEye className="size-3.5" aria-hidden="true" />
                                {S.card.pickFromScreen}
                            </button>
                        )}
                    </div>
                    {choosing && (
                        <div ref={colourBox} className="scroll-mb-4">
                            <ColorField value={view.colour ?? "#000000"} onChange={(hex) => setColour(hex)} labelledBy={`${ids}-colour`} />
                        </div>
                    )}
                    {picking && imageId && (
                        <div ref={pictureBox} className="scroll-mb-4">
                            <PicturePicker
                                imageId={imageId}
                                // The picture takes its full height only once it has loaded
                                onReady={() => revealNearest(pictureBox.current)}
                                onPick={(hex) => {
                                    setColour(hex);
                                    setPicking(false);
                                    pickButton.current?.focus();
                                }}
                            />
                        </div>
                    )}
                    {view.backTo && (
                        <button
                            type="button"
                            className={`${ghostButton()} -ml-3 self-start`}
                            onClick={() => {
                                setColour(null);
                                // This button disappears, so the focus moves to a nearby one
                                chooseButton.current?.focus();
                            }}
                        >
                            <RotateCcw className="size-3.5" aria-hidden="true" />
                            {view.backTo.label}
                        </button>
                    )}
                </section>
            )}
        </div>
    );
}

