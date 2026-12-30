/** Step 3: print the test sheet. In manual mode, page 1 first, then Reinsert explains how to print page 2. */
import { useCallback, useId, useMemo } from "react";
import { Download, MoveHorizontal } from "lucide-react";
import { buildTestSheet, testSheetPages, type TestSheetOptions } from "@/helpers/duplex/sheets";
import type { ManualFeed } from "@/helpers/duplex/types";
import { ReinsertFigure } from "../../illustrations/ReinsertFigure";
import { PrintDialogFigure, TrayFigure } from "../../illustrations/figures";
import { T1, T2, cx } from "../classes";
import { chooseFeed, clearPreShift, isDownloaded, markDownloaded, printNext, reinsertNext, sheetKey } from "../flow";
import { paperName, preShiftWords } from "../format";
import { SheetFile } from "../SheetFile";
import { SheetPair } from "../SheetPreview";
import { S } from "../strings";
import { Button, Callout, FigureBox, Lead, NumberedList, OptionCard, StepHeading } from "../ui";
import { useFrame } from "../frameContext";
import { useRadioKeys } from "../useRadioKeys";
import { useSheetDownload } from "../useSheetDownload";
import { Footer, StepView } from "../WizardFrame";
import { useWizard } from "../wizardContext";

export function PrintStep() {
    const { answers } = useWizard();
    return answers.sub === "reinsert" ? <Reinsert /> : <PrintTestSheet />;
}

function PrintTestSheet() {
    const { draft, answers, change, page, inch, goBack } = useWizard();
    const { zoom } = useFrame();
    const manual = draft.duplex.mode === "manual";
    const ps = answers.preShift;
    const opts: TestSheetOptions = useMemo(
        () => ({ widthMm: page.widthMm, heightMm: page.heightMm, flip: draft.duplex.flip, preShift: ps }),
        [page.widthMm, page.heightMm, draft.duplex.flip, ps],
    );
    const built = useMemo(() => testSheetPages(opts), [opts]);
    const key = sheetKey("test", draft);
    const downloaded = isDownloaded(draft, key);
    const build = useCallback(() => buildTestSheet(opts), [opts]);
    const onDone = useCallback(() => change((p) => markDownloaded(p, key)), [change, key]);
    const { state, busy, download } = useSheetDownload(build, downloaded, onDone);

    const primary = downloaded
        ? { label: manual ? S.w3NextManual : S.w3Next, onClick: () => change(printNext) }
        : {
            label: <><Download className="size-4" aria-hidden="true" />{S.w3Download}</>,
            onClick: () => void download(),
            busy,
        };

    const flipLine = manual ? S.w3_3Manual : draft.duplex.flip === "short" ? S.w3_3Short : S.w3_3Long;
    return (
        <StepView footer={<Footer back={{ label: S.back, onClick: goBack }} primary={primary} />}>
            <StepHeading>{S.w3Title}</StepHeading>
            <Lead>{manual ? S.w3LeadManual : S.w3Lead}</Lead>
            <div className="mt-[22px] grid grid-cols-[300px_1fr] items-start gap-7 max-[1100px]:grid-cols-[260px_1fr] max-[640px]:grid-cols-1 max-[640px]:gap-5">
                <div className="flex min-w-0 flex-col gap-3.5 max-[640px]:order-2">
                    <FigureBox className="p-3.5">
                        <PrintDialogFigure className="h-auto w-full" />
                    </FigureBox>
                    <SheetPair pages={built.pages} caption={S.w3YouGet} onZoom={(i) => zoom(built.pages, i)} />
                </div>
                <div className="min-w-0">
                    {ps && (
                        <Callout
                            tone="info"
                            className="mb-3.5"
                            icon={<MoveHorizontal className={cx("size-4", T2)} aria-hidden="true" />}
                            title={S.shiftedT}
                            actions={<Button size="sm" variant="neutral" onClick={() => change(clearPreShift)}>{S.shiftedUndo}</Button>}
                        >
                            {S.shiftedD(preShiftWords(ps, inch))}
                        </Callout>
                    )}
                    <SheetFile fileName={built.fileName} state={state} onDownload={() => void download()} />
                    <div className={cx("mt-5 font-semibold", T1)}>{S.w3Set}</div>
                    <NumberedList
                        items={[
                            { title: <b className="font-semibold">{S.w3_1(paperName(page))}</b> },
                            { title: <b className="font-semibold">{S.w3_2}</b>, sub: S.w3_2Sub },
                            { title: <b className="font-semibold">{flipLine}</b>, sub: manual ? undefined : S.w3_3Sub },
                        ]}
                    />
                    <p className={cx("mt-4 mb-0 text-[13px]", T2)}>{S.w3Viewer}</p>
                </div>
            </div>
        </StepView>
    );
}

const FEEDS: readonly ManualFeed[] = ["front", "rear"];

function Reinsert() {
    const { draft, change, goBack } = useWizard();
    const feed = draft.duplex.manual?.feed ?? "front";
    const radio = useRadioKeys(FEEDS, feed, (f) => change((p) => chooseFeed(p, f)));
    const qId = useId();
    const front = feed === "front";
    return (
        <StepView
            footer={
                <Footer
                    back={{ label: S.back, onClick: goBack }}
                    primary={{ label: S.w3mNext, onClick: () => change(reinsertNext) }}
                />
            }
        >
            <StepHeading>{S.w3mTitle}</StepHeading>
            <Lead>{S.w3mLead}</Lead>
            <div id={qId} className={cx("mt-[18px] font-semibold", T1)}>{S.w3mQ}</div>
            <div role="radiogroup" aria-labelledby={qId} className="mt-2.5 grid grid-cols-2 gap-3.5 max-[760px]:grid-cols-1 max-[760px]:gap-2.5">
                <OptionCard layout="row" radio={radio("front")} on={front} pic={<TrayFigure feed="front" className="h-full w-full" />} title={S.w3mFrontT} desc={S.w3mFrontD} />
                <OptionCard layout="row" radio={radio("rear")} on={!front} pic={<TrayFigure feed="rear" className="h-full w-full" />} title={S.w3mRearT} desc={S.w3mRearD} />
            </div>
            <div className="mt-4 flex items-start gap-4 rounded-[10px] border border-gray-300 bg-gray-100 p-3.5 text-[13px] dark:border-gray-600 dark:bg-gray-800 max-[760px]:flex-col">
                <FigureBox className="w-[230px] shrink-0 bg-white p-1.5 dark:bg-gray-700 max-[760px]:w-full">
                    <ReinsertFigure feed={feed} className="h-auto w-full max-w-[260px]" />
                </FigureBox>
                <div className="min-w-0" aria-live="polite">
                    <div className={cx("text-sm font-semibold", T1)}>{front ? S.w3mFrontTitle : S.w3mRearTitle}</div>
                    <NumberedList
                        className="mt-2"
                        items={[
                            { title: front ? S.w3mFront1 : S.w3mRear1 },
                            { title: front ? S.w3mFront2 : S.w3mRear2 },
                            { title: <>{S.w3m3[0]}<b className="font-semibold">{S.w3m3[1]}</b>{S.w3m3[2]}</> },
                        ]}
                    />
                    <p className={cx("mt-2.5 mb-0", T2)}>{S.w3mNote}</p>
                </div>
            </div>
        </StepView>
    );
}
