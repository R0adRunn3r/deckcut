import { useId } from "react";
import { Checkbox, Label } from "flowbite-react";
import { HelpCircle } from "lucide-react";
import { useSettingsStore } from "@/store/settings";
import type { PrintingOption, PrintingOptionId } from "@/games/types";
import { AutoTooltip } from "../common/AutoTooltip";

const STORED: Record<PrintingOptionId, {
    read: (s: ReturnType<typeof useSettingsStore.getState>) => boolean | undefined;
    write: (value: boolean) => void;
}> = {
    excludeDigital: {
        read: (s) => s.excludeDigitalPrintings,
        write: (value) => useSettingsStore.getState().setExcludeDigitalPrintings(value),
    },
    includePromos: {
        read: (s) => s.includePromoPrintings,
        write: (value) => useSettingsStore.getState().setIncludePromoPrintings(value),
    },
};

/** For options whose game gives no hint of its own. */
const SHARED_HINTS: Record<PrintingOptionId, string> = {
    excludeDigital: "Skips printings that exist only in digital form when a paper one exists. Lines with a set are never changed.",
    includePromos: "When off, promotional printings are avoided if another printing exists. Lines with a set are never changed.",
};

function OptionField({ option, mobile, id }: { option: PrintingOption; mobile?: boolean; id: string }) {
    const value = useSettingsStore((s) => STORED[option.id].read(s)) ?? option.default;
    const hint = option.hint || SHARED_HINTS[option.id];
    const hintId = `${id}-hint`;
    return (
        <div className="flex items-center gap-2">
            <Checkbox
                id={id}
                checked={value}
                onChange={(e) => STORED[option.id].write(e.target.checked)}
                aria-describedby={hintId}
            />
            <Label htmlFor={id} className="flex-1 cursor-pointer text-sm font-normal">
                {option.label}
            </Label>
            <span id={hintId} className="sr-only">{hint}</span>
            <AutoTooltip content={hint} placement="top" tooltipClassName="w-64" mobile={mobile}>
                <HelpCircle
                    className="size-4 text-gray-400 hover:text-gray-500 dark:text-gray-500 dark:hover:text-gray-400"
                    aria-hidden="true"
                />
            </AutoTooltip>
        </div>
    );
}

/** Which printing is used for a line that names none. */
export function PrintingPreferencesFields({ options, mobile }: { options: readonly PrintingOption[]; mobile?: boolean }) {
    const id = useId();
    return (
        <fieldset className="space-y-1.5">
            <legend className="sr-only">Printing for lines that name none</legend>
            {options.map((option) => (
                <OptionField key={option.id} option={option} mobile={mobile} id={`${id}-${option.id}`} />
            ))}
        </fieldset>
    );
}
