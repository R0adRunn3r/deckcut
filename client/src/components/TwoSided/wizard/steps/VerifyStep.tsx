/**
 * Step 6: verify the correction on a check sheet or, for thick card, on a corrected test sheet.
 * "Close" opens the fine scales; "Worse" returns to the readings; a printer that varies too much ends in Stuck.
 */
import { useCallback, useId, useMemo } from "react";
import { CircleCheck, Download, Lightbulb, Move } from "lucide-react";
import {
    checkCombSites, fineValues, fitDisplacement, readingValues, summarizeAttempts, testReadingSites, type PrinterModel,
} from "@/helpers/duplex/model";
import { summarizePinTries } from "@/helpers/duplex/pinChecks";
import { buildCheckSheet, buildTestSheet, checkSheetPages, testSheetPages } from "@/helpers/duplex/sheets";
import { SITES } from "@/helpers/duplex/types";
import { FramesFigure, PinCheckFigure } from "../../illustrations/figures";
import { INSET, LINE, SURFACE, T1, T2, cx } from "../classes";
import { FineComb } from "../FineComb";
import {
    answersOf, attemptNumber, fineComplete, fineCorrectAnyway, fineNext, fineOffZero, finePasses, go, isDownloaded, markDownloaded, patch, saveBest, setFine, sheetKey,
    tryOnceMore, usesPins, verifyNext, type VerifyAnswer,
} from "../flow";
import { combWords, exaggerationFor, num } from "../format";
import { useFrame } from "../frameContext";
import { LandingMap } from "../LandingMap";
import { SheetFile } from "../SheetFile";
import { SheetPair } from "../SheetPreview";
import { S } from "../strings";
import { Button, Callout, Fact, FigureBox, Lead, OptionCard, Reveal, StepHeading } from "../ui";
import { useRadioKeys } from "../useRadioKeys";
import { useSheetDownload } from "../useSheetDownload";
import { Footer, StepView } from "../WizardFrame";
import { useWizard } from "../wizardContext";
import { Legend, ReadStep } from "./ReadStep";


export function VerifyStep() {
    const { answers } = useWizard();
    if (answers.sub === "fine") return <FineScales />;
    if (answers.sub === "pin") return <ReadStep variant="pin" />;
    if (answers.sub === "stuck") return <Stuck />;
    return <CheckSheet />;
}

const ANSWERS: readonly VerifyAnswer[] = ["ok", "close", "worse"];

function CheckSheet() {
    const { draft, answers, change, page, goBack } = useWizard();
    const { zoom } = useFrame();
    const pin = usesPins(draft);
    const attempt = attemptNumber(draft);
    const corr = draft.correction;
    const flip = draft.duplex.flip;
    const built = useMemo(
        () => (pin
            ? testSheetPages({ widthMm: page.widthMm, heightMm: page.heightMm, flip, correction: corr })
            : checkSheetPages({ widthMm: page.widthMm, heightMm: page.heightMm, flip, correction: corr, attempt })),
        [pin, page.widthMm, page.heightMm, flip, corr, attempt],
    );
    const build = useCallback(
        () => (pin
            ? buildTestSheet({ widthMm: page.widthMm, heightMm: page.heightMm, flip, correction: corr })
            : buildCheckSheet({ widthMm: page.widthMm, heightMm: page.heightMm, flip, correction: corr, attempt })),
        [pin, page.widthMm, page.heightMm, flip, corr, attempt],
    );
    const key = sheetKey(pin ? "pin" : "check", draft);
    const downloaded = isDownloaded(draft, key);
    const onDone = useCallback(() => change((p) => markDownloaded(p, key)), [change, key]);
    const { state, busy, download } = useSheetDownload(build, downloaded, onDone);
    const radio = useRadioKeys(ANSWERS, answers.verify, (v) => change((p) => patch(p, { verify: v })));
    const qId = useId();

    const primary = downloaded
        ? { label: S.next, disabled: answers.verify === null, onClick: () => change(verifyNext) }
        : { label: <><Download className="size-4" aria-hidden="true" />{pin ? S.w6DownloadPin : S.w6Download}</>, onClick: () => void download(), busy };

    const options: Array<{ v: VerifyAnswer; t: string; d: string }> = pin
        ? [{ v: "ok", t: S.w6PinA1T, d: S.w6PinA1D }, { v: "close", t: S.w6PinA2T, d: S.w6PinA2D }, { v: "worse", t: S.w6A3T, d: S.w6A3D }]
        : [{ v: "ok", t: S.w6A1T, d: S.w6A1D }, { v: "close", t: S.w6A2T, d: S.w6A2D }, { v: "worse", t: S.w6A3T, d: S.w6A3D }];

    return (
        <StepView footer={<Footer back={{ label: S.back, onClick: goBack }} primary={primary} />}>
            <StepHeading>{pin ? S.w6TitlePin : S.w6Title}</StepHeading>
            <Lead>{pin ? S.w6LeadPin : S.w6Lead}</Lead>
            <div className="mt-[22px] grid grid-cols-[300px_1fr] items-start gap-7 max-[1100px]:grid-cols-[260px_1fr] max-[640px]:grid-cols-1 max-[640px]:gap-5">
                <div className="min-w-0 max-[640px]:order-2">
                    <FigureBox className="p-2.5">
                        {pin ? <PinCheckFigure className="h-auto w-full" /> : <FramesFigure className="h-auto w-full" />}
                    </FigureBox>
                    <p className={cx("mt-2.5 mb-0 text-[13px]", T2)}>{pin ? S.w6HintPin : S.w6Hint}</p>
                    <SheetPair className="mt-3" pages={built.pages} onZoom={(i) => zoom(built.pages, i)} />
                </div>
                <div className="min-w-0">
                    {attempt > 1 && <div className={cx("mb-2 text-xs font-semibold tracking-[.04em] uppercase", T2)}>{S.railVerifyTry(attempt)}</div>}
                    <SheetFile fileName={built.fileName} state={state} onDownload={() => void download()} />
                    <div id={qId} className={cx("mt-5 font-semibold", T1)}>{S.w6Q}</div>
                    <div role="radiogroup" aria-labelledby={qId} className="mt-2.5 flex flex-col gap-2">
                        {options.map((o) => (
                            <OptionCard key={o.v} layout="row" radio={radio(o.v)} on={answers.verify === o.v} title={<span className="text-sm">{o.t}</span>} desc={o.d} />
                        ))}
                    </div>
                </div>
            </div>
        </StepView>
    );
}

