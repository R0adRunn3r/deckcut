import { useId, useMemo, useState, type ReactNode } from "react";
import { Select } from "flowbite-react";
import { ChevronDown } from "lucide-react";
import { useSettingsStore } from "@/store/settings";
import { NumberInput } from "@/components/common";
import { useNormalizedInput } from "@/hooks/useInputHooks";
import { SourceBleedInput } from "@/components/CardEditorModal/SourceBleedInput";
import { BleedModeControl } from "@/components/CardEditorModal/BleedModeControl";
import { CONSTANTS } from "@/constants/commonConstants";
import { BLEED_FILLS, type BleedFill } from "@/helpers/bleedFill";
import { SwitchRow } from "@/components/TwoSided/common/ui";
import { focusRing, hintClass, labelClass } from "@/components/TwoSided/common/styles";
import { FillTypeChoice } from "@/components/BleedFill/FillTypeChoice";
import { ColorField } from "@/components/BleedFill/ColorField";
import { SmallRadios } from "@/components/BleedFill/SmallRadios";
import { projectFillControls, projectSolidPictureColour } from "@/components/BleedFill/cardFill";
import { bleedStrings as S, fillTypeStrings } from "@/components/BleedFill/strings";

const groupHeading = "text-[11px] font-semibold tracking-wider text-gray-600 uppercase dark:text-gray-300";

const fillOptions = (solidColor: string | null) =>
    BLEED_FILLS.map((t) => ({ value: t, title: fillTypeStrings[t].name, description: fillTypeStrings[t].suits, picture: t, solidColor }));

