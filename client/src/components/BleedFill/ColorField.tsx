import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { normaliseHexColor } from "@/helpers/bleedFill";
import { focusRing } from "@/components/TwoSided/common/styles";
import { bleedStrings as S } from "./strings";

const PRESETS = [
    { name: S.colour.black, hex: "#000000" },
    { name: S.colour.white, hex: "#ffffff" },
];

/** Colour picker, hex field and presets. `onChange` fires once per finished edit, not on every step of a drag. */
export function ColorField({ value, onChange, labelledBy, disabled = false }: {
    value: string;
    onChange: (hex: string) => void;
    labelledBy?: string;
    disabled?: boolean;
}) {
    const id = useId();
    const pickerRef = useRef<HTMLInputElement>(null);
    const [live, setLive] = useState<string | null>(null);
    const [draft, setDraft] = useState<string | null>(null);
    const [invalid, setInvalid] = useState(false);
    const shown = live ?? value;
    const onChangeRef = useRef(onChange);
    useEffect(() => { onChangeRef.current = onChange; }, [onChange]);

    // The native "change" event fires once, when the user is done; React's onChange fires on every step
    useEffect(() => {
        const el = pickerRef.current;
        if (!el) return;
        const done = () => {
            const hex = normaliseHexColor(el.value);
            setLive(null);
            if (hex) onChangeRef.current(hex);
        };
        el.addEventListener("change", done);
        return () => el.removeEventListener("change", done);
    }, []);

    const commit = (text: string) => {
        setDraft(null);
        if (text.trim() === "") { setInvalid(false); return; }
        const hex = normaliseHexColor(text);
        if (!hex) { setInvalid(true); return; }
        setInvalid(false);
        if (hex !== value) onChange(hex);
    };
    const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter") { e.preventDefault(); commit(e.currentTarget.value); }
        else if (e.key === "Escape" && draft !== null) { e.preventDefault(); e.stopPropagation(); setDraft(null); setInvalid(false); }
    };

    return (
        <div role="group" aria-labelledby={labelledBy} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
                <input
                    ref={pickerRef}
                    type="color"
                    aria-label={S.colour.choose}
                    value={shown}
                    disabled={disabled}
                    onChange={(e) => setLive(e.target.value)}
                    className={`h-9 w-11 shrink-0 cursor-pointer rounded-lg border border-gray-300 bg-white p-0.5 disabled:cursor-not-allowed dark:border-gray-500 dark:bg-gray-700 [&::-webkit-color-swatch]:rounded-md [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-moz-color-swatch]:rounded-md [&::-moz-color-swatch]:border-0 ${focusRing}`}
                />
                <label htmlFor={`${id}-hex`} className="sr-only">{S.colour.hex}</label>
                <input
                    id={`${id}-hex`}
                    type="text"
                    inputMode="text"
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={7}
                    disabled={disabled}
                    value={draft ?? shown}
                    aria-invalid={invalid || undefined}
                    aria-describedby={invalid ? `${id}-err` : undefined}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={(e) => commit(e.target.value)}
                    onKeyDown={onKey}
                    className="h-9 w-[5.5rem] rounded-lg border border-gray-300 bg-gray-50 px-2.5 font-mono text-sm text-gray-900 uppercase focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                />
                <span className="sr-only" aria-live="polite">{S.colour.swatch(shown)}</span>
                <div role="group" aria-label={S.colour.presets} className="flex items-center gap-1.5">
                    {PRESETS.map((p) => {
                        const on = p.hex === value;
                        return (
                            <button
                                key={p.hex}
                                type="button"
                                disabled={disabled}
                                aria-pressed={on}
                                aria-label={S.colour.named(p.name, p.hex)}
                                onClick={() => { setDraft(null); setInvalid(false); if (!on) onChange(p.hex); }}
                                className={`no-active-translate inline-flex h-9 items-center gap-1.5 rounded-lg border px-2 text-xs font-medium text-gray-900 disabled:cursor-not-allowed disabled:opacity-60 dark:text-white ${on ? "border-blue-500 ring-1 ring-blue-500 dark:border-blue-400 dark:ring-blue-400" : "border-gray-300 hover:bg-gray-100 dark:border-gray-500 dark:hover:bg-gray-600"} ${focusRing}`}
                            >
                                <span aria-hidden="true" className="size-4 rounded-full border border-gray-400" style={{ backgroundColor: p.hex }} />
                                {p.name}
                            </button>
                        );
                    })}
                </div>
            </div>
            {invalid && <p id={`${id}-err`} className="text-xs font-medium text-yellow-800 dark:text-yellow-200">{S.colour.invalid}</p>}
        </div>
    );
}
