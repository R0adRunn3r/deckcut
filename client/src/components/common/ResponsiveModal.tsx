import { useCallback, useRef } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useWindowFocus } from '@/hooks/useWindowFocus';

export interface ResponsiveModalProps {
    isOpen: boolean;
    /** Called on a backdrop click, Escape or the close button */
    onClose: () => void;
    children: ReactNode;
    title?: ReactNode;
    /** On a phone in landscape, lay the header out as a sidebar */
    mobileLandscapeSidebar?: boolean;
    className?: string;
    /** Replaces the default title and close button */
    header?: ReactNode;
    zIndex?: 'z-10000' | 'z-100000' | 'z-200000';
    /** Accessible name, needed when there is no text `title` */
    label?: string;
    /** Element to focus on close; defaults to the one focused on open, also when it returns null */
    returnFocusTo?: () => HTMLElement | null;
}

export function ResponsiveModal({
    isOpen,
    onClose,
    children,
    title,
    mobileLandscapeSidebar = false,
    className = '',
    header,
    zIndex = 'z-10000',
    label,
    returnFocusTo,
}: ResponsiveModalProps) {
    const windowRef = useRef<HTMLDivElement>(null);
    useWindowFocus(windowRef, isOpen, { onEscape: onClose, returnFocusTo });

    const handleBackdropClick = useCallback((e: React.MouseEvent) => {
        if (e.target === e.currentTarget) {
            onClose();
        }
    }, [onClose]);

    if (!isOpen) return null;

    const containerClasses = [
        'relative bg-gray-50 dark:bg-gray-700 rounded-2xl shadow-2xl overflow-hidden',
        'w-[calc(100%-2rem)] h-[calc(100%-2rem)] max-w-[calc(100%-2rem)] max-h-[calc(100%-2rem)] lg:w-[calc(100%-4rem)] lg:h-[calc(100%-4rem)] lg:max-w-[calc(100%-4rem)] lg:max-h-[calc(100%-4rem)]',
        // No focus ring: the window itself takes the focus when it opens
        'flex flex-col focus:outline-none',
        mobileLandscapeSidebar && 'max-lg:landscape:flex-row',
        className,
    ].filter(Boolean).join(' ');

    return createPortal(
        <div
            className={`fixed inset-0 ${zIndex} flex items-center justify-center bg-black/50 backdrop-blur-sm p-2 lg:p-0`}
            onClick={handleBackdropClick}
        >
            <div
                ref={windowRef}
                data-window=""
                role="dialog"
                aria-modal="true"
                aria-label={label ?? (typeof title === 'string' ? title : undefined)}
                tabIndex={-1}
                className={containerClasses}
                onClick={(e) => e.stopPropagation()}
            >
                {header ? header : title && (
                    <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-600">
                        <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                            {title}
                        </h3>
                        <button
                            onClick={onClose}
                            className="p-2 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                            aria-label="Close modal"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>
                )}

                {children}
            </div>
        </div>,
        document.body
    );
}

