/** Step 7: name and save the profile. Saving also makes the project use it and turns two-sided printing on. */
import { useId, useMemo, useState } from "react";
import { CircleCheck, Info } from "lucide-react";
import {
    checkCombSites, fineValues, fitDisplacement, fitTestReadings, readingValues, summarizeAttempts, testReadingSites,
    type PrinterModel,
} from "@/helpers/duplex/model";
import { summarizePinTries } from "@/helpers/duplex/pinChecks";
import { usePrinterProfilesStore } from "@/store/printerProfiles";
import { INSET, LINE, OK_TEXT, T1, T2, WARN_TEXT, cx } from "../classes";
import { patch, suggestedName, usesPins } from "../flow";
import { correctionWords, exaggerationFor, modeLabel, num, paperName } from "../format";
import { LandingMap } from "../LandingMap";
import { S } from "../strings";
import { Hint, Label, Lead, StepHeading } from "../ui";
import { Footer, StepView } from "../WizardFrame";
import { useWizard } from "../wizardContext";

export function SaveStep() {
    const { draft, answers, change, page, inch, finish } = useWizard();
    const profiles = usePrinterProfilesStore((s) => s.profiles);
    const [saving, setSaving] = useState(false);
    const [touched, setTouched] = useState(false);
    const nameId = useId();
    const hintId = useId();
    const defId = useId();
    const pin = usesPins(draft);
    const result = draft.setup?.result;
    const best = result === "checked-best";
    const paper = paperName(page);
    const name = answers.name ?? suggestedName(draft, profiles);
    const empty = name.trim() === "";

    const { before, after, bestMean } = useMemo(() => {
        const fit = fitTestReadings(draft.measurement.readings, page, { preShift: answers.preShift });
        let after: PrinterModel | null = null;
        let bestMean: number | null = null;
        if (pin) {
            const tries = answers.pinTries;
            const s = summarizePinTries(tries, page);
            const t = s ? tries[best ? s.best : tries.length - 1] : undefined;
            const v = t ? readingValues(t.readings) : null;
            after = v ? fitDisplacement(v, testReadingSites(page), page)?.model ?? null : null;
            bestMean = s?.bestMeanMm ?? null;
        } else {
            const fine = draft.measurement.fine;
            const s = summarizeAttempts(fine, page, draft.correction);
            const a = s ? fine[best ? s.best : fine.length - 1] : undefined;
            const v = a ? fineValues(a) : null;
            after = v ? fitDisplacement(v, checkCombSites(page), page)?.model ?? null : null;
            bestMean = s?.bestMeanMm ?? null;
        }
        return { before: fit?.model ?? null, after, bestMean };
    }, [draft.measurement.readings, draft.measurement.fine, draft.correction, answers.preShift, answers.pinTries, page, pin, best]);

    const save = async () => {
        setTouched(true);
        if (empty) return;
        setSaving(true);
        const ok = await finish(name.trim(), answers.useDefault);
        if (!ok) setSaving(false);
    };

    const factor = exaggerationFor([before, after], page);
    const lead = best ? S.w7LeadBest : pin ? S.w7LeadPin : S.w7Lead;
    const checked = best && bestMean !== null ? S.w7SumCheckedBest(num(bestMean, 2)) : pin ? S.w7SumCheckedPin : S.w7SumCheckedV;
    const manual = draft.duplex.mode === "manual";

    return (
        <StepView
            footer={
                <Footer
                    primary={{ label: saving ? S.w7Saving : S.w7Save, busy: saving, disabled: empty, onClick: () => void save() }}
                />
            }
        >
            <StepHeading icon={<CircleCheck className={cx("size-6 shrink-0", OK_TEXT)} aria-hidden="true" />}>{S.w7Title}</StepHeading>
            <Lead>{lead}</Lead>
            <div className="mt-[22px] grid grid-cols-[1fr_320px] items-start gap-7 max-[1100px]:grid-cols-[1fr_280px] max-[760px]:grid-cols-1 max-[760px]:gap-5">
                <div className="min-w-0">
                    <Label htmlFor={nameId}>{S.w7Name}</Label>
                    <input
                        id={nameId}
                        type="text"
                        value={name}
                        maxLength={80}
                        placeholder={S.w7NamePlaceholder}
                        aria-describedby={hintId}
                        aria-invalid={touched && empty ? true : undefined}
                        onChange={(e) => change((p) => patch(p, { name: e.target.value }))}
                        onBlur={() => setTouched(true)}
                        onKeyDown={(e) => {
                            if (e.key === "Enter") void save();
                        }}
                        className={cx(
                            "mt-1.5 h-[42px] w-full rounded-lg border px-3 text-sm outline-none",
                            "border-gray-300 bg-gray-50 text-gray-900 placeholder:text-gray-500 focus:border-brand-500 focus:ring-1 focus:ring-brand-500",
                            "dark:border-gray-600 dark:bg-gray-700 dark:text-white dark:placeholder:text-gray-300 dark:focus:border-brand-400 dark:focus:ring-brand-400",
                            "max-[640px]:h-12 max-[640px]:text-base",
                        )}
                    />
                    <Hint id={hintId}>
                        {touched && empty ? <span className={cx("font-medium", WARN_TEXT)}>{S.w7NameMissing}</span> : S.w7NameHint}
                    </Hint>
                    <div className="mt-[18px] flex items-start gap-2.5">
                        <input
                            id={defId}
                            type="checkbox"
                            checked={answers.useDefault}
                            onChange={(e) => change((p) => patch(p, { useDefault: e.target.checked }))}
                            aria-describedby={`${defId}-hint`}
                            className="mt-0.5 size-4 shrink-0 cursor-pointer rounded border-gray-300 text-brand-600 accent-brand-600 focus:ring-2 focus:ring-brand-500 dark:border-gray-600 dark:bg-gray-700"
                        />
                        <div>
                            <label htmlFor={defId} className={cx("cursor-pointer text-sm font-medium", T1)}>{S.w7Default(paper)}</label>
                            <Hint id={`${defId}-hint`} className="mt-0.5">{S.w7DefaultHint}</Hint>
                        </div>
                    </div>
                    <div className={cx("mt-[22px] flex justify-center gap-[22px] rounded-xl p-4", INSET)}>
                        <figure className="m-0 text-center">
                            <LandingMap page={page} model={before} exaggerate={factor} width={104} margin={6} label={S.w7Before} />
                            <figcaption aria-hidden="true" className={cx("mt-1.5 text-xs", T2)}>{S.w7Before}</figcaption>
                        </figure>
                        <figure className="m-0 text-center">
                            <LandingMap page={page} model={after} exaggerate={factor} width={104} margin={6} label={pin ? S.w7AfterPin : S.w7After} />
                            <figcaption aria-hidden="true" className={cx("mt-1.5 text-xs", T2)}>{pin ? S.w7AfterPin : S.w7After}</figcaption>
                        </figure>
                    </div>
                </div>
                <div className={cx("rounded-[10px] p-3.5", INSET)}>
                    <div className={cx("text-xs font-semibold tracking-[.04em] uppercase", T2)}>{S.w7Sum}</div>
                    <dl className="mt-2.5 mb-0 grid grid-cols-[auto_1fr] gap-x-3.5 gap-y-2 text-[13px]">
                        <dt className={T2}>{S.w7SumPaper}</dt>
                        <dd className={cx("m-0", T1)}>{pin ? S.railPaperPin(paper) : S.railPaperLight(paper)}</dd>
                        <dt className={T2}>{S.w7SumMode}</dt>
                        <dd className={cx("m-0", T1)}>{modeLabel(draft.duplex)}</dd>
                        <dt className={T2}>{S.w7SumCorr}</dt>
                        <dd className={cx("m-0", T1)}>{correctionWords(draft.correction, inch)}</dd>
                        <dt className={T2}>{S.w7SumChecked}</dt>
                        <dd className={cx("m-0", T1)}>{checked}</dd>
                    </dl>
                    {manual && (
                        <p className={cx("mt-3 mb-0 flex gap-2 border-t pt-3 text-xs", LINE, T2)}>
                            <Info className="mt-px size-3.5 shrink-0" aria-hidden="true" />
                            {S.w7Manual}
                        </p>
                    )}
                </div>
            </div>
        </StepView>
    );
}