export function BleedSection() {
    const bleedEdgeWidth = useSettingsStore((state) => state.bleedEdgeWidth);
    const bleedEdge = useSettingsStore((state) => state.bleedEdge);
    const bleedEdgeUnit = useSettingsStore((state) => state.bleedEdgeUnit);
    const setBleedEdgeWidth = useSettingsStore((state) => state.setBleedEdgeWidth);
    const setBleedEdge = useSettingsStore((state) => state.setBleedEdge);
    const setBleedEdgeUnit = useSettingsStore((state) => state.setBleedEdgeUnit);

    const withBleedSourceAmount = useSettingsStore((state) => state.withBleedSourceAmount);
    const withBleedTargetMode = useSettingsStore((state) => state.withBleedTargetMode);
    const withBleedTargetAmount = useSettingsStore((state) => state.withBleedTargetAmount);
    const setWithBleedSourceAmount = useSettingsStore((state) => state.setWithBleedSourceAmount);
    const setWithBleedTargetMode = useSettingsStore((state) => state.setWithBleedTargetMode);
    const setWithBleedTargetAmount = useSettingsStore((state) => state.setWithBleedTargetAmount);

    const noBleedTargetMode = useSettingsStore((state) => state.noBleedTargetMode);
    const noBleedTargetAmount = useSettingsStore((state) => state.noBleedTargetAmount);
    const setNoBleedTargetMode = useSettingsStore((state) => state.setNoBleedTargetMode);
    const setNoBleedTargetAmount = useSettingsStore((state) => state.setNoBleedTargetAmount);

    const bleedFill = useSettingsStore((state) => state.bleedFill);
    const setBleedFill = useSettingsStore((state) => state.setBleedFill);
    const bleedSolidMode = useSettingsStore((state) => state.bleedSolidMode);
    const setBleedSolidMode = useSettingsStore((state) => state.setBleedSolidMode);
    const bleedSolidColor = useSettingsStore((state) => state.bleedSolidColor);
    const setBleedSolidColor = useSettingsStore((state) => state.setBleedSolidColor);
    const keepTransparency = useSettingsStore((state) => state.keepTransparency);
    const setKeepTransparency = useSettingsStore((state) => state.setKeepTransparency);

    const ids = useId();
    const bleedEdgeInput = useNormalizedInput(bleedEdgeWidth, (value) => setBleedEdgeWidth(value), { min: 0, max: 10 });
    const controls = projectFillControls({ bleedFill, bleedSolidMode }, bleedEdge);
    // The project's colour, or a neutral grey when each card takes its own border's colour
    const solidPictureColour = projectSolidPictureColour({ bleedSolidMode, bleedSolidColor });
    const options = useMemo(() => fillOptions(solidPictureColour), [solidPictureColour]);

    const changeUnit = (newUnit: "mm" | "in") => {
        if (newUnit !== bleedEdgeUnit) {
            // The width is converted: 1 mm becomes 0.039 in
            const converted = newUnit === "in" ? bleedEdgeWidth / CONSTANTS.MM_PER_IN : bleedEdgeWidth * CONSTANTS.MM_PER_IN;
            const rounded = parseFloat(converted.toFixed(newUnit === "in" ? 3 : 2));
            setBleedEdgeWidth(rounded);
            if (bleedEdgeInput.inputRef.current) bleedEdgeInput.inputRef.current.value = rounded.toString();
        }
        setBleedEdgeUnit(newUnit);
    };

    return (
        <div className="flex flex-col gap-4">
            <SwitchRow id="bleed-edge" checked={bleedEdge} onChange={setBleedEdge} label={S.section.switchLabel} hint={bleedEdge ? S.section.switchHint : S.section.offNote} />

            <div>
                <label htmlFor={`${ids}-width`} className={labelClass}>{S.section.width}</label>
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                    <NumberInput
                        id={`${ids}-width`}
                        ref={bleedEdgeInput.inputRef}
                        className="w-full"
                        step={0.1}
                        defaultValue={bleedEdgeInput.defaultValue}
                        onChange={bleedEdgeInput.handleChange}
                        onBlur={bleedEdgeInput.handleBlur}
                        disabled={!bleedEdge}
                    />
                    <Select
                        sizing="md"
                        aria-label={S.section.unit}
                        value={bleedEdgeUnit}
                        onChange={(e) => changeUnit(e.target.value as "mm" | "in")}
                        disabled={!bleedEdge}
                        className="w-full"
                    >
                        <option value="mm">mm</option>
                        <option value="in">in</option>
                    </Select>
                </div>
            </div>

            <div>
                <span id={`${ids}-type`} className={labelClass}>{S.section.typeLabel}</span>
                {!controls.typeEnabled && <p id={`${ids}-type-off`} className={`mt-0.5 ${hintClass}`}>{S.section.typeOff}</p>}
                <FillTypeChoice<BleedFill>
                    className="mt-1.5"
                    name={`${ids}-fill`}
                    labelledBy={`${ids}-type`}
                    describedBy={controls.typeEnabled ? undefined : `${ids}-type-off`}
                    value={bleedFill}
                    onChange={setBleedFill}
                    options={options}
                    disabled={!controls.typeEnabled}
                />
                {controls.showSource && (
                    <div className="mt-3 flex flex-col gap-2">
                        <span id={`${ids}-colour`} className={labelClass}>{S.solid.colourFrom}</span>
                        <SmallRadios
                            name={`${ids}-solid`}
                            labelledBy={`${ids}-colour`}
                            value={bleedSolidMode}
                            onChange={setBleedSolidMode}
                            disabled={!bleedEdge}
                            options={[
                                { value: "border", label: S.solid.fromBorder },
                                { value: "fixed", label: S.solid.oneForAll },
                            ]}
                        />
                        {controls.showColour ? (
                            <>
                                <ColorField value={bleedSolidColor} onChange={setBleedSolidColor} labelledBy={`${ids}-colour`} disabled={!bleedEdge} />
                                <p className={hintClass}>{S.solid.fixedHint}</p>
                            </>
                        ) : (
                            <p className={hintClass}>{S.solid.borderHint}</p>
                        )}
                    </div>
                )}
            </div>

            <SwitchRow id="keep-transparency" checked={keepTransparency} onChange={setKeepTransparency} label={S.section.keepLabel} hint={S.section.keepHint} />

            <div className="-mx-4 border-t border-gray-200 dark:border-gray-600" />
            <h4 className={groupHeading}>{S.section.sourcesHeading}</h4>

            <SourceGroup title={S.section.withBleed} hint={S.section.withBleedHint}>
                <SourceBleedInput
                    valueMm={withBleedSourceAmount}
                    onChangeMm={setWithBleedSourceAmount}
                    label={S.section.builtIn}
                    tooltip={S.section.builtInHint}
                />
                <div>
                    <span className={labelClass}>{S.section.targetLabel}</span>
                    <div className="mt-1.5">
                        <BleedModeControl
                            idPrefix="wb"
                            groupName="wb-target-mode"
                            mode={withBleedTargetMode}
                            onModeChange={setWithBleedTargetMode}
                            amount={withBleedTargetAmount}
                            onAmountChange={setWithBleedTargetAmount}
                            defaultLabel={S.section.sameAsAbove}
                            manualLabel={S.section.override}
                            noneLabel={S.section.none}
                        />
                    </div>
                </div>
            </SourceGroup>

            <SourceGroup title={S.section.withoutBleed} hint={S.section.withoutBleedHint}>
                <div>
                    <span className={labelClass}>{S.section.targetLabel}</span>
                    <div className="mt-1.5">
                        <BleedModeControl
                            idPrefix="nb"
                            groupName="nb-target-mode"
                            mode={noBleedTargetMode}
                            onModeChange={setNoBleedTargetMode}
                            amount={noBleedTargetAmount}
                            onAmountChange={setNoBleedTargetAmount}
                            defaultLabel={S.section.sameAsAbove}
                            manualLabel={S.section.override}
                            noneLabel={S.section.none}
                        />
                    </div>
                </div>
            </SourceGroup>
        </div>
    );
}

function SourceGroup({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
    const [open, setOpen] = useState(false);
    const id = useId();
    return (
        <div>
            <button
                type="button"
                aria-expanded={open}
                aria-controls={`${id}-body`}
                onClick={() => setOpen(!open)}
                className={`no-active-translate -mx-1 flex w-[calc(100%+0.5rem)] items-start justify-between gap-2 rounded-md px-1 py-1 text-left hover:bg-gray-200 dark:hover:bg-gray-600 ${focusRing}`}
            >
                <span className="min-w-0">
                    <span className="block text-sm font-medium text-gray-900 dark:text-white">{title}</span>
                    <span className="mt-0.5 block text-xs text-gray-600 dark:text-gray-300">{hint}</span>
                </span>
                <ChevronDown className={`mt-0.5 size-4 shrink-0 text-gray-700 transition-transform dark:text-gray-200 ${open ? "rotate-180" : ""}`} aria-hidden="true" />
            </button>
            {open && <div id={`${id}-body`} className="mt-3 flex flex-col gap-3">{children}</div>}
        </div>
    );
}
