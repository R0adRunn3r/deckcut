import { memo, useState, useEffect } from 'react';
import { AutoTooltip } from './AutoTooltip';

interface StyledSliderProps {
    label: string;
    value: number;
    onChange: (value: number) => void;
    min: number;
    max: number;
    step?: number;
    displayValue?: string;
    defaultValue?: number;
    /** Typed values are divided by this: 100 when 0.5 is shown as "50%" */
    displayMultiplier?: number;
    /** Sets the decimals shown in the text field; defaults to `step` */
    inputStep?: number;
    /** Accept typed values outside min and max */
    allowOutOfRange?: boolean;
    /** Tooltip text */
    hint?: string;
    disabled?: boolean;
}

export const StyledSlider = memo(function StyledSlider({
    label,
    value,
    onChange,
    min,
    max,
    step = 1,
    displayValue,
    defaultValue = 0,
    displayMultiplier = 1,
    inputStep,
    allowOutOfRange = false,
    hint,
    disabled = false,
}: StyledSliderProps) {
    const effectiveInputStep = inputStep ?? step;

    // The text being typed; committed on blur or Enter
    const [inputValue, setInputValue] = useState(displayValue ?? value.toFixed(effectiveInputStep < 1 ? 3 : 0));
    const [isEditing, setIsEditing] = useState(false);

    useEffect(() => {
        if (!isEditing) {
            const decimalPlaces = (effectiveInputStep.toString().split('.')[1] || '').length;
            const formattedValue = value.toFixed(decimalPlaces);
            // "1.5", not "1.500"
            const cleanFormatted = formattedValue.includes('.') ? parseFloat(formattedValue).toString() : formattedValue;

            setInputValue(displayValue ?? cleanFormatted);
        }
    }, [value, displayValue, effectiveInputStep, isEditing]);

    const handleDoubleClick = () => {
        if (defaultValue !== undefined) {
            onChange(defaultValue);
        }
    };

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setInputValue(e.target.value);
    };

    const handleInputFocus = () => {
        setIsEditing(true);
    };

    const commitValue = (rawValue: string) => {
        const cleanValue = rawValue.replace('%', '').replace('px', '').trim();
        const parsed = parseFloat(cleanValue);

        if (!isNaN(parsed)) {
            const actualValue = parsed / displayMultiplier;

            const clamped = allowOutOfRange
                ? actualValue
                : Math.max(min, Math.min(max, actualValue));

            onChange(clamped);
        } else if (defaultValue !== undefined) {
            // Invalid input: the effect restores the current value once editing ends
        }
        setIsEditing(false);
    };

    const handleInputBlur = (e: React.FocusEvent<HTMLInputElement>) => {
        if (!disabled) {
            commitValue(e.target.value);
        }
    };

    const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (disabled) return;

        if (e.key === 'Enter') {
            e.preventDefault();
            commitValue(inputValue);
            (e.target as HTMLInputElement).blur();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            setIsEditing(false);
            (e.target as HTMLInputElement).blur();
        }
    };

    return (
        <div className={`flex flex-col gap-1.5 px-1 ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}>
            <div className="flex justify-between text-xs items-center">
                <div className="flex items-center gap-1">
                    <span className="text-gray-600 dark:text-gray-300 select-none">{label}</span>
                    {hint && <AutoTooltip content={hint} />}
                </div>
                <input
                    type="text"
                    value={inputValue}
                    onChange={handleInputChange}
                    onFocus={handleInputFocus}
                    onBlur={handleInputBlur}
                    onKeyDown={handleInputKeyDown}
                    disabled={disabled}
                    className="font-mono text-gray-500 dark:text-gray-300 bg-gray-200 dark:bg-gray-600 px-1.5 py-0.5 rounded w-16 text-right text-xs border-0 outline-none focus:ring-1 focus:ring-blue-500"
                />
            </div>
            <input
                type="range"
                min={min}
                max={max}
                step={step}
                value={value}
                onChange={(e) => onChange(Number(e.target.value))}
                onDoubleClick={handleDoubleClick}
                disabled={disabled}
                className="editor-slider"
                title={defaultValue !== undefined ? "Double-click to reset to default" : undefined}
            />
        </div>
    );
});
