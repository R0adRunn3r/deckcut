/**
 * Step 5, the result: shift, turn and size. Suspect readings block the next step until they are fixed or confirmed;
 * a large shift or turn is only noted.
 */
import { useEffect, useRef, useState } from "react";
import { Move, RotateCw, Scaling } from "lucide-react";
import { SITES } from "@/helpers/duplex/types";
import { INSET, T1, T2, cx } from "../classes";
import { applySuggestion, keepReadings, printAgain, readAgain, rereadSite, resultNext, resultView } from "../flow";
import { axisWord, mm, readingShort, shiftWords, sideOf, sizeWords, turnWords } from "../format";
import { ALIGNED_MM, lensZoom, worstCorner } from "../lens";
import { LandingMap } from "../LandingMap";
import { S } from "../strings";
import { Button, Callout, Fact, Lead, StepHeading } from "../ui";
import { Footer, StepView } from "../WizardFrame";
import { useWizard } from "../wizardContext";
import { verdictFor } from "../verdict";
import { Legend } from "./ReadStep";

export function ResultStep() {
    const { draft, change: changeDraft, page, inch } = useWizard();
    const figW = page.widthMm > page.heightMm ? 250 : 236;
    // The callout's buttons disappear once used, so the focus moves to the heading, which states the outcome
    const box = useRef<HTMLDivElement>(null);
    const [tick, setTick] = useState(0);
    useEffect(() => {
        if (tick) box.current?.querySelector<HTMLElement>("[data-step-heading]")?.focus();
    }, [tick]);
    const change: typeof changeDraft = (fn) => {
        changeDraft(fn);
        setTick((t) => t + 1);
    };
    const { check, problem, canGoOn } = resultView(draft);
    const fit = check.fit;
    const model = fit?.model ?? null;
    const single = problem?.code === "single-flip" ? problem : null;
    const disagree = problem?.code === "disagree" ? problem : null;
    const manualSize = problem?.code === "manual-size" ? problem : null;
    const largeShift = !problem && check.notes.some((n) => n.code === "large-shift");
    const largeTurn = !problem && check.notes.some((n) => n.code === "large-turn");
    const sizeWarn = !!problem && (check.implausibleSize.length > 0 || !!manualSize);

    const corner = model ? worstCorner(model, page) : null;
    const zoom = corner ? lensZoom(corner.gapMm, figW / page.widthMm) : 10;
    const aligned = !problem && !!corner && corner.gapMm < ALIGNED_MM;
    const verdict = verdictFor(model, page, draft.duplex.mode, !!problem);
    const range = S.verdictRange(inch);
    const verdictText = verdict === "aligned" ? S.verdictAligned(range)
        : verdict === "small" ? S.verdictSmall(range)
            : verdict === "usual" ? S.verdictUsual(range, S.verdictLimit(inch))
                : verdict === "manual-large" ? S.verdictManualLarge : null;
    const lensWords = corner ? (aligned ? S.lensAligned : S.lensAria(mm(Math.round(corner.gapMm * 20) / 20, inch), zoom)) : "";
    const title = single ? S.susTitle : disagree ? S.susGenericTitle : aligned ? S.resAlignedTitle : S.resTitle;
    const lead = single ? S.susLead : disagree ? S.susGenericLead : aligned ? S.resAlignedLead : S.resLead;
    const markedSites = single ? [single.site] : disagree ? disagree.worst.map((w) => w.site) : [];

    let callout = null;
    if (single) {
        callout = (
            <Callout
                tone="warn"
                title={S.susT(single.site, axisWord(single.axis))}
                actions={
                    <>
                        <Button size="sm" variant="primary" onClick={() => change(applySuggestion)}>{S.susChange(readingShort(single.suggested, single.axis))}</Button>
                        <Button size="sm" variant="neutral" onClick={() => change((p) => rereadSite(p, single.site))}>{S.susReread(single.site)}</Button>
                        <Button size="sm" variant="ghost" onClick={() => change(keepReadings)}>{S.susKeep}</Button>
                    </>
                }
            >
                {S.susD(readingShort(single.value, single.axis), sideOf(single.suggested, single.axis), readingShort(single.suggested, single.axis))}
            </Callout>
        );
    } else if (disagree) {
        const list = disagree.worst.map((w) => `${w.site} ${axisWord(w.axis)}`);
        const joined = list.length > 1 ? `${list.slice(0, -1).join(", ")} ${S.and} ${list[list.length - 1]}` : list[0];
        const first = SITES.find((s) => disagree.worst.some((w) => w.site === s)) ?? "A";
        callout = (
            <Callout
                tone="warn"
                title={S.susGenericT(joined)}
                actions={
                    <>
                        <Button size="sm" variant="primary" onClick={() => change((p) => rereadSite(p, first))}>{S.susReread(first)}</Button>
                        <Button size="sm" variant="ghost" onClick={() => change(keepReadings)}>{S.susKeep}</Button>
                    </>
                }
            >
                {S.susGeneric}
            </Callout>
        );
    } else if (manualSize) {
        callout = (
            <Callout
                tone="warn"
                title={S.scaleManualT}
                actions={
                    <>
                        <Button size="sm" variant="primary" onClick={() => change((p) => printAgain(p))}>{S.errSizeCta}</Button>
                        <Button size="sm" variant="ghost" onClick={() => change(keepReadings)}>{S.susKeep}</Button>
                    </>
                }
            >
                {S.scaleManualD}
            </Callout>
        );
    }

    return (
        <StepView
            footer={
                <Footer
                    back={{ label: S.resReadAgain, onClick: () => changeDraft(readAgain) }}
                    primary={{ label: S.resNext, disabled: !canGoOn, onClick: () => changeDraft(resultNext) }}
                />
            }
        >
            <div ref={box}>
                <StepHeading>{title}</StepHeading>
            </div>
            <Lead>{lead}</Lead>
            <div className="mt-5 grid grid-cols-[300px_1fr] items-start gap-7 max-[1100px]:grid-cols-[260px_1fr] max-[640px]:grid-cols-1 max-[640px]:gap-4">
                <div className={cx("rounded-xl p-3.5 max-[640px]:order-2", INSET)}>
                    <div className={cx("mb-2 flex flex-wrap justify-between gap-x-2 text-xs font-semibold", T2)}>
                        <span className="whitespace-nowrap">{S.resCap}</span>
                        <span className="font-medium whitespace-nowrap">{S.resCapReal}</span>
                    </div>
                    <div className="flex justify-center">
                        <LandingMap
                            page={page}
                            model={model}
                            exaggerate={1}
                            width={figW}
                            margin={12}
                            badges={{ done: [...SITES], marked: markedSites }}
                            lens={{ inch }}
                            label={model ? `${S.resCap}, ${S.resCapReal}: ${shiftWords(model, inch)}. ${lensWords}.` : undefined}
                        />
                    </div>
                    <Legend back={S.resLegendBack} />
                    {model && (
                        <div className={cx("mt-1 flex items-center gap-2 text-xs", T2)}>
                            <i aria-hidden="true" className="ml-px block size-4 shrink-0 rounded-full border-[1.5px] border-gray-400 bg-white dark:border-gray-400 dark:bg-gray-300" />
                            {S.lensLegend(zoom)}
                        </div>
                    )}
                </div>
                <div className="min-w-0">
                    <div aria-live="polite">{callout && <div className="mb-3.5">{callout}</div>}</div>
                    {model && (
                        <div className="flex flex-col gap-2.5">
                            <Fact icon={<Move className="size-5" />} label={S.resShift} value={shiftWords(model, inch)} warn={largeShift} note={largeShift ? S.bigShift : undefined} />
                            <Fact icon={<RotateCw className="size-5" />} label={S.resTurn} value={turnWords(model)} warn={largeTurn} note={largeTurn ? S.bigTurn : undefined} />
                            <Fact icon={<Scaling className="size-5" />} label={S.resSize} value={sizeWords(model)} warn={sizeWarn} note={sizeWarn && !manualSize ? S.susSize : undefined} />
                        </div>
                    )}
                    {verdictText && <p className={cx("mt-3.5 mb-0 text-sm font-medium", T1)}>{verdictText}</p>}
                    {!problem && !aligned && <p className={cx(verdictText ? "mt-1.5" : "mt-3.5", "mb-0 text-[13px]", T2)}>{S.resNote}</p>}
                </div>
            </div>
        </StepView>
    );
}
