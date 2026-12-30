import { forwardRef, type HTMLAttributes, type ReactNode, useImperativeHandle, useMemo, useRef } from 'react';
import { useRovingTiles } from '@/hooks/useRovingTiles';

interface CardGridProps extends HTMLAttributes<HTMLDivElement> {
    children: ReactNode;
    className?: string;
    /** Column width multiplier on desktop: 1 is 275px */
    cardSize?: number;
}

/** Responsive grid of card tiles, navigable with the arrow keys. */
export const CardGrid = forwardRef<HTMLDivElement, CardGridProps>(({ children, className = '', cardSize = 1.0, ...props }, ref) => {
    const desktopColumnWidth = useMemo(() => Math.round(275 * cardSize), [cardSize]);

    const gridStyle = useMemo(() => ({
        '--card-grid-col-width': `${desktopColumnWidth}px`,
    } as React.CSSProperties), [desktopColumnWidth]);

    const grid = useRef<HTMLDivElement>(null);
    useImperativeHandle(ref, () => grid.current!, []);
    const keyboard = useRovingTiles(grid);

    return (
        <div
            ref={grid}
            {...keyboard}
            className={`grid grid-cols-2 max-lg:landscape:grid-cols-[repeat(auto-fill,100px)] lg:grid-cols-[repeat(auto-fill,var(--card-grid-col-width,250px))] gap-4 lg:gap-6 justify-center ${className}`}
            style={{ ...gridStyle, ...props.style }}
            {...props}
        >
            {children}
        </div>
    );
});

CardGrid.displayName = 'CardGrid';
