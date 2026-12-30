import { Label, Radio } from "flowbite-react";
import type { ReactNode } from "react";
import { SmartBleedInput } from "./SmartBleedInput";

interface BleedModeControlProps<T extends string> {
    idPrefix: string;
    groupName: string;
    mode: T;
    onModeChange: (mode: T) => void;

    defaultLabel?: ReactNode;

    amount: number;
    manualLabel?: ReactNode;
    onAmountChange: (val: number) => void;

    showNone?: boolean;
    noneLabel?: string;

    // The values of T for each option; required when T does not contain 'global', 'manual' and 'none'
    valueDefault?: T;
    valueManual?: T;
    valueNone?: T;
}

/** Unchecked radios stay visible on the dark panel */
const radioClass = "border-gray-400 dark:border-gray-400";

export function BleedModeControl<T extends string>({
    idPrefix,
    groupName,
    mode,
    onModeChange,
    defaultLabel = 'Use Global Bleed Width',
    amount,
    manualLabel = 'Override',
    onAmountChange,
    showNone = true,
    noneLabel = 'No Bleed',
    valueDefault = 'global' as T,
    valueManual = 'manual' as T,
    valueNone = 'none' as T
}: BleedModeControlProps<T>) {
    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
                <Radio
                    className={radioClass}
                    id={`${idPrefix}-default`}
                    name={groupName}
                    checked={mode === valueDefault}
                    onChange={() => onModeChange(valueDefault)}
                />
                <Label htmlFor={`${idPrefix}-default`}>
                    {defaultLabel}
                </Label>
            </div>

            <div className="flex items-center gap-2">
                <Radio
                    className={radioClass}
                    id={`${idPrefix}-manual`}
                    name={groupName}
                    checked={mode === valueManual}
                    onChange={() => onModeChange(valueManual)}
                />
                <Label htmlFor={`${idPrefix}-manual`}>{manualLabel}</Label>
            </div>

            {mode === valueManual && (
                <div className="ml-6">
                    <SmartBleedInput
                        valueMm={amount}
                        onChangeMm={onAmountChange}
                    />
                </div>
            )}

            {showNone && (
                <div className="flex items-center gap-2">
                    <Radio
                        className={radioClass}
                        id={`${idPrefix}-none`}
                        name={groupName}
                        checked={mode === valueNone}
                        onChange={() => onModeChange(valueNone)}
                    />
                    <Label htmlFor={`${idPrefix}-none`}>{noneLabel}</Label>
                </div>
            )}
        </div>
    );
}
