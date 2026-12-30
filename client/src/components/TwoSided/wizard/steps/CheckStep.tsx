/**
 * Step 4: two checks before reading. A bank card on the printed box catches a scaled print; TOP the right way up
 * catches the wrong flip edge, a missing back and, in manual mode, a sheet put back the wrong way.
 */
import { useId } from "react";
import type { FlipEdge } from "@/helpers/duplex/types";
import { CardCheckFigure, FlipFigure } from "../../illustrations/figures";
import { LINE, SURFACE, T1, T2, cx } from "../classes";
import { checkNext, checkPasses, patch, printAgain, type FlipAnswer, type SizeAnswer } from "../flow";
import { isInchPaper } from "../format";
import { S } from "../strings";
import { AnswerChip, Button, Callout, FigureBox, Lead, Reveal, StepHeading } from "../ui";
import { useRadioKeys } from "../useRadioKeys";
import { Footer, StepView } from "../WizardFrame";
import { useWizard } from "../wizardContext";

const SIZES: readonly SizeAnswer[] = ["fits", "no"];
const FLIPS_AUTO: readonly FlipAnswer[] = ["upright", "upside", "none"];
const FLIPS_MANUAL: readonly FlipAnswer[] = ["upright", "upside", "same"];

export function CheckStep() {
    const { draft, answers, change, page, goBack } = useWizard();
    const manual = draft.duplex.mode === "manual";
    const edge: FlipEdge = manual ? "long" : draft.duplex.flip;
    const other: FlipEdge = edge === "long" ? "short" : "long";
    const sizeRadio = useRadioKeys(SIZES, answers.size, (v) => change((p) => patch(p, { size: v })));
    const flips = manual ? FLIPS_MANUAL : FLIPS_AUTO;
    const flipRadio = useRadioKeys(flips, answers.flip, (v) => change((p) => patch(p, { flip: v })));
    const sizeId = useId();
    const flipId = useId();
    const sizeBad = answers.size === "no";
    const again = (flip?: FlipEdge) => change((p) => printAgain(p, flip));
    // Only one primary action at a time; the size remedy comes first
    const flipPrimary = sizeBad ? "neutral" : "primary";

    let flipCallout = null;
    if (answers.flip === "upside" && !manual) {
        flipCallout = (
            <Callout
                className="mt-3"
                title={S.errFlipT(other)}
                footnote={S.errFlipNote(edge)}
                actions={
                    <>
                        <Button size="sm" variant={flipPrimary} onClick={() => again(other)}>{S.errFlipUse(other)}</Button>
                        <Button size="sm" variant="neutral" onClick={() => again()}>{S.errFlipKeep(edge)}</Button>
                    </>
                }
            >
                {S.errFlipD(other)}
            </Callout>
        );
    } else if (answers.flip === "upside" && manual) {
        flipCallout = (
            <Callout className="mt-3" title={S.errFlipManualT} actions={<Button size="sm" variant={flipPrimary} onClick={() => again()}>{S.errSizeCta}</Button>}>
                {S.errFlipManualD}
            </Callout>
        );
    } else if (answers.flip === "none") {
        flipCallout = (
            <Callout className="mt-3" tone="warn" title={S.errNoBackT} actions={<Button size="sm" variant={flipPrimary} onClick={() => again()}>{S.errSizeCta}</Button>}>
                {S.errNoBackD}
            </Callout>
        );
    } else if (answers.flip === "same") {
        flipCallout = (
            <Callout className="mt-3" title={S.errSameT} actions={<Button size="sm" variant={flipPrimary} onClick={() => again()}>{S.errSizeCta}</Button>}>
                {S.errSameD}
            </Callout>
        );
    }

    const card = "grid grid-cols-[200px_1fr] gap-5 rounded-xl border p-3.5 max-[640px]:grid-cols-1 max-[640px]:gap-3";
    const figBox = "h-[132px] [&>svg]:h-full [&>svg]:w-auto [&>svg]:max-w-full max-[640px]:h-[120px]";
    return (
        <StepView
            footer={
                <Footer
                    back={{ label: S.back, onClick: goBack }}
                    primary={{ label: S.next, disabled: !checkPasses(draft), onClick: () => change(checkNext) }}
                />
            }
        >
            <StepHeading>{S.w4Title}</StepHeading>
            <Lead>{S.w4Lead}</Lead>
            <div className="mt-[22px] flex flex-col gap-3.5">
                <section className={cx(card, SURFACE, LINE)} aria-labelledby={sizeId}>
                    <FigureBox className={figBox}><CardCheckFigure /></FigureBox>
                    <div className="min-w-0">
                        <h2 id={sizeId} className={cx("mt-0.5 mb-1 text-base font-semibold", T1)}>{S.w4SizeT}</h2>
                        <p className={cx("m-0 text-[13px]", T2)}>{S.w4SizeD}</p>
                        <div role="radiogroup" aria-labelledby={sizeId} className="mt-3 flex flex-wrap gap-2">
                            <AnswerChip radio={sizeRadio("fits")} on={answers.size === "fits"}>{S.w4SizeYes}</AnswerChip>
                            <AnswerChip radio={sizeRadio("no")} on={sizeBad}>{S.w4SizeNo}</AnswerChip>
                        </div>
                        <Reveal reveal={sizeBad ? "size" : null}>
                            {sizeBad && (
                                <Callout className="mt-3" tone="warn" title={S.errSizeT} actions={<Button size="sm" variant="primary" onClick={() => again()}>{S.errSizeCta}</Button>}>
                                    {S.errSizeD}
                                </Callout>
                            )}
                        </Reveal>
                        {!sizeBad && <p className={cx("mt-2.5 mb-0 text-xs", T2)}>{isInchPaper(page) ? S.w4SizeNoCardInch : S.w4SizeNoCard}</p>}
                    </div>
                </section>
                <section className={cx(card, SURFACE, LINE)} aria-labelledby={flipId}>
                    <FigureBox className={figBox}><FlipFigure edge={edge} wrong={answers.flip === "upside"} /></FigureBox>
                    <div className="min-w-0">
                        <h2 id={flipId} className={cx("mt-0.5 mb-1 text-base font-semibold", T1)}>{S.w4FlipT}</h2>
                        <p className={cx("m-0 text-[13px]", T2)}>{edge === "short" ? S.w4FlipDShort : S.w4FlipDLong}</p>
                        <div role="radiogroup" aria-labelledby={flipId} className="mt-3 flex flex-wrap gap-2">
                            <AnswerChip radio={flipRadio("upright")} on={answers.flip === "upright"}>{S.w4FlipYes}</AnswerChip>
                            <AnswerChip radio={flipRadio("upside")} on={answers.flip === "upside"}>{S.w4FlipNo}</AnswerChip>
                            {manual
                                ? <AnswerChip radio={flipRadio("same")} on={answers.flip === "same"}>{S.w4FlipSameSide}</AnswerChip>
                                : <AnswerChip radio={flipRadio("none")} on={answers.flip === "none"}>{S.w4FlipNone}</AnswerChip>}
                        </div>
                        <Reveal reveal={flipCallout ? answers.flip : null}>{flipCallout}</Reveal>
                    </div>
                </section>
            </div>
        </StepView>
    );
}
