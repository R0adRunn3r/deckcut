import { useRef, useEffect } from 'react';
import { Graphics, type Container, type Application } from 'pixi.js';
import type { PageLayoutInfo } from './PixiVirtualCanvas';
import { CONSTANTS } from '@/constants/commonConstants';
import { REGISTRATION_MARK } from '@/helpers/pdf/pageLayout';

const REG_MARK_OFFSET_MM = REGISTRATION_MARK.offsetMm;
const REG_MARK_SQUARE_SIZE_MM = REGISTRATION_MARK.squareMm;
const REG_MARK_ARM_LENGTH_MM = REGISTRATION_MARK.armMm;
const REG_MARK_LINE_WIDTH_MM = REGISTRATION_MARK.lineMm;

interface UseRegistrationMarksProps {
    isReady: boolean;
    container: Container | null;
    app: Application | null;
    pages: PageLayoutInfo[];
    registrationMarks: 'none' | '3' | '4';
    registrationMarksPortrait: boolean;
}

/** The arms extend by half the thickness, like a square line cap. */
function drawLShape(
    g: Graphics,
    x: number,
    y: number,
    armLength: number,
    thickness: number,
    verticalDir: 'up' | 'down',
    horizontalDir: 'left' | 'right'
): void {
    const w = thickness;
    const L = armLength;

    const vx = x - w / 2;
    const vy = verticalDir === 'down' ? y - w / 2 : y - L - w / 2;
    g.rect(vx, vy, w, L + w);

    const hx = horizontalDir === 'right' ? x - w / 2 : x - L - w / 2;
    const hy = y - w / 2;
    g.rect(hx, hy, L + w, w);
}

/**
 * Draws Silhouette registration marks on each page: "3" is a square and two L shapes, "4" is four L shapes.
 * Portrait moves the square's corner to the bottom left, for paper loaded in portrait.
 */
export function useRegistrationMarks({
    isReady,
    container,
    app,
    pages,
    registrationMarks,
    registrationMarksPortrait,
}: UseRegistrationMarksProps): void {
    const graphicsRef = useRef<Graphics | null>(null);

    useEffect(() => {
        if (!isReady || !container) return;

        if (graphicsRef.current) {
            try {
                graphicsRef.current.parent?.removeChild(graphicsRef.current);
                graphicsRef.current.destroy();
            } catch { /* ignore */ }
            graphicsRef.current = null;
        }

        if (registrationMarks === 'none') {
            if (app) app.render();
            return;
        }

        const g = new Graphics();
        container.addChild(g);
        graphicsRef.current = g;

        const offsetPx = REG_MARK_OFFSET_MM * CONSTANTS.DISPLAY_MM_TO_PX;
        const squareSizePx = REG_MARK_SQUARE_SIZE_MM * CONSTANTS.DISPLAY_MM_TO_PX;
        const armLengthPx = REG_MARK_ARM_LENGTH_MM * CONSTANTS.DISPLAY_MM_TO_PX;
        const lineWidthPx = REG_MARK_LINE_WIDTH_MM * CONSTANTS.DISPLAY_MM_TO_PX;

        pages.forEach((page) => {
            const pageY = page.pageYOffset;
            const pageW = page.pageWidthPx;
            const pageH = page.pageHeightPx;

            const topLeftX = offsetPx;
            const topLeftY = pageY + offsetPx;
            const topRightX = pageW - offsetPx;
            const topRightY = pageY + offsetPx;
            const bottomLeftX = offsetPx;
            const bottomLeftY = pageY + pageH - offsetPx;
            const bottomRightX = pageW - offsetPx;
            const bottomRightY = pageY + pageH - offsetPx;

            if (registrationMarksPortrait) {
                if (registrationMarks === '3') {
                    g.rect(bottomLeftX, bottomLeftY - squareSizePx, squareSizePx, squareSizePx);
                } else {
                    drawLShape(g, bottomLeftX, bottomLeftY, armLengthPx, lineWidthPx, 'up', 'right');
                }

                drawLShape(g, topLeftX, topLeftY, armLengthPx, lineWidthPx, 'down', 'right');

                drawLShape(g, bottomRightX, bottomRightY, armLengthPx, lineWidthPx, 'up', 'left');

                if (registrationMarks === '4') {
                    drawLShape(g, topRightX, topRightY, armLengthPx, lineWidthPx, 'down', 'left');
                }
            } else {
                if (registrationMarks === '3') {
                    g.rect(topLeftX, topLeftY, squareSizePx, squareSizePx);
                } else {
                    drawLShape(g, topLeftX, topLeftY, armLengthPx, lineWidthPx, 'down', 'right');
                }

                drawLShape(g, topRightX, topRightY, armLengthPx, lineWidthPx, 'down', 'left');

                drawLShape(g, bottomLeftX, bottomLeftY, armLengthPx, lineWidthPx, 'up', 'right');

                if (registrationMarks === '4') {
                    drawLShape(g, bottomRightX, bottomRightY, armLengthPx, lineWidthPx, 'up', 'left');
                }
            }
        });

        g.fill({ color: 0x000000 });

        if (app) {
            app.render();
        }
    }, [isReady, container, app, pages, registrationMarks, registrationMarksPortrait]);

    useEffect(() => {
        return () => {
            if (graphicsRef.current) {
                try { graphicsRef.current.destroy(); } catch { /* ignore */ }
                graphicsRef.current = null;
            }
        };
    }, []);
}
