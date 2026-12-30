import type { BleedFill } from "@/helpers/bleedFill";
import { FillPicture } from "./FillPicture";

export interface FillOption<T extends string> {
    value: T;
    title: string;
    description: string;
    picture: BleedFill;
    /** Colour of a solid picture; neutral grey when absent */
    solidColor?: string | null;
    /** Spans both columns of a two-column layout */
    wide?: boolean;
}

/** Radio group of bleed types. The selected row has a dot as well as a ring, so it does not rely on colour alone. */
export function FillTypeChoice<T extends string>({ name, labelledBy, value, onChange, options, disabled = false, describedBy, className = "" }: {
    name: string;
    labelledBy: string;
    value: T;
    onChange: (value: T) => void;
    options: Array<FillOption<T>>;
    disabled?: boolean;
    describedBy?: string;
    className?: string;
}) {
    return (
        <div role="radiogroup" aria-labelledby={labelledBy} aria-describedby={describedBy} aria-disabled={disabled || undefined} className={`grid gap-2 ${className}`}>
            {options.map((o) => {
                const checked = o.value === value;
                return (
                    <label
                        key={o.value}
                        className={[
                            "flex items-center gap-3 rounded-[10px] border bg-white p-2 transition-colors dark:bg-gray-700",
                            o.wide ? "sm:col-span-2" : "",
                            "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-blue-500 dark:has-[:focus-visible]:outline-blue-400",
                            checked ? "border-blue-500 ring-1 ring-blue-500 dark:border-blue-400 dark:ring-blue-400" : "border-gray-200 dark:border-gray-600",
                            disabled ? "cursor-not-allowed opacity-55" : checked ? "cursor-default" : "cursor-pointer hover:border-gray-400 dark:hover:border-gray-500",
                        ].join(" ")}
                    >
                        <input
                            type="radio"
                            name={name}
                            value={o.value}
                            checked={checked}
                            disabled={disabled}
                            onChange={() => onChange(o.value)}
                            className="sr-only"
                        />
                        <FillPicture type={o.picture} solidColor={o.solidColor} className="h-[52px] w-[72px] shrink-0 rounded-md ring-1 ring-gray-200 dark:ring-gray-600" />
                        <span className="min-w-0 flex-1">
                            <span className="block text-sm font-semibold text-gray-900 dark:text-white">{o.title}</span>
                            <span className="mt-0.5 block text-xs text-gray-600 dark:text-gray-300">{o.description}</span>
                        </span>
                        <span
                            aria-hidden="true"
                            className={`size-4 shrink-0 self-start rounded-full border bg-white dark:bg-gray-700 ${checked ? "border-[5px] border-blue-600 dark:border-blue-400" : "border-gray-400 dark:border-gray-400"}`}
                        />
                    </label>
                );
            })}
        </div>
    );
}