function FineScales() {
    const { draft, answers, change } = useWizard();
    const passes = finePasses(draft);
    // Passing, but with a pair one step off: offer to correct that step too
    const canTuneMore = passes && fineOffZero(draft);
    return (
        <StepView
            footer={
                <Footer
                    back={{ label: S.back, onClick: () => change((p) => go(p, 6)) }}
                    secondary={canTuneMore ? <Button variant="neutral" onClick={() => change(fineCorrectAnyway)}>{S.fineAnyway}</Button> : undefined}
                    primary={{ label: passes ? S.next : S.fineCta, disabled: !fineComplete(draft), onClick: () => change(fineNext) }}
                />
            }
        >
            <StepHeading>{S.fineTitle}</StepHeading>
            <Lead>{S.fineLead}</Lead>
            <div className="mt-4 grid grid-cols-3 gap-3 max-[640px]:grid-cols-1">
                {SITES.map((s) => (
                    <CombCard
                        key={s}
                        site={s}
                        across={answers.fine[s][0]}
                        updown={answers.fine[s][1]}
                        onAcross={(k) => change((p) => setFine(p, s, "across", typeof k === "function" ? k(answersOf(p).fine[s][0]) : k))}
                        onUpdown={(k) => change((p) => setFine(p, s, "updown", typeof k === "function" ? k(answersOf(p).fine[s][1]) : k))}
                    />
                ))}
            </div>
            <p className={cx("mt-3 mb-0 text-[13px]", T2)}>{S.fineNote}</p>
            <Reveal reveal={passes ? "pass" : null}>
                {passes && <Callout tone="ok" className="mt-3.5 max-w-[640px]" title={S.finePassT}>{S.finePassD}{canTuneMore && <> {S.finePassMore}</>}</Callout>}
            </Reveal>
        </StepView>
    );
}

