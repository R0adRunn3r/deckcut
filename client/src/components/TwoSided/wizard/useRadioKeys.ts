import { useCallback, useRef, type KeyboardEvent } from "react";

/** Props to spread onto each radio's button. */
export interface RadioItemProps {
    role: "radio";
    "aria-checked": boolean;
    tabIndex: number;
    ref: (el: HTMLElement | null) => void;
    onClick: () => void;
    onKeyDown: (e: KeyboardEvent) => void;
}

/** Keyboard behaviour of the WAI-ARIA radio group: one tab stop, arrow keys move both the choice and the focus. */
export function useRadioKeys<T extends string | number>(options: readonly T[], value: T | null, onChange: (v: T) => void) {
    const refs = useRef(new Map<T, HTMLElement>());

    const move = useCallback((from: T, delta: number | "first" | "last") => {
        const i = options.indexOf(from);
        const n = options.length;
        const j = delta === "first" ? 0 : delta === "last" ? n - 1 : (i + delta + n) % n;
        const next = options[j];
        onChange(next);
        refs.current.get(next)?.focus();
    }, [options, onChange]);

    return useCallback((opt: T): RadioItemProps => ({
        role: "radio" as const,
        "aria-checked": value === opt,
        tabIndex: value === opt || (value === null && opt === options[0]) ? 0 : -1,
        ref: (el: HTMLElement | null) => {
            if (el) refs.current.set(opt, el);
            else refs.current.delete(opt);
        },
        onClick: () => onChange(opt),
        onKeyDown: (e: KeyboardEvent) => {
            const k = e.key;
            if (k === "ArrowRight" || k === "ArrowDown") move(opt, 1);
            else if (k === "ArrowLeft" || k === "ArrowUp") move(opt, -1);
            else if (k === "Home") move(opt, "first");
            else if (k === "End") move(opt, "last");
            else return;
            e.preventDefault();
        },
    }), [value, options, onChange, move]);
}
