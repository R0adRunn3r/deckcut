/** Step 2: the paper. Its size comes from the project; its thickness decides the reading method, a lamp or a pin. */
import { useId } from "react";
import { FileText } from "lucide-react";
import { sheetsFitPage } from "@/helpers/duplex/model";
import { paperInfo } from "@/helpers/duplex/profile";
import type { ReadingMethod } from "@/helpers/duplex/types";
import { useSettingsStore } from "@/store/settings";
import { LampFigure, PinFigure } from "../../illustrations/figures";
import { INSET, LINE, RING_WARN, T1, T2, cx } from "../classes";
import { chooseReading, go, paperNext } from "../flow";
import { orientationWord, paperDims, paperName } from "../format";
import { S } from "../strings";
import { Button, Callout, Hint, Label, Lead, OptionCard, StepHeading } from "../ui";
import { useRadioKeys } from "../useRadioKeys";
import { Footer, StepView } from "../WizardFrame";
import { switchProjectPage } from "../projectPage";
import { useWizard } from "../wizardContext";

const METHODS: readonly ReadingMethod[] = ["light", "pin"];

export function PaperStep() {
    const { draft, change, projectPage, recal } = useWizard();
    const unit = useSettingsStore((s) => s.pageSizeUnit);
    const page = recal ? { widthMm: draft.paper.widthMm, heightMm: draft.paper.heightMm } : projectPage;
    const fits = sheetsFitPage(page);
    const value = draft.paper.reading;
    const radio = useRadioKeys(METHODS, value, (m) => change((p) => chooseReading(p, m)));
    const thickId = useId();
    const name = paperName(page);
    const info = paperInfo(page.widthMm, page.heightMm);
    const bigger: "A4" | "Letter" = unit === "in" ? "Letter" : "A4";
    const other = bigger === "A4" ? "Letter" : "A4";
    const fig = "h-full w-full";

    return (
        <StepView
            footer={
                <Footer
                    back={{ label: S.back, onClick: () => change((p) => go(p, 1)) }}
                    primary={{ label: S.next, disabled: !fits, onClick: () => change((p) => paperNext(p, projectPage)) }}
                />
            }
        >
            <StepHeading>{S.w2Title}</StepHeading>
            <Lead>{S.w2Lead}</Lead>

            <div className="mt-[22px] max-w-[420px]">
                <Label>{S.w2Size}</Label>
                <div
                    className={cx("mt-1.5 flex items-center gap-3 rounded-lg border px-3 py-2.5", INSET, fits ? LINE : RING_WARN)}
                    aria-describedby="two-sided-paper-hint"
                >
                    <FileText className={cx("size-5 shrink-0", T2)} aria-hidden="true" />
                    <div className="min-w-0">
                        <div className={cx("text-sm font-semibold", T1)}>{`${info.name}, ${orientationWord(page)}`}</div>
                        <div className={cx("text-xs", T2)}>{paperDims(page)}</div>
                    </div>
                </div>
                <Hint id="two-sided-paper-hint">
                    {recal ? S.w2SizeRecal(name) : <>{S.w2SizeHint(name)} {fits && S.w2SizeOther}</>}
                </Hint>
            </div>

            {fits ? (
                <>
                    <Label id={thickId} className="mt-[22px]">{S.w2Thick}</Label>
                    <div role="radiogroup" aria-labelledby={thickId} className="mt-2 grid grid-cols-2 gap-3.5 max-[640px]:grid-cols-1 max-[640px]:gap-2.5">
                        <OptionCard radio={radio("light")} on={value === "light"} pic={<LampFigure className={fig} />} title={S.w2LightT} desc={S.w2LightD} />
                        <OptionCard radio={radio("pin")} on={value === "pin"} pic={<PinFigure className={fig} />} title={S.w2PinT} desc={S.w2PinD} />
                    </div>
                </>
            ) : (
                <Callout
                    tone="warn"
                    className="mt-[22px] max-w-[640px]"
                    title={S.smallT}
                    actions={
                        <>
                            <Button size="sm" variant="primary" onClick={() => switchProjectPage(bigger)}>{S.smallUse(bigger)}</Button>
                            <Button size="sm" variant="neutral" onClick={() => switchProjectPage(other)}>{S.smallUseShort(other)}</Button>
                        </>
                    }
                >
                    <p className="m-0">{S.smallD(info.name === "Custom" ? paperDims(page) : `${name} (${paperDims(page)})`)}</p>
                    <p className="m-0 mt-1.5">{S.smallHow}</p>
                </Callout>
            )}
        </StepView>
    );
}
