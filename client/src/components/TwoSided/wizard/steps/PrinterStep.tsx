/** Step 1: how the printer prints on both sides. */
import { useId } from "react";
import { Info } from "lucide-react";
import { FlipFigure, ManualFigure } from "../../illustrations/figures";
import { INSET, T1, T2, cx } from "../classes";
import { choosePrinter, go, printerChoice, type PrinterChoice } from "../flow";
import { S } from "../strings";
import { Lead, OptionCard, Pill, StepHeading } from "../ui";
import { useRadioKeys } from "../useRadioKeys";
import { Footer, StepView } from "../WizardFrame";
import { useWizard } from "../wizardContext";

const CHOICES: readonly PrinterChoice[] = ["long", "short", "manual"];

export function PrinterStep() {
    const { draft, change, toWelcome } = useWizard();
    const value = printerChoice(draft);
    const radio = useRadioKeys(CHOICES, value, (c) => change((p) => choosePrinter(p, c)));
    const headId = useId();
    const fig = "h-full w-full";

    return (
        <StepView
            footer={<Footer back={{ label: S.back, onClick: toWelcome }} primary={{ label: S.next, onClick: () => change((p) => go(p, 2)) }} />}
        >
            <div id={headId}><StepHeading>{S.w1Title}</StepHeading></div>
            <Lead>{S.w1Lead}</Lead>
            <div role="radiogroup" aria-labelledby={headId} className="mt-[22px] grid grid-cols-3 gap-3.5 max-[640px]:grid-cols-1 max-[640px]:gap-2.5">
                <OptionCard radio={radio("long")} on={value === "long"} pic={<FlipFigure edge="long" className={fig} />} tag={<Pill>{S.w1Tag}</Pill>} title={S.w1LongT} desc={S.w1LongD} />
                <OptionCard radio={radio("short")} on={value === "short"} pic={<FlipFigure edge="short" className={fig} />} title={S.w1ShortT} desc={S.w1ShortD} />
                <OptionCard radio={radio("manual")} on={value === "manual"} pic={<ManualFigure className={fig} />} title={S.w1ManualT} desc={S.w1ManualD} />
            </div>
            <div className={cx("mt-[18px] flex gap-2.5 rounded-[10px] px-3.5 py-3 text-[13px] leading-snug", INSET, T2)}>
                <Info className="mt-px size-4 shrink-0" aria-hidden="true" />
                <p className="m-0">
                    <b className={cx("font-semibold", T1)}>{S.w1HelpB}</b>{" "}
                    {S.w1Help[0]}<i>{S.w1Help[1]}</i>{S.w1Help[2]}<i>{S.w1Help[3]}</i>{S.w1Help[4]}
                </p>
            </div>
        </StepView>
    );
}
