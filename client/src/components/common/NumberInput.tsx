import { ChevronDown, ChevronUp, Minus, Plus } from "lucide-react";
import {
    forwardRef,
    useCallback,
    useEffect,
    useImperativeHandle,
    useRef,
} from "react";
import { TextInput } from "flowbite-react";
import type { TextInputProps } from "flowbite-react";

type NumberInputProps = Omit<TextInputProps, "ref"> & {
    min?: number;
    max?: number;
    step?: number;
    value?: number | string;
    defaultValue?: number | string;
    onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
    /**
     * Use a text field, so decimals have a dot in every browser language (a number field shows "2,5"
     * in some). The caller parses the text; the arrow keys and buttons still step it, within min and max.
     */
    decimalText?: boolean;
    /** Text mode: what a step puts in an empty or unreadable field */
    emptyValue?: number | string;
};

const decimalsOf = (v: number | string) => String(v).split(".")[1]?.length || 0;

/**
 * The text after one step in text mode. A value beyond a limit, or a step that would pass it, goes to
 * that limit; the typed decimals are kept (88.9 + 1 is 89.9, not 90).
 */
function stepText(text: string, delta: number, min: number | undefined, max: number | undefined, step: number, emptyValue: number | string | undefined): string | null {
    const t = text.trim().replace(",", ".");
    const current = t === "" ? NaN : Number(t);
    if (!Number.isFinite(current)) {
        if (emptyValue !== undefined && String(emptyValue) !== "") return String(emptyValue);
        if (typeof min === "number" && min > 0) return String(min);
        if (typeof max === "number" && max < 0) return String(max);
        return "0";
    }
    const next = current + delta;
    if (typeof max === "number" && (current > max || next > max)) return String(max);
    if (typeof min === "number" && (current < min || next < min)) return String(min);
    return String(parseFloat(next.toFixed(Math.min(6, Math.max(decimalsOf(step), decimalsOf(t))))));
}

