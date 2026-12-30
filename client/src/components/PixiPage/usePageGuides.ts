import { useRef, useEffect } from 'react';
import { Graphics, type Container, type Application } from 'pixi.js';
import { outsideBoxes } from '../../helpers/clearAreas';
import type { Rect } from '../../helpers/pdf/pageLayout';
import type { CardWithGlobalLayout, PageLayoutInfo } from './PixiVirtualCanvas';
import type { ClearFaces } from './useClearAreas';
import { CONSTANTS } from "@/constants/commonConstants";
import { cardSizeCssPx } from "@/helpers/cardSize";
import { cardSizeOf, useSettingsStore } from "@/store/settings";

interface UsePageGuidesProps {
    isReady: boolean;
    container: Container | null;
    app: Application | null;
    pages: PageLayoutInfo[];
    cards: CardWithGlobalLayout[];
    cutLineStyle: 'none' | 'full' | 'edges';
    guidePlacement?: 'inside' | 'outside' | 'center';
    guideWidth: number;
    /** The lines stop at these cards, whose pictures would let them show through. */
    clearFaces: ClearFaces;
}

/** Draws the cut lines that run across the page, along the trim edges of the cards. */
export function usePageGuides({
    isReady,
    container,
    app,
    pages,
    cards,
    cutLineStyle,
    guidePlacement,
    guideWidth,
    clearFaces,
}: UsePageGuidesProps): void {
    const graphicsRef = useRef<Graphics | null>(null);
    const cardWidthPx = useSettingsStore((s) => cardSizeCssPx(cardSizeOf(s)).width);
    const cardHeightPx = useSettingsStore((s) => cardSizeCssPx(cardSizeOf(s)).height);

    useEffect(() => {
        if (!isReady || !container) return;
        if (cutLineStyle === 'none' || guideWidth <= 0 || cards.length === 0) {
            if (graphicsRef.current) {
                graphicsRef.current.clear();
            }
            if (app) app.render();
            return;
        }

        let g = graphicsRef.current;
        if (!g) {
            g = new Graphics();
            container.addChild(g);
            graphicsRef.current = g;
        }

        g.clear();

        const guideWidthPx = Math.max(0.1, guideWidth);

        const boxes: Rect[] = cards.flatMap((card) => {
            const clear = clearFaces.get(card.card.uuid);
            if (!clear) return [];
            const more = (clear.bleedMm - card.bleedMm) * CONSTANTS.DISPLAY_MM_TO_PX;
            return [{ x: card.globalX - more, y: card.globalY - more, w: card.width + 2 * more, h: card.height + 2 * more }];
        });
        const between: Rect[] = [];
        const half = guideWidthPx / 2;
        const drawVertical = (x: number, y0: number, y1: number) => {
            if (boxes.length > 0) between.push({ x: x - half, y: y0, w: guideWidthPx, h: y1 - y0 });
            else { g.moveTo(x, y0); g.lineTo(x, y1); }
        };
        const drawHorizontal = (y: number, x0: number, x1: number) => {
            if (boxes.length > 0) between.push({ x: x0, y: y - half, w: x1 - x0, h: guideWidthPx });
            else { g.moveTo(x0, y); g.lineTo(x1, y); }
        };

        pages.forEach((page) => {
            const pageY = page.pageYOffset;
            const pageCards = cards.filter(c =>
                c.globalY >= pageY && c.globalY < pageY + page.pageHeightPx
            );

            if (pageCards.length === 0) return;

            // Cut position -> the card edge it belongs to, which decides the side of the placement offset
            const xCutsMap = new Map<number, 'left' | 'right' | 'both'>();
            const yCutsMap = new Map<number, 'top' | 'bottom' | 'both'>();

            let gridStartXPx = Infinity, gridEndXPx = 0;
            let gridStartYPx = Infinity, gridEndYPx = 0;

            pageCards.forEach((card) => {
                const bleedPx = card.bleedMm * CONSTANTS.DISPLAY_MM_TO_PX;

                const leftCut = card.globalX + bleedPx;
                const rightCut = card.globalX + bleedPx + cardWidthPx;
                const topCut = card.globalY + bleedPx;
                const bottomCut = card.globalY + bleedPx + cardHeightPx;

                gridStartXPx = Math.min(gridStartXPx, leftCut);
                gridEndXPx = Math.max(gridEndXPx, rightCut);
                gridStartYPx = Math.min(gridStartYPx, topCut);
                gridEndYPx = Math.max(gridEndYPx, bottomCut);

                xCutsMap.set(leftCut, (xCutsMap.get(leftCut) ?? 'left') === 'left' ? 'left' : 'both');
                xCutsMap.set(rightCut, (xCutsMap.get(rightCut) ?? 'right') === 'right' ? 'right' : 'both');

                yCutsMap.set(topCut, (yCutsMap.get(topCut) ?? 'top') === 'top' ? 'top' : 'both');
                yCutsMap.set(bottomCut, (yCutsMap.get(bottomCut) ?? 'bottom') === 'bottom' ? 'bottom' : 'both');
            });

            xCutsMap.forEach((type, x) => {
                const drawLine = (offsetPx: number) => {
                    const lineX = x + offsetPx;
                    if (cutLineStyle === 'full') {
                        drawVertical(lineX, pageY, pageY + page.pageHeightPx);
                    } else {
                        if (gridStartYPx > pageY) drawVertical(lineX, pageY, gridStartYPx);
                        if (gridEndYPx < pageY + page.pageHeightPx) drawVertical(lineX, gridEndYPx, pageY + page.pageHeightPx);
                    }
                };

                const halfWidth = guideWidthPx / 2;
                let offsetPx = 0;

                if (type === 'left') {
                    offsetPx = guidePlacement === 'outside' ? -halfWidth : guidePlacement === 'inside' ? halfWidth : 0;
                    drawLine(offsetPx);
                } else if (type === 'right') {
                    offsetPx = guidePlacement === 'outside' ? halfWidth : guidePlacement === 'inside' ? -halfWidth : 0;
                    drawLine(offsetPx);
                } else if (type === 'both') {
                    const leftOffset = guidePlacement === 'outside' ? -halfWidth : guidePlacement === 'inside' ? halfWidth : 0;
                    const rightOffset = guidePlacement === 'outside' ? halfWidth : guidePlacement === 'inside' ? -halfWidth : 0;
                    if (leftOffset === rightOffset) {
                        drawLine(leftOffset);
                    } else {
                        drawLine(leftOffset);
                        drawLine(rightOffset);
                    }
                }
            });

            yCutsMap.forEach((type, y) => {
                const drawLine = (offsetPx: number) => {
                    const lineY = y + offsetPx;
                    if (cutLineStyle === 'full') {
                        drawHorizontal(lineY, 0, page.pageWidthPx);
                    } else {
                        if (gridStartXPx > 0) drawHorizontal(lineY, 0, gridStartXPx);
                        if (gridEndXPx < page.pageWidthPx) drawHorizontal(lineY, gridEndXPx, page.pageWidthPx);
                    }
                };

                const halfWidth = guideWidthPx / 2;
                let offsetPx = 0;

                if (type === 'top') {
                    offsetPx = guidePlacement === 'outside' ? -halfWidth : guidePlacement === 'inside' ? halfWidth : 0;
                    drawLine(offsetPx);
                } else if (type === 'bottom') {
                    offsetPx = guidePlacement === 'outside' ? halfWidth : guidePlacement === 'inside' ? -halfWidth : 0;
                    drawLine(offsetPx);
                } else if (type === 'both') {
                    const topOffset = guidePlacement === 'outside' ? -halfWidth : guidePlacement === 'inside' ? halfWidth : 0;
                    const bottomOffset = guidePlacement === 'outside' ? halfWidth : guidePlacement === 'inside' ? -halfWidth : 0;
                    if (topOffset === bottomOffset) {
                        drawLine(topOffset);
                    } else {
                        drawLine(topOffset);
                        drawLine(bottomOffset);
                    }
                }
            });
        });

        if (boxes.length > 0) {
            outsideBoxes(between, boxes).forEach(({ x, y, w, h }) => { g.rect(x, y, w, h); });
            g.fill({ color: 0x000000 });
        } else g.stroke({ color: 0x000000, width: guideWidthPx });

        if (app) {
            app.render();
        }
    }, [isReady, container, app, pages, cards, cutLineStyle, guidePlacement, guideWidth, clearFaces, cardWidthPx, cardHeightPx]);

    useEffect(() => {
        return () => {
            if (graphicsRef.current) {
                try { graphicsRef.current.destroy(); } catch { /* ignore */ }
                graphicsRef.current = null;
            }
        };
    }, []);
}
