import { type ReactNode } from 'react';

export interface ToggleOption<T extends string> {
    id: T;
    label: string;
    icon?: ReactNode;
    /** CSS colour of the button when selected */
    highlightColor?: string;
}

export interface ToggleButtonGroupProps<T extends string> {
    options: ToggleOption<T>[];
    value: T;
    onChange: (value: T) => void;
    className?: string;
    /** Stack the buttons with sideways text, for narrow sidebars */
    vertical?: boolean;
    ariaLabel?: string;
    ariaLabelledBy?: string;
}

export function ToggleButtonGroup<T extends string>({
    options,
    value,
    onChange,
    className = "",
    vertical = false,
    ariaLabel,
    ariaLabelledBy,
}: ToggleButtonGroupProps<T>) {
    const colsClass = ({ 1: 'grid grid-cols-1', 2: 'grid grid-cols-2', 3: 'grid grid-cols-3' } as Record<number, string>)[options.length] || 'grid grid-cols-2';
    const containerClasses = vertical
        ? 'grid grid-cols-1 auto-rows-fr rounded-lg bg-gray-200 dark:bg-gray-600 p-0.5 w-auto'
        : `${colsClass} rounded-lg bg-gray-200 dark:bg-gray-600 p-0.5 h-10`;

    const buttonOrientationClasses = vertical
        ? '[writing-mode:sideways-lr]'
        : '';

    const getSelectedClasses = (option: ToggleOption<T>) => {
        if (option.highlightColor) {
            return 'shadow-sm text-white';
        }
        return 'bg-white dark:bg-gray-500 text-gray-900 dark:text-white shadow-sm';
    };

    const getSelectedStyle = (option: ToggleOption<T>) => {
        if (option.highlightColor) {
            return { backgroundColor: option.highlightColor };
        }
        return undefined;
    };

    return (
        <div className={`${containerClasses} ${className}`} role="group" aria-label={ariaLabel} aria-labelledby={ariaLabelledBy}>
            {options.map((option) => {
                const isSelected = value === option.id;
                return (
                    <button
                        key={option.id}
                        type="button"
                        onPointerUp={() => {
                            // Not onClick: with writing-mode sideways-lr, touch devices do not fire click
                            onChange(option.id);
                        }}
                        // Keyboard activation fires click with detail 0 and no pointer event
                        onClick={(e) => {
                            if (e.detail === 0) onChange(option.id);
                        }}
                        aria-pressed={isSelected}
                        className={
                            `flex-1 justify-center ${buttonOrientationClasses} px-3 py-2 text-sm font-medium rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap select-none
                            ${isSelected || options.length === 1
                                ? getSelectedClasses(option)
                                : 'text-gray-500 dark:text-gray-300 hover:text-gray-700 dark:hover:text-white'
                            }`
                        }
                        style={isSelected || options.length === 1 ? getSelectedStyle(option) : undefined}
                    >
                        {option.icon}
                        {option.label}
                    </button>
                );
            })}
        </div>
    );
}
