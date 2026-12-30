import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { Minus, Plus } from "lucide-react";
import { focusRing } from "./styles";

/** Like toFixed, but never "-0.00". */
function fixed(v: number, decimals: number): string {
    const s = v.toFixed(decimals);
    return Number(s) === 0 ? (0).toFixed(decimals) : s;
}

export interface NumberFieldProps {
    label: string;
    value: number;
    /** Receives a value within [min, max], rounded to `decimals` */
    onCommit: (value: number) => void;
    step: number;
    min: number;
    max: number;
    decimals?: number;
    /** The value in a second unit, shown under the field ("= 0.05 in") */
    note?: string;
    describedBy?: string;
    increaseLabel: string;
    decreaseLabel: string;
    id?: string;
}

/** Number input with step buttons. Typed text is committed on blur or Enter; Escape discards it. */
export function NumberField({ label, value, onCommit, step, min, max, decimals = 2, note, describedBy, increaseLabel, decreaseLabel, id }: NumberFieldProps) {
    const auto = useId();
    const inputId = id ?? `${auto}-input`;
    const noteId = `${auto}-note`;
    const [draft, setDraft] = useState<string | null>(null);
    const shown = draft ?? fixed(value, decimals);

    // A value changed elsewhere replaces a stale draft
    useEffect(() => { setDraft(null); }, [value]);

    const clamp = (v: number) => Number(Math.min(max, Math.max(min, v)).toFixed(decimals));

    const commit = (raw: string) => {
        setDraft(null);
        // The field shows a rounded value: leaving it unedited must not round the stored one
        if (raw.trim() === fixed(value, decimals)) return;
        const v = Number(raw.trim().replace(",", "."));
        if (raw.trim() === "" || !Number.isFinite(v)) return;
        const next = clamp(v);
        if (next !== value) onCommit(next);
    };
    const nudge = (delta: number) => {
        const current = draft !== null && Number.isFinite(Number(draft.replace(",", "."))) ? Number(draft.replace(",", ".")) : value;
        setDraft(null);
        const next = clamp(current + delta);
        if (next !== value) onCommit(next);
    };
    const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        const big = e.shiftKey ? 10 : 1;
        if (e.key === "ArrowUp") { e.preventDefault(); nudge(step * big); }
        else if (e.key === "ArrowDown") { e.preventDefault(); nudge(-step * big); }
        else if (e.key === "PageUp") { e.preventDefault(); nudge(step * 10); }
        else if (e.key === "PageDown") { e.preventDefault(); nudge(-step * 10); }
        else if (e.key === "Enter") { e.preventDefault(); commit(e.currentTarget.value); }
        else if (e.key === "Escape" && draft !== null) { e.preventDefault(); e.stopPropagation(); setDraft(null); }
    };

    const stepButton = `no-active-translate flex w-8 max-sm:w-11 pointer-coarse:w-11 shrink-0 items-center justify-center text-gray-600 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-40 disabled:hover:bg-transparent dark:text-gray-300 dark:hover:bg-gray-600 dark:hover:text-white ${focusRing}`;
    const described = [note ? noteId : null, describedBy].filter(Boolean).join(" ") || undefined;

    return (
        <div className="min-w-0">
            <label htmlFor={inputId} className="mb-1 block text-xs font-medium text-gray-900 dark:text-white">{label}</label>
            <div className="flex h-9 overflow-hidden rounded-lg max-sm:h-11 pointer-coarse:h-11 border border-gray-300 bg-gray-50 focus-within:border-blue-500 focus-within:ring-1 focus-within:ring-blue-500 dark:border-gray-600 dark:bg-gray-700 dark:focus-within:border-blue-400 dark:focus-within:ring-blue-400">
                <button type="button" tabIndex={-1} aria-label={decreaseLabel} className={`${stepButton} border-r border-gray-300 dark:border-gray-600`} disabled={value <= min} onClick={() => nudge(-step)}>
                    <Minus className="size-3.5" aria-hidden="true" />
                </button>
                <input
                    id={inputId}
                    type="text"
                    inputMode="decimal"
                    role="spinbutton"
                    aria-valuemin={min}
                    aria-valuemax={max}
                    aria-valuenow={value}
                    aria-describedby={described}
                    autoComplete="off"
                    spellCheck={false}
                    value={shown}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={(e) => commit(e.target.value)}
                    onKeyDown={onKeyDown}
                    className="w-full min-w-0 border-0 bg-transparent px-1 text-center text-sm text-gray-900 tabular-nums focus:ring-0 focus:outline-none dark:text-white"
                />
                <button type="button" tabIndex={-1} aria-label={increaseLabel} className={`${stepButton} border-l border-gray-300 dark:border-gray-600`} disabled={value >= max} onClick={() => nudge(step)}>
                    <Plus className="size-3.5" aria-hidden="true" />
                </button>
            </div>
            {note && <p id={noteId} className="mt-1 text-[11px] text-gray-600 tabular-nums dark:text-gray-300">{note}</p>}
        </div>
    );
}