export const NumberInput = forwardRef<HTMLInputElement, NumberInputProps>(
    ({ min, max, step = 1, className, onChange, decimalText = false, emptyValue, ...props }, ref) => {
        const innerRef = useRef<HTMLInputElement>(null);
        useImperativeHandle(ref, () => innerRef.current!);

        const intervalRef = useRef<NodeJS.Timeout | null>(null);
        const timeoutRef = useRef<NodeJS.Timeout | null>(null);

        const triggerChange = useCallback(() => {
            if (innerRef.current) {
                // For non-React listeners
                const nativeChange = new Event("change", { bubbles: true });
                const nativeInput = new Event("input", { bubbles: true });
                innerRef.current.dispatchEvent(nativeInput);
                innerRef.current.dispatchEvent(nativeChange);

                // React ignores these events when the value was set by script
                if (onChange) {
                    const syntheticEvent = {
                        target: innerRef.current,
                        currentTarget: innerRef.current,
                        bubbles: true,
                        cancelable: false,
                        defaultPrevented: false,
                        eventPhase: 3,
                        isTrusted: true,
                        nativeEvent: nativeChange,
                        persist: () => { },
                        preventDefault: () => { },
                        isDefaultPrevented: () => false,
                        stopPropagation: () => { },
                        isPropagationStopped: () => false,
                        type: 'change',
                    } as unknown as React.ChangeEvent<HTMLInputElement>;

                    onChange(syntheticEvent);
                }
            }
        }, [onChange]);

        const updateValue = useCallback(
            (delta: number) => {
                if (!innerRef.current) return;

                if (decimalText) {
                    const next = stepText(innerRef.current.value, delta, min, max, step, emptyValue);
                    if (next === null || next === innerRef.current.value) return;
                    innerRef.current.value = next;
                    triggerChange();
                    return;
                }

                const currentValue = parseFloat(innerRef.current.value.replace(",", ".")) || 0;
                const newValue = currentValue + delta;

                if (typeof min === "number" && newValue < min) return;
                if (typeof max === "number" && newValue > max) return;

                // Avoids floating point errors (0.1 + 0.2)
                const precision = step.toString().split(".")[1]?.length || 0;
                const rounded = parseFloat(newValue.toFixed(precision));

                innerRef.current.value = rounded.toString();
                triggerChange();
            },
            [min, max, step, triggerChange, decimalText, emptyValue]
        );

        const isSpinning = useRef(false);
        const ignoreMouseRef = useRef(false);

        const startSpin = useCallback(
            (delta: number) => {
                if (isSpinning.current) return;
                isSpinning.current = true;
                updateValue(delta);
                timeoutRef.current = setTimeout(() => {
                    intervalRef.current = setInterval(() => {
                        updateValue(delta);
                    }, 100);
                }, 800);
            },
            [updateValue]
        );

        const stopSpin = useCallback(() => {
            isSpinning.current = false;
            if (timeoutRef.current) clearTimeout(timeoutRef.current);
            if (intervalRef.current) clearInterval(intervalRef.current);
            timeoutRef.current = null;
            intervalRef.current = null;
        }, []);

        useEffect(() => {
            return () => stopSpin();
        }, [stopSpin]);

        // A text field has no native stepping with the arrow keys
        const { onKeyDown } = props;
        const handleKeyDown = useCallback(
            (e: React.KeyboardEvent<HTMLInputElement>) => {
                if (decimalText && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
                    e.preventDefault();
                    updateValue(e.key === "ArrowUp" ? step : -step);
                }
                onKeyDown?.(e);
            },
            [decimalText, onKeyDown, step, updateValue]
        );

        return (
            <div className={`relative group ${className || ""}`}>
                <TextInput
                    {...props}
                    ref={innerRef}
                    type={decimalText ? "text" : "number"}
                    inputMode={decimalText ? "decimal" : props.inputMode}
                    min={min}
                    max={max}
                    step={step}
                    onChange={onChange}
                    onKeyDown={handleKeyDown}
                    // Touch: two 44 px buttons side by side; mouse: small arrows
                    className="[&_input]:pr-8 pointer-coarse:[&_input]:pr-24 pointer-coarse:[&_input]:min-h-11 [&_input]:appearance-none [&_input]:[-moz-appearance:textfield] [&_input::-webkit-inner-spin-button]:appearance-none [&_input::-webkit-outer-spin-button]:appearance-none"
                />
                <div className="absolute right-1 top-1 bottom-1 w-8 flex flex-col opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity duration-200 pointer-coarse:inset-y-0 pointer-coarse:right-0 pointer-coarse:w-[88px] pointer-coarse:flex-row pointer-coarse:opacity-100!">
                    <button
                        type="button"
                        tabIndex={-1}
                        aria-label="Increase"
                        className="flex-1 hover:bg-gray-100 dark:hover:bg-gray-700 active:bg-gray-200 dark:active:bg-gray-600 active:translate-y-px text-gray-500 dark:text-gray-400 rounded-t-md flex items-center justify-center focus:outline-none transition-all touch-none pointer-coarse:rounded-none pointer-coarse:rounded-r-lg pointer-coarse:border-l pointer-coarse:border-gray-300 dark:pointer-coarse:border-gray-600"
                        onMouseDown={(e) => {
                            if (ignoreMouseRef.current) return;
                            e.preventDefault(); // keeps the focus
                            e.stopPropagation();
                            startSpin(step);
                        }}
                        onMouseUp={stopSpin}
                        onMouseLeave={stopSpin}
                        onTouchStart={(e) => {
                            ignoreMouseRef.current = true;
                            e.preventDefault(); // no scrolling, keeps the focus
                            e.stopPropagation();
                            startSpin(step);
                        }}
                        onTouchEnd={() => {
                            stopSpin();
                            // Outlasts the mouse events a browser emulates after a touch
                            setTimeout(() => {
                                ignoreMouseRef.current = false;
                            }, 500);
                        }}
                    >
                        <ChevronUp className="w-4 h-4 pointer-coarse:hidden" aria-hidden="true" />
                        <Plus className="hidden size-4 pointer-coarse:block" aria-hidden="true" />
                    </button>
                    <button
                        type="button"
                        tabIndex={-1}
                        aria-label="Decrease"
                        className="flex-1 hover:bg-gray-100 dark:hover:bg-gray-700 active:bg-gray-200 dark:active:bg-gray-600 active:translate-y-px text-gray-500 dark:text-gray-400 rounded-b-md flex items-center justify-center focus:outline-none transition-all touch-none pointer-coarse:order-first pointer-coarse:rounded-none pointer-coarse:border-l pointer-coarse:border-gray-300 dark:pointer-coarse:border-gray-600"
                        onMouseDown={(e) => {
                            if (ignoreMouseRef.current) return;
                            e.preventDefault(); // keeps the focus
                            e.stopPropagation();
                            startSpin(-step);
                        }}
                        onMouseUp={stopSpin}
                        onMouseLeave={stopSpin}
                        onTouchStart={(e) => {
                            ignoreMouseRef.current = true;
                            e.preventDefault(); // no scrolling, keeps the focus
                            e.stopPropagation();
                            startSpin(-step);
                        }}
                        onTouchEnd={() => {
                            stopSpin();
                            // Outlasts the mouse events a browser emulates after a touch
                            setTimeout(() => {
                                ignoreMouseRef.current = false;
                            }, 500);
                        }}
                    >
                        <ChevronDown className="w-4 h-4 pointer-coarse:hidden" aria-hidden="true" />
                        <Minus className="hidden size-4 pointer-coarse:block" aria-hidden="true" />
                    </button>
                </div>
            </div>
        );
    }
);

NumberInput.displayName = "NumberInput";
