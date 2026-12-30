import { useMemo } from "react";
import { Select } from "flowbite-react";
import { Droplet } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { ToggleButtonGroup } from "@/components/common";
import { useSettingsStore, type TwoSidedBackGuides, type TwoSidedBacks } from "@/store/settings";
import type { PageSize } from "@/helpers/duplex/model";
import type { CardOption } from "@/types";
import { hintClass, labelClass, linkButton } from "../common/styles";
import { revealSettingsSection } from "./reveal";
import { inches, isInchPaper, trim } from "../common/format";
import { ADVISED_BLEED_MM, bleedAdvice } from "./bleedAdvice";
import { panelStrings as S } from "./strings";

const GUIDES: Array<{ id: TwoSidedBackGuides; label: string }> = [
    { id: "hide", label: S.guides.fronts },
    { id: "only", label: S.guides.backs },
    { id: "show", label: S.guides.both },
];
/** Card backs, the side that carries the cut guides, and the bleed advice when it applies. */
export function BackOptions({ page, cards }: { page: PageSize; cards: CardOption[] }) {
    const backs = useSettingsStore((s) => s.twoSidedBacks);
    const setBacks = useSettingsStore((s) => s.setTwoSidedBacks);
    const guides = useSettingsStore((s) => s.twoSidedBackGuides);
    const setGuides = useSettingsStore((s) => s.setTwoSidedBackGuides);
    const guidesOff = useSettingsStore((s) => s.perCardGuideStyle === "none" && s.cutLineStyle === "none" && s.registrationMarks === "none");
    return (
        <>
            <div>
                <label htmlFor="two-sided-backs" className={labelClass}>{S.backs.label}</label>
                <Select id="two-sided-backs" className="mt-1.5" value={backs} onChange={(e) => setBacks(e.target.value as TwoSidedBacks)}>
                    <option value="own">{S.backs.own}</option>
                    <option value="same">{S.backs.one}</option>
                    <option value="blank">{S.backs.blank}</option>
                </Select>
            </div>
            <div>
                <span id="two-sided-guides-label" className={labelClass}>{S.guides.label}</span>
                <ToggleButtonGroup className="mt-1.5" options={GUIDES} value={guides} onChange={setGuides} ariaLabelledBy="two-sided-guides-label" />
                <p className={`mt-1.5 ${hintClass}`} aria-live="polite">
                    {guidesOff
                        ? S.guides.off
                        : <>{guides === "only" ? S.guides.hintBacks : guides === "show" ? S.guides.hintBoth : S.guides.hintFronts} {S.guides.where}</>}{" "}
                    <button type="button" className={`${linkButton} font-normal`} onClick={() => revealSettingsSection("guides")}>{S.guides.whereLink}</button>.
                </p>
            </div>
            <BleedNote page={page} cards={cards} ownBacks={backs === "own"} />
        </>
    );
}

/**
 * Advice shown when cards print with too little bleed. It links to the Bleed section instead of changing
 * the value here, because a wider bleed widens the grid and can take a row off the page.
 */
function BleedNote({ page, cards, ownBacks }: { page: PageSize; cards: CardOption[]; ownBacks: boolean }) {
    const bleed = useSettingsStore(useShallow((s) => ({
        bleedEdge: s.bleedEdge,
        bleedEdgeWidth: s.bleedEdgeWidth,
        bleedEdgeUnit: s.bleedEdgeUnit,
        withBleedTargetMode: s.withBleedTargetMode,
        withBleedTargetAmount: s.withBleedTargetAmount,
        noBleedTargetMode: s.noBleedTargetMode,
        noBleedTargetAmount: s.noBleedTargetAmount,
    })));
    const advice = useMemo(() => bleedAdvice(cards, bleed, ownBacks), [cards, bleed, ownBacks]);
    if (!advice) return null;
    const inch = isInchPaper(page);
    const length = (mm: number) => `${trim(mm)} mm${inch ? ` (${inches(mm)})` : ""}`;
    const what = advice.kind === "off"
        ? (advice.some ? S.bleedAdvice.someOff : S.bleedAdvice.off)
        : (advice.some ? S.bleedAdvice.someLow(length(advice.mm)) : S.bleedAdvice.low(length(advice.mm)));
    return (
        <p className={`flex gap-2 ${hintClass}`} role="note">
            <Droplet className="mt-0.5 size-3.5 shrink-0 text-gray-500 dark:text-gray-300" aria-hidden="true" />
            <span>
                {what} {S.bleedAdvice.why(length(ADVISED_BLEED_MM))}{" "}
                <button type="button" className={`${linkButton} font-normal`} onClick={() => revealSettingsSection("bleed")}>{S.bleedAdvice.link}</button>.
            </span>
        </p>
    );
}
