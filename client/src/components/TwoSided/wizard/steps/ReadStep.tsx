/**
 * Step 5: read the marks at A, B and C. The two scales keep the printed L layout: up-down on the left, across on
 * the right. `variant="pin"` reads the holes on the corrected test sheet instead (step 6, thick card).
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, Flashlight, Lightbulb, Pin, TriangleAlert } from "lucide-react";
import { PAST_END_MM, estimateFromPartial } from "@/helpers/duplex/model";
import { SITES, type ReadingAxis, type Site } from "@/helpers/duplex/types";
import { FOCUS, INSET, LINE_SOFT, RING_ON, SURFACE, T1, T2, WARN_ICON, cx } from "../classes";
import {
    answersOf, needsWork, nextSite, patch, pinNext, pinPasses, printAgain, printShifted, readFooter, readNext, readingsCheck,
    resultView, setPinRead, setReading, shiftForOut, siteComplete, siteInRange, sitesRead, usesPins,
} from "../flow";
import { axisWord, exaggerationFor, landingSummarySegments, paperName, type Side as Side4 } from "../format";
import { LandingMap } from "../LandingMap";
import { ReadingSlider } from "../ReadingSlider";
import { S } from "../strings";
import { Button, Callout, Lead, Reveal, StepHeading } from "../ui";
import { Footer, StepView } from "../WizardFrame";
import { useWizard } from "../wizardContext";

const PAST_SIDES: readonly Side4[] = ["left", "right", "up", "down"];

type Reading = number | null;

export function ReadStep({ variant = "test" }: { variant?: "test" | "pin" }) {
    const { draft, answers, change, page, inch, touch, goBack } = useWizard();
    const pinCheck = variant === "pin";
    const pin = pinCheck || usesPins(draft);
    const readings = pinCheck ? answers.pinRead : draft.measurement.readings;
    const site = answers.site;
    const siteHeading = useRef<HTMLHeadingElement>(null);
    const panelId = useId();
    const tabRefs = useRef(new Map<Site, HTMLButtonElement>());

    // Computed from the latest draft, so that several key presses in one tick add up
    const set = (s: Site, axis: ReadingAxis, v: Reading | ((prev: Reading) => Reading)) =>
        change((p) => {
            const i = axis === "across" ? 0 : 1;
            const cur = (pinCheck ? answersOf(p).pinRead : p.measurement.readings)[s][i];
            const next = typeof v === "function" ? v(cur) : v;
            if (next === cur) return p;
            return pinCheck ? setPinRead(p, s, axis, next) : setReading(p, s, axis, next);
        });
    const choose = (s: Site) => change((p) => patch(p, { site: s }));
    // Focus the heading in an effect, after it has rendered the new place
    const [focusTick, setFocusTick] = useState(0);
    const focusSite = () => setFocusTick((t) => t + 1);
    useEffect(() => {
        if (focusTick) siteHeading.current?.focus();
    }, [focusTick]);

    const check = pinCheck ? null : readingsCheck(draft);
    const outHere = check ? check.outOfScale.filter((o) => o.site === site) : [];
    const problem = pinCheck ? null : resultView(draft).problem;
    const marked: Array<{ site: Site; axis: ReadingAxis }> = !problem
        ? []
        : problem.code === "single-flip"
            ? [{ site: problem.site, axis: problem.axis }]
            : problem.code === "disagree"
                ? problem.worst.map((w) => ({ site: w.site, axis: w.axis }))
                : [];
    const isMarked = (s: Site, axis: ReadingAxis) => marked.some((m) => m.site === s && m.axis === axis);
    const outAxes = new Set(outHere.map((o) => o.axis));

    let primary;
    if (pinCheck) {
        const target = nextSite(readings, site);
        const enabled = !needsWork(readings, site);
        primary = {
            label: target ? S.w5NextSite(target) : pinPasses(draft) ? S.next : S.fineCta,
            disabled: !enabled,
            onClick: () => {
                if (target) {
                    choose(target);
                    focusSite();
                } else change(pinNext);
            },
        };
    } else {
        const f = readFooter(draft);
        primary = {
            label: f.label,
            disabled: !f.enabled,
            onClick: () => {
                change(readNext);
                if (f.target) focusSite();
            },
        };
    }

    const done = SITES.filter((s) => siteComplete(readings, s) && siteInRange(readings, s));
    const model = pinCheck ? estimateFromPartial(readings, page) : estimateFromPartial(readings, page, { preShift: answers.preShift });
    const complete = done.length === 3;
    const segments = landingSummarySegments(model, complete, inch);
    const factor = exaggerationFor([model], page);

    const onTabKey = (e: KeyboardEvent, s: Site) => {
        const i = SITES.indexOf(s);
        let j = -1;
        if (e.key === "ArrowRight" || e.key === "ArrowDown") j = (i + 1) % 3;
        else if (e.key === "ArrowLeft" || e.key === "ArrowUp") j = (i + 2) % 3;
        else if (e.key === "Home") j = 0;
        else if (e.key === "End") j = 2;
        if (j < 0) return;
        e.preventDefault();
        choose(SITES[j]);
        tabRefs.current.get(SITES[j])?.focus();
    };

    const shift = pinCheck ? null : shiftForOut(draft);
    const outCallout = outHere.length > 0 && (
        <Callout
            tone="warn"
            title={S.outT}
            actions={
                <>
                    <Button size="sm" variant="primary" onClick={() => change((p) => printAgain(p))}>{S.outCheck}</Button>
                    {shift && <Button size="sm" variant="neutral" onClick={() => change(printShifted)}>{S.outShift}</Button>}
                </>
            }
        >
            <p className="m-0">{S.outD(site, axisWord(outHere[0].axis), paperName(page))}</p>
            {!shift && <p className="m-0 mt-1.5">{S.outShiftedAlready}</p>}
        </Callout>
    );

    const pickPast = (side: Side4) => {
        const axis: ReadingAxis = side === "left" || side === "right" ? "across" : "updown";
        set(site, axis, side === "left" || side === "up" ? -PAST_END_MM : PAST_END_MM);
    };

    const slider = (axis: ReadingAxis) => (
        <ReadingSlider
            key={`${site}-${axis}`}
            axis={axis}
            site={site}
            value={readings[site][axis === "across" ? 0 : 1]}
            onChange={(v) => set(site, axis, v)}
            pin={pin}
            inch={inch}
            touch={touch}
            past={!pinCheck && axis === "across" ? { sides: PAST_SIDES, onPick: pickPast } : null}
            warn={outAxes.has(axis) || isMarked(site, axis)}
            note={isMarked(site, axis) ? S.susMarked : undefined}
        />
    );

    return (
        <StepView footer={<Footer back={{ label: S.back, onClick: goBack }} primary={primary} />}>
            <StepHeading>{pinCheck ? S.pinReadTitle : S.w5Title}</StepHeading>
            <Lead>{pinCheck ? S.pinReadLead : pin ? S.w5LeadPin : S.w5LeadLight}</Lead>

            <div className="mt-[18px] flex items-center gap-3 max-[640px]:flex-wrap">
                <span aria-hidden="true" className={cx("flex size-[34px] shrink-0 items-center justify-center rounded-full border-2 border-gray-900 text-base font-bold dark:border-white", T1)}>{site}</span>
                <div className="min-w-0">
                    <h2 ref={siteHeading} tabIndex={-1} className={cx("m-0 text-sm font-semibold outline-none", T1)}>
                        <span className="sr-only">{site}: </span>{S.site[site]}
                    </h2>
                    <div className={cx("text-[13px]", T2)}>{S.siteCount(sitesRead(readings))}</div>
                </div>
                <div role="tablist" aria-label={S.sitesLabel} className="ml-auto flex gap-1.5 max-[640px]:ml-0 max-[640px]:w-full max-[640px]:[&>button]:flex-1">
                    {SITES.map((s) => {
                        const on = s === site;
                        const ok = siteComplete(readings, s) && siteInRange(readings, s);
                        const bad = !siteInRange(readings, s) || marked.some((m) => m.site === s);
                        return (
                            <button
                                key={s}
                                ref={(el) => {
                                    if (el) tabRefs.current.set(s, el);
                                    else tabRefs.current.delete(s);
                                }}
                                type="button"
                                role="tab"
                                id={`${panelId}-tab-${s}`}
                                aria-selected={on}
                                aria-controls={panelId}
                                tabIndex={on ? 0 : -1}
                                onClick={() => choose(s)}
                                onKeyDown={(e) => onTabKey(e, s)}
                                className={cx(
                                    "inline-flex h-8 min-w-[52px] items-center justify-center gap-1 rounded-lg border px-2.5 text-[13px] font-semibold max-[640px]:h-11",
                                    SURFACE, FOCUS,
                                    on ? cx(RING_ON, T1) : cx("border-gray-300 dark:border-gray-500", ok || bad ? T1 : T2),
                                )}
                            >
                                {bad ? <TriangleAlert className={cx("size-3.5", WARN_ICON)} aria-hidden="true" /> : ok ? <Check className="size-3.5" aria-hidden="true" /> : null}
                                {s}
                                {(ok || bad) && <span className="sr-only">{bad ? `, ${S.susMarked}` : `, ${S.stepDone}`}</span>}
                            </button>
                        );
                    })}
                </div>
            </div>

            <div
                id={panelId}
                role="tabpanel"
                aria-labelledby={`${panelId}-tab-${site}`}
                className="mt-3.5 grid grid-cols-[auto_1fr] items-start gap-4 max-[640px]:grid-cols-1"
            >
                <div className="max-[640px]:order-2">{slider("updown")}</div>
                <div className="flex min-w-0 flex-col gap-3.5 max-[640px]:contents">
                    <div className="min-w-0">
                        <Reveal reveal={outHere.length > 0 ? `${site}-${outHere.map((o) => o.side).join(",")}` : null}>
                            {outCallout && <div className="mb-3.5">{outCallout}</div>}
                        </Reveal>
                        {slider("across")}
                    </div>
                    <div className="grid grid-cols-[auto_1fr] items-start gap-4 max-[640px]:order-3 max-[640px]:grid-cols-[84px_1fr]">
                        <div className={cx("rounded-xl p-2.5", INSET)}>
                            <LandingMap page={page} model={model} exaggerate={factor} width={112} small badges={{ current: site, done, marked: marked.map((m) => m.site) }} />
                        </div>
                        <div className="min-w-0">
                            <div className={cx("mb-1.5 text-[13px] font-semibold", T1)}>{S.mapTitle}</div>
                            <div className={cx("rounded-lg border px-3 py-2.5 text-[13px]", SURFACE, LINE_SOFT, T1)} aria-live="polite">
                                {segments.map((sg, i) => (sg.bold ? <b key={i} className="font-semibold">{sg.text}</b> : <span key={i}>{sg.text}</span>))}
                            </div>
                            <Legend back={S.legendBackN(factor)} />
                            {pinCheck && (
                                <Reveal reveal={pinPasses(draft) ? "pass" : null}>
                                    {pinPasses(draft) && <Callout tone="ok" className="mt-2.5" title={S.pinPassD} />}
                                </Reveal>
                            )}
                            <div className={cx("mt-2.5 flex flex-col gap-1.5 text-xs", T2)}>
                                {pin ? (
                                    <span className="flex gap-2"><Pin className="mt-px size-3.5 shrink-0" aria-hidden="true" />{S.tipPin}</span>
                                ) : (
                                    <>
                                        <span className="flex gap-2"><Lightbulb className="mt-px size-3.5 shrink-0" aria-hidden="true" />{S.tipHalf}</span>
                                        <span className="flex gap-2"><Flashlight className="mt-px size-3.5 shrink-0" aria-hidden="true" />{S.tipTorch}</span>
                                    </>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </StepView>
    );
}

export function Legend({ back }: { back: string }) {
    return (
        <div className={cx("mt-2.5 flex flex-col gap-1 text-xs", T2)}>
            <span className="flex items-center gap-2">
                <i aria-hidden="true" className="block w-[18px] border-t-[1.5px] border-solid border-gray-500" />
                {S.legendFront}
            </span>
            <span className="flex items-center gap-2">
                <i aria-hidden="true" className="block w-[18px] border-t-[1.5px] border-dashed border-brand-500 dark:border-brand-400" />
                {back}
            </span>
        </div>
    );
}
