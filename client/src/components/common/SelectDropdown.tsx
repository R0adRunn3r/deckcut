import { useRef, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronUp, Star, Check } from 'lucide-react';

export const dropdownButtonClass = "no-active-translate flex items-center justify-between px-2 py-1.5 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-left text-sm focus:ring-0 whitespace-nowrap";
export const dropdownPanelClass = "fixed z-100000 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-md shadow-lg overflow-y-auto overscroll-contain";
export const dropdownLabelClass = "text-gray-600 dark:text-gray-300 whitespace-nowrap";

type FavoritesConfig = {
    values: (string | number)[];
    isSelected: (value: string | number) => boolean;
    onToggle: (value: string | number) => void;
};

type Props = {
    label?: string;
    /** Shown when nothing is selected, e.g. "Any" */
    buttonText: string;
    /** Multi-select only: when above 0, shown with a check mark instead of buttonText */
    selectedCount?: number;
    isOpen: boolean;
    onToggle: () => void;
    /** Called on Escape or a click outside */
    onClose: () => void;
    children: ReactNode;
    /** CSS length */
    dropdownMaxHeight?: string;
    className?: string;
    /** Adds a star button that selects or clears the favourites */
    favorites?: FavoritesConfig;
    disableFavorites?: boolean;
    singleSelectMode?: boolean;
    /** Single-select only: shown instead of buttonText */
    selectedLabel?: string;
};

/** Dropdown button and panel; the options are its children. Multi-select unless `singleSelectMode` is set. */
export function SelectDropdown({
    label,
    buttonText,
    selectedCount,
    isOpen,
    onToggle,
    onClose,
    children,
    dropdownMaxHeight = '14rem',
    className = '',
    favorites,
    disableFavorites = false,
    singleSelectMode = false,
    selectedLabel,
}: Props) {
    const containerRef = useRef<HTMLDivElement>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const dropdownRef = useRef<HTMLDivElement>(null);
    const [dropdownPos, setDropdownPos] = useState({ top: 0, left: 0, width: 0 });

    const anyFavoriteSelected = favorites && favorites.values.length > 0 &&
        favorites.values.some(v => favorites.isSelected(v));
    const allFavoritesSelected = favorites && favorites.values.length > 0 &&
        favorites.values.every(v => favorites.isSelected(v));

    useLayoutEffect(() => {
        if (isOpen && buttonRef.current) {
            const rect = buttonRef.current.getBoundingClientRect();
            setDropdownPos({
                top: rect.bottom + 4,
                left: rect.left,
                width: rect.width,
            });
        }
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen) return;

        const handleClickOutside = (event: MouseEvent | TouchEvent) => {
            const target = event.target as Node;
            if (
                containerRef.current && !containerRef.current.contains(target) &&
                dropdownRef.current && !dropdownRef.current.contains(target)
            ) {
                onClose();
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('touchstart', handleClickOutside);

        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('touchstart', handleClickOutside);
        };
    }, [isOpen, onClose]);

    // Capture phase, so Escape closes the list and not the window it is in
    useEffect(() => {
        if (!isOpen) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            onClose();
            buttonRef.current?.focus();
        };
        document.addEventListener('keydown', handleKeyDown, true);
        return () => document.removeEventListener('keydown', handleKeyDown, true);
    }, [isOpen, onClose]);

    const handleFavoritesToggle = () => {
        if (!favorites) return;

        if (singleSelectMode) {
            if (anyFavoriteSelected) {
                favorites.values.forEach(v => {
                    if (favorites.isSelected(v)) {
                        favorites.onToggle(v);
                    }
                });
            } else if (favorites.values.length > 0) {
                favorites.onToggle(favorites.values[0]);
            }
        } else {
            if (allFavoritesSelected) {
                favorites.values.forEach(v => {
                    if (favorites.isSelected(v)) {
                        favorites.onToggle(v);
                    }
                });
            } else {
                favorites.values.forEach(v => {
                    if (!favorites.isSelected(v)) {
                        favorites.onToggle(v);
                    }
                });
            }
        }
    };

    const renderButtonContent = () => {
        const hasFavoritesBtn = !disableFavorites && favorites && favorites.values.length > 0;
        const paddingClass = hasFavoritesBtn ? "" : "";

        if (singleSelectMode) {
            return <span className={paddingClass}>{selectedLabel || buttonText}</span>;
        }
        return (
            <span className={`flex items-center gap-1 ${paddingClass}`}>
                {selectedCount && selectedCount > 0 ? (
                    <><Check className="w-3.5 h-3.5 text-green-500" />{selectedCount}</>
                ) : (
                    buttonText
                )}
            </span>
        );
    };

    const hasFavoritesBtn = !disableFavorites && favorites && favorites.values.length > 0;

    return (
        <div className={`flex items-center gap-1.5 relative ${className}`}>
            {hasFavoritesBtn && (
                <button
                    type="button"
                    onClick={handleFavoritesToggle}
                    className="absolute -left-6 p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-600 z-10"
                    title={singleSelectMode
                        ? (anyFavoriteSelected ? "Deselect favorite" : "Select favorite")
                        : (allFavoritesSelected ? "Deselect favorites" : "Select favorites")
                    }
                >
                    <Star className={`w-4 h-4 ${(singleSelectMode ? anyFavoriteSelected : allFavoritesSelected) ? 'fill-yellow-400 text-yellow-400' : 'text-gray-400'}`} />
                </button>
            )}
            <div ref={containerRef} className={`relative h-10 ${className.includes('w-full') ? 'flex-1' : ''} ${hasFavoritesBtn ? 'ml-6' : ''}`}>
                <button
                    ref={buttonRef}
                    type="button"
                    onClick={onToggle}
                    className={`no-active-translate flex items-center h-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-sm focus:ring-0 whitespace-nowrap overflow-hidden ${className.includes('w-full') ? 'w-full justify-between' : ''}`}
                >
                    {label ? (
                        <div className="h-full flex items-center">
                            <span className="h-full flex items-center px-2 text-gray-500 dark:text-gray-300 bg-gray-50 dark:bg-gray-600">
                                {label}
                            </span>
                            <span className="w-px h-full bg-gray-300 dark:bg-gray-500" />
                        </div>
                    ) : (
                        null
                    )}

                    <div className="h-full flex items-center min-w-0 flex-1 justify-end">
                        <span className={`h-full flex items-center gap-1 px-2 text-gray-900 dark:text-white truncate ${!label ? 'pl-2' : ''} ${className.includes('w-full') ? 'flex-1' : ''}`}>
                            {renderButtonContent()}
                        </span>
                        <span className="h-full flex items-center px-2 text-gray-500">
                            {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </span>
                    </div>
                </button>
                {isOpen && createPortal(
                    <div
                        ref={dropdownRef}
                        className="fixed z-100000 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-md shadow-lg overflow-y-auto overscroll-contain flex flex-col"
                        style={{ top: dropdownPos.top, left: dropdownPos.left, minWidth: dropdownPos.width, maxHeight: dropdownMaxHeight }}
                    >
                        {children}
                    </div>,
                    document.body
                )}
            </div>
        </div>
    );
}


