import { useCallback, useEffect, useRef, useState } from "react";

/** Numeric input that accepts a decimal comma, strips leading zeros and clamps to min/max. */
export const useNormalizedInput = (
    initialValue: number,
    onValueChange: (value: number) => void,
    options: { min?: number; max?: number; isInteger?: boolean } = {}
) => {
    const inputRef = useRef<HTMLInputElement>(null);
    const { min, max, isInteger } = options;

    const normalizeValue = useCallback((value: string): string => {
        if (!value.trim()) return ""; // keep the field empty while typing

        const normalized = value.replace(",", ".");

        if (normalized !== "0" && !normalized.startsWith("0.")) {
            return normalized.replace(/^0+(?=\d)/, "");
        }

        return normalized;
    }, []);

    const [warning, setWarning] = useState<string | null>(null);
    const warningTimeoutRef = useRef<NodeJS.Timeout | null>(null);

    const handleChange = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => {
            const value = e.target.value;
            const normalized = normalizeValue(value);
            let finalValue = normalized;

            if (normalized.trim()) {
                let numValue = isInteger
                    ? parseInt(normalized, 10)
                    : parseFloat(normalized);

                if (!isNaN(numValue)) {
                    let clamped = false;
                    if (typeof min === "number" && numValue < min) {
                        numValue = min;
                        clamped = true;
                    }
                    if (typeof max === "number" && numValue > max) {
                        numValue = max;
                        clamped = true;
                    }

                    if (clamped) {
                        setWarning(`Value limited to ${min !== undefined && numValue === min ? min : max}`);
                        if (warningTimeoutRef.current) clearTimeout(warningTimeoutRef.current);
                        warningTimeoutRef.current = setTimeout(() => setWarning(null), 2000);
                    }

                    onValueChange(numValue);

                    const parsedOriginal = isInteger ? parseInt(normalized, 10) : parseFloat(normalized);
                    if (numValue !== parsedOriginal) {
                        finalValue = numValue.toString();
                    }
                }
            }

            if (finalValue !== value) {
                e.target.value = finalValue;
            }
        },
        [normalizeValue, onValueChange, isInteger, min, max]
    );

    const handleBlur = useCallback(
        (e: React.FocusEvent<HTMLInputElement>) => {
            const value = e.target.value;
            if (!value.trim()) {
                // The placeholder holds the current value
                const placeholder = e.target.placeholder;
                e.target.value = placeholder;
                const numValue = isInteger
                    ? parseInt(placeholder, 10)
                    : parseFloat(placeholder);
                onValueChange(isNaN(numValue) ? (isInteger ? 1 : 0) : numValue);
            } else {
                let numValue = isInteger
                    ? parseInt(value, 10)
                    : parseFloat(value);
                if (!isNaN(numValue)) {
                    if (typeof min === "number") numValue = Math.max(min, numValue);
                    if (typeof max === "number") numValue = Math.min(max, numValue);
                    e.target.value = numValue.toString();
                    onValueChange(numValue);
                }
            }
        },
        [onValueChange, isInteger, min, max]
    );

    useEffect(() => {
        if (inputRef.current) {
            const currentString = inputRef.current.value;
            const parsedCurrent = isInteger ? parseInt(currentString, 10) : parseFloat(currentString);
            const isFocused = document.activeElement === inputRef.current;

            if (isFocused) {
                // While typing, leave intermediate text such as "" or "1." alone
                if (!isNaN(parsedCurrent) && parsedCurrent !== initialValue) {
                    inputRef.current.value = initialValue.toString();
                }
            } else {
                if (currentString !== initialValue.toString()) {
                    inputRef.current.value = initialValue.toString();
                }
            }
        }
    }, [initialValue, isInteger]);

    useEffect(() => {
        return () => {
            if (warningTimeoutRef.current) clearTimeout(warningTimeoutRef.current);
        };
    }, []);

    return {
        inputRef,
        handleChange,
        handleBlur,
        defaultValue: initialValue,
        warning,
    };
};

/** Like useNormalizedInput, but allows negative values and has no limits. */
export const usePositionInput = (
    initialValue: number,
    onValueChange: (value: number) => void
) => {
    const inputRef = useRef<HTMLInputElement>(null);

    const normalizeValue = useCallback((value: string): string => {
        if (!value.trim()) return ""; // keep the field empty while typing

        const isNegative = value.startsWith("-");
        const cleanValue = value.replace(/^-/, "");

        const normalized = cleanValue.replace(",", ".");

        let cleaned = normalized;
        if (cleaned !== "0" && !cleaned.startsWith("0.")) {
            cleaned = cleaned.replace(/^0+(?=\d)/, "");
        }

        return isNegative ? `-${cleaned}` : cleaned;
    }, []);

    const handleChange = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => {
            const value = e.target.value;
            const normalized = normalizeValue(value);

            if (normalized !== value) {
                e.target.value = normalized;
            }

            if (normalized.trim()) {
                const numValue = parseFloat(normalized);
                if (!isNaN(numValue)) {
                    onValueChange(numValue);
                }
            }
        },
        [normalizeValue, onValueChange]
    );

    const handleBlur = useCallback(
        (e: React.FocusEvent<HTMLInputElement>) => {
            const value = e.target.value;
            if (!value.trim()) {
                // The placeholder holds the current value
                const placeholder = e.target.placeholder;
                e.target.value = placeholder;
                const numValue = parseFloat(placeholder);
                onValueChange(isNaN(numValue) ? 0 : numValue);
            }
        },
        [onValueChange]
    );

    useEffect(() => {
        if (inputRef.current) {
            const currentString = inputRef.current.value;
            const parsedCurrent = parseFloat(currentString);
            const isFocused = document.activeElement === inputRef.current;

            if (isFocused) {
                if (!isNaN(parsedCurrent) && parsedCurrent !== initialValue) {
                    inputRef.current.value = initialValue.toString();
                }
            } else {
                if (currentString !== initialValue.toString()) {
                    inputRef.current.value = initialValue.toString();
                }
            }
        }
    }, [initialValue]);

    return {
        inputRef,
        handleChange,
        handleBlur,
        defaultValue: initialValue.toString(),
    };
};
