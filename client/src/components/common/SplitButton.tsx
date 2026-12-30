import { useRef, useCallback, type ReactNode, type ElementType } from 'react';
import { ChevronDown } from 'lucide-react';
import { useOnClickOutside } from '@/hooks/useOnClickOutside';

type ColorScheme = 'green' | 'cyan' | 'blue' | 'gray' | 'indigo';

const colorClasses: Record<ColorScheme, { base: string; hover: string; disabled: string; border: string; activeHL: string }> = {
    green: {
        base: 'bg-green-600',
        hover: 'hover:bg-green-700',
        disabled: 'disabled:bg-green-600/50',
        border: 'border-green-500',
        activeHL: 'bg-green-50 dark:bg-green-900/30 text-green-600 dark:text-green-400',
    },
    cyan: {
        base: 'bg-cyan-600',
        hover: 'hover:bg-cyan-700',
        disabled: 'disabled:bg-cyan-600/50',
        border: 'border-cyan-500',
        activeHL: 'bg-cyan-50 dark:bg-cyan-900/30 text-cyan-600 dark:text-cyan-400',
    },
    blue: {
        base: 'bg-blue-600',
        hover: 'hover:bg-blue-700',
        disabled: 'disabled:bg-blue-600/50',
        border: 'border-blue-500',
        activeHL: 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400',
    },
    gray: {
        base: 'bg-gray-300 dark:bg-gray-600',
        hover: 'hover:bg-gray-400 dark:hover:bg-gray-500',
        disabled: 'disabled:opacity-60 disabled:hover:bg-gray-300 dark:disabled:hover:bg-gray-600',
        border: 'border-gray-400 dark:border-gray-500',
        activeHL: 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400',
    },
    indigo: {
        base: 'bg-indigo-600',
        hover: 'hover:bg-indigo-700',
        disabled: 'disabled:bg-indigo-600/50',
        border: 'border-indigo-500',
        activeHL: 'bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400',
    },
};

export interface SplitButtonOption<T extends string> {
    value: T;
    label: string;
    description: string;
}

interface SplitButtonProps<T extends string> {
    label: string;
    /** Shown below the label, e.g. the current mode */
    sublabel?: string;
    color: ColorScheme;
    /** Disables the main button only, not the menu */
    disabled?: boolean;
    onClick: () => void;
    isOpen: boolean;
    onToggle: () => void;
    onClose: () => void;
    options: SplitButtonOption<T>[];
    value: T;
    onSelect: (value: T) => void;
    /** Replaces the icon, label and sublabel */
    mainContent?: ReactNode;
    /** Render the main button as a `<label>` for the file input named by `htmlFor` */
    asLabel?: boolean;
    htmlFor?: string;
    labelSize?: 'sm' | 'base';
    icon?: ElementType;
    /** A third button, after the menu toggle */
    extraAction?: {
        icon: ElementType;
        onClick: () => void;
        title: string;
        disabled?: boolean;
    };
    /** One-off actions, listed after the options below a divider */
    menuActions?: Array<{
        label: string;
        description: string;
        onSelect: () => void;
    }>;
}

/** A main action with a dropdown that selects its mode. */
export function SplitButton<T extends string>({
    label,
    sublabel,
    color,
    disabled = false,
    onClick,
    isOpen,
    onToggle,
    onClose,
    options,
    value,
    onSelect,
    mainContent,
    asLabel = false,
    htmlFor,
    labelSize = 'base',
    icon,
    extraAction,
    menuActions,
}: SplitButtonProps<T>) {
    const containerRef = useRef<HTMLDivElement>(null);
    useOnClickOutside(containerRef, useCallback(() => onClose(), [onClose]));

    const colors = colorClasses[color];
    const textColor = color === 'gray' ? 'text-gray-900 dark:text-white' : 'text-white';

    const mainClasses = `
        relative flex-1 flex flex-col items-center justify-center cursor-pointer rounded-l-md
        ${colors.base} ${colors.hover} ${colors.disabled}
        ${disabled ? 'cursor-not-allowed' : ''}
        px-4 py-2 ${textColor} transition-colors
        ${disabled ? '' : 'active:translate-y-[2px]'}
    `.trim().replace(/\s+/g, ' ');

    const sideButtonBase = `
        flex items-center justify-center cursor-pointer
        ${colors.base} ${colors.hover}
        border-l ${colors.border} px-3 py-2 ${textColor} transition-colors
        active:translate-y-[2px]
    `.trim().replace(/\s+/g, ' ');

    const toggleClasses = `${sideButtonBase} ${extraAction ? '' : 'rounded-r-md'}`;
    const extraClasses = `${sideButtonBase} rounded-r-md`;

    const labelSizeClass = labelSize === 'sm' ? 'text-sm' : 'text-base';

    const Icon = icon;
    // Keeps the text visually centred beside the icon
    const iconOffset = Icon ? 'pl-6' : '';

    const content = mainContent ?? (
        <>
            {Icon && <Icon className="absolute left-4 w-5 h-5" />}
            <span className={`${labelSizeClass} font-medium ${iconOffset}`}>{label}</span>
            {sublabel && <span className={`text-xs opacity-80 ${iconOffset}`}>{sublabel}</span>}
        </>
    );

    return (
        <div className="relative" ref={containerRef}>
            <div className="flex">
                {asLabel ? (
                    <label
                        htmlFor={htmlFor}
                        className={mainClasses}
                    >
                        {content}
                    </label>
                ) : (
                    <button
                        type="button"
                        onClick={onClick}
                        disabled={disabled}
                        className={mainClasses}
                    >
                        {content}
                    </button>
                )}

                <button
                    type="button"
                    onClick={onToggle}
                    className={toggleClasses}
                    aria-label="Select mode"
                    aria-expanded={isOpen}
                    aria-haspopup="listbox"
                >
                    <ChevronDown className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                </button>

                {extraAction && (
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            if (!extraAction.disabled) extraAction.onClick();
                        }}
                        className={`${extraClasses} ${extraAction.disabled ? 'cursor-not-allowed opacity-50' : ''}`}
                        title={extraAction.title}
                        disabled={extraAction.disabled}
                    >
                        <extraAction.icon className="w-4 h-4" />
                    </button>
                )}
            </div>

            {isOpen && (
                <div className="absolute top-full left-0 right-0 mt-1 z-50 bg-white dark:bg-gray-700 rounded-md shadow-lg border border-gray-200 dark:border-gray-600 overflow-hidden">
                    {options.map((option) => (
                        <button
                            key={option.value}
                            type="button"
                            onClick={() => {
                                onSelect(option.value);
                                onClose();
                            }}
                            className={`w-full text-left px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-gray-600 transition-colors ${value === option.value
                                ? colors.activeHL
                                : "text-gray-900 dark:text-white"
                                }`}
                        >
                            {option.label}
                            <span className="block text-xs text-gray-500 dark:text-gray-300">{option.description}</span>
                        </button>
                    ))}
                    {menuActions && menuActions.length > 0 && (
                        <>
                            <div role="separator" className="h-px bg-gray-200 dark:bg-gray-600" />
                            {menuActions.map((action) => (
                                <button
                                    key={action.label}
                                    type="button"
                                    onClick={() => {
                                        onClose();
                                        action.onSelect();
                                    }}
                                    className="w-full text-left px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-gray-600 transition-colors text-gray-900 dark:text-white"
                                >
                                    {action.label}
                                    <span className="block text-xs text-gray-500 dark:text-gray-300">{action.description}</span>
                                </button>
                            ))}
                        </>
                    )}
                </div>
            )}
        </div>
    );
}