function CombCard({ site, across, updown, onAcross, onUpdown }: {
    site: "A" | "B" | "C";
    across: number | null;
    updown: number | null;
    onAcross: (k: number | ((prev: number | null) => number)) => void;
    onUpdown: (k: number | ((prev: number | null) => number)) => void;
}) {
    const val = (k: number | null, axis: "across" | "updown") => (
        <span aria-hidden="true" className={cx("ml-auto text-[13px] font-semibold tabular-nums max-[640px]:text-[15px]", k === null ? "font-medium text-gray-500 dark:text-gray-300" : T1)}>{combWords(k, axis)}</span>
    );
    return (
        <div className={cx("rounded-xl border px-3 py-2.5", SURFACE, LINE)}>
            <div className="flex items-center gap-2">
                <span aria-hidden="true" className={cx("flex size-6 items-center justify-center rounded-full border-[1.5px] border-gray-900 text-xs font-bold dark:border-white", T1)}>{site}</span>
                <span className={cx("text-[13px] font-semibold", T1)}>{S.axisAcross}</span>
                {val(across, "across")}
            </div>
            <FineComb axis="across" value={across} onChange={onAcross} label={S.combLabel(site, S.axisAcross)} />
            <div className="mt-2.5 flex items-center gap-2">
                <span className={cx("ml-[30px] text-[13px] font-semibold", T1)}>{S.axisUpdown}</span>
                {val(updown, "updown")}
            </div>
            <div className="flex justify-center">
                <FineComb axis="updown" value={updown} onChange={onUpdown} label={S.combLabel(site, S.axisUpdown)} />
            </div>
        </div>
    );
}

function Stuck() {
    const { draft, answers, change, page } = useWizard();
    const pin = usesPins(draft);
    const models: PrinterModel[] = useMemo(() => {
        if (pin) {
            return answers.pinTries
                .map((t) => {
                    const v = readingValues(t.readings);
                    return v ? fitDisplacement(v, testReadingSites(page), page)?.model ?? null : null;
                })
                .filter((m): m is PrinterModel => m !== null);
        }
        return draft.measurement.fine
            .map((a) => {
                const v = fineValues(a);
                return v ? fitDisplacement(v, checkCombSites(page), page)?.model ?? null : null;
            })
            .filter((m): m is PrinterModel => m !== null);
    }, [pin, answers.pinTries, draft.measurement.fine, page]);
    const summary = pin ? summarizePinTries(answers.pinTries, page) : summarizeAttempts(draft.measurement.fine, page, draft.correction);
    const last = models.slice(-3);
    const factor = exaggerationFor(last, page);
    const sheets = pin ? answers.pinTries.length : draft.measurement.fine.length;
    const first = models.length - last.length;

    return (
        <StepView
            footer={
                <Footer
                    back={{ label: S.stuckAgain, onClick: () => change(tryOnceMore) }}
                    primary={{ label: S.stuckSave, onClick: () => change(saveBest) }}
                />
            }
        >
            <StepHeading>{S.stuckTitle}</StepHeading>
            <Lead>{pin ? S.stuckLeadPin(sheets) : S.stuckLead(sheets)}</Lead>
            <div className="mt-5 grid grid-cols-[260px_1fr] items-start gap-7 max-[640px]:grid-cols-1 max-[640px]:gap-4">
                <div className={cx("rounded-xl p-3.5", INSET)}>
                    <div className={cx("mb-2 text-xs font-semibold", T2)}>{pin ? S.stuckCapPin(last.length) : S.stuckCap(last.length)}</div>
                    <div className="flex justify-center gap-2">
                        {last.map((m, i) => (
                            <figure key={i} className="m-0 text-center">
                                <LandingMap page={page} model={m} exaggerate={factor} width={66} margin={4} label={S.stuckSheet(first + i + 1)} />
                                <figcaption aria-hidden="true" className={cx("mt-1 text-xs", T2)}>{first + i + 1}</figcaption>
                            </figure>
                        ))}
                    </div>
                    <div className="mt-1">
                        <Legend back={S.legendBackN(factor)} />
                    </div>
                </div>
                <div className="min-w-0">
                    <div className="flex flex-col gap-2.5">
                        {summary && <Fact icon={<Move className="size-5" />} label={S.stuckBetween} value={S.stuckBetweenV(num(summary.spreadMm, 1))} />}
                        {summary && <Fact icon={<CircleCheck className="size-5" />} label={S.stuckBest} value={S.stuckBestV(num(summary.bestMeanMm, 2))} />}
                    </div>
                    <div className={cx("mt-3.5 flex gap-2.5 rounded-[10px] px-3.5 py-3 text-[13px]", INSET, T2)}>
                        <Lightbulb className="mt-px size-4 shrink-0" aria-hidden="true" />
                        <div>
                            <b className={cx("font-semibold", T1)}>{S.stuckHelps}</b>
                            <ul className="mt-1.5 mb-0 list-disc pl-[18px]">
                                <li>{S.stuckH1}</li>
                                <li>{S.stuckH2}</li>
                                {draft.duplex.mode === "manual" && <li>{S.stuckH3}</li>}
                            </ul>
                        </div>
                    </div>
                </div>
            </div>
        </StepView>
    );
}
