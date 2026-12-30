import { useRef, useEffect } from 'react';
import { Graphics, GraphicsContext, type Container, type Application } from 'pixi.js';
import { generatePerCardGuide, executePathCommands, groupPathCommandsIntoSegments, linesOfCommands, rectangleLine } from '../../helpers/cutGuideUtils';
import { cutWhereClear, isClearAt } from '../../helpers/clearAreas';
import type { CardWithGlobalLayout } from './PixiVirtualCanvas';
import type { ClearFaces } from './useClearAreas';
import { CONSTANTS } from "@/constants/commonConstants";
import { cardSizeCssPx } from "@/helpers/cardSize";
import { cardSizeOf, useSettingsStore } from "@/store/settings";

type PerCardGuideStyle = 'corners' | 'rounded-corners' | 'dashed-corners' | 'dashed-rounded-corners' | 'solid-squared-rect' | 'dashed-squared-rect' | 'dashed-rounded-rect' | 'solid-rounded-rect' | 'none';
type GuidePlacement = 'inside' | 'outside' | 'center';

interface UsePerCardGuidesProps {
    isReady: boolean;
    container: Container | null;
    app: Application | null;
    cards: CardWithGlobalLayout[];
    guideStyle: PerCardGuideStyle;
    guideColor: number;
    guidePlacement: GuidePlacement;
    guideWidth: number;
    cutGuideLengthMm: number;
    activeId?: string | null;
    /** No guide is drawn over the clear areas of these cards. */
    clearFaces: ClearFaces;
}

/** Draws each card's cut guide on the canvas; cards of the same size share one GraphicsContext. */
export function usePerCardGuides({
    isReady,
    container,
    app,
    cards,
    guideStyle,
    guideColor,
    guidePlacement,
    guideWidth,
    cutGuideLengthMm,
    activeId,
    clearFaces,
}: UsePerCardGuidesProps): void {
    const graphicsRef = useRef<Map<string, Graphics>>(new Map());
    const cardWidthPx = useSettingsStore((s) => cardSizeCssPx(cardSizeOf(s)).width);
    const cardHeightPx = useSettingsStore((s) => cardSizeCssPx(cardSizeOf(s)).height);
    const cornerRadiusMm = useSettingsStore((s) => s.cardCornerRadiusMm);

    useEffect(() => {
        if (!isReady || !container) return;

        const graphics = graphicsRef.current;

        graphics.forEach((g) => {
            try {
                container.removeChild(g);
                g.destroy();
            } catch { /* ignore */ }
        });
        graphics.clear();

        if (guideStyle === 'none' || guideWidth <= 0 || cards.length === 0) {
            if (app) app.render();
            return;
        }

        const guideWidthPx = Math.max(0.1, guideWidth);
        const radiusPx = cornerRadiusMm * CONSTANTS.DISPLAY_MM_TO_PX;
        const isRounded = guideStyle.includes('rounded');
        const isRect = guideStyle.includes('rect');

        const halfStroke = guideWidthPx / 2;
        const offset = guidePlacement === 'outside' ? -halfStroke : guidePlacement === 'inside' ? halfStroke : 0;

        const contextCache = new Map<string, GraphicsContext>();

        const getOrCreateContext = (baseWidthPx: number, baseHeightPx: number): GraphicsContext => {
            const key = `${baseWidthPx.toFixed(1)}-${baseHeightPx.toFixed(1)}`;

            let ctx = contextCache.get(key);
            if (ctx) return ctx;

            ctx = new GraphicsContext();

            const targetLegExtendPx = cutGuideLengthMm * CONSTANTS.DISPLAY_MM_TO_PX;

            const commands = generatePerCardGuide(
                baseWidthPx,
                baseHeightPx,
                radiusPx,
                guideWidthPx,
                guideStyle,
                guidePlacement,
                targetLegExtendPx
            );

            if (commands.length > 0) {
                // Each segment is stroked on its own: Android WebGL draws stray lines between moveTo calls after arcs
                const segments = groupPathCommandsIntoSegments(commands);
                for (const segment of segments) {
                    executePathCommands(ctx, segment);
                    ctx.stroke({ color: guideColor, width: guideWidthPx });
                }
            } else if (isRect) {
                // generatePerCardGuide returns no commands for solid rectangles
                const r = isRounded ? radiusPx : 0;
                const x = offset;
                const y = offset;
                const w = baseWidthPx - 2 * offset;
                const h = baseHeightPx - 2 * offset;

                if (r > 0) {
                    ctx.roundRect(x, y, w, h, r);
                } else {
                    ctx.rect(x, y, w, h);
                }
                ctx.stroke({ color: guideColor, width: guideWidthPx });
            }
            contextCache.set(key, ctx);
            return ctx;
        };

        const wholeGuide = () => {
            const commands = generatePerCardGuide(cardWidthPx, cardHeightPx, radiusPx, guideWidthPx, guideStyle, guidePlacement, cutGuideLengthMm * CONSTANTS.DISPLAY_MM_TO_PX);
            if (commands.length > 0) return linesOfCommands(commands);
            return isRect ? [rectangleLine(offset, offset, cardWidthPx - 2 * offset, cardHeightPx - 2 * offset, isRounded ? radiusPx : 0)] : [];
        };

        cards.forEach((card, idx) => {
            if (activeId && card.card.uuid === activeId) return;

            const bleedPx = card.bleedMm * CONSTANTS.DISPLAY_MM_TO_PX;

            const clear = clearFaces.get(card.card.uuid);
            const around = (clear?.bleedMm ?? 0) * CONSTANTS.DISPLAY_MM_TO_PX;
            const face = { x: -around, y: -around, w: cardWidthPx + 2 * around, h: cardHeightPx + 2 * around };
            const left = clear ? cutWhereClear(wholeGuide(), (x, y) => isClearAt(clear.areas, face, x, y), 0.5) : null;
            const g = left ? new Graphics() : new Graphics(getOrCreateContext(cardWidthPx, cardHeightPx));
            for (const line of left ?? []) {
                line.forEach(([x, y], i) => { if (i === 0) g.moveTo(x, y); else g.lineTo(x, y); });
                g.stroke({ color: guideColor, width: guideWidthPx });
            }
            g.x = card.globalX + bleedPx;
            g.y = card.globalY + bleedPx;

            container.addChild(g);
            graphics.set(`${card.card.uuid}-${idx}`, g);
        });

        if (app) app.render();
    }, [isReady, container, app, cards, guideStyle, guideColor, guidePlacement, guideWidth, cutGuideLengthMm, activeId, clearFaces, cardWidthPx, cardHeightPx, cornerRadiusMm]);

    useEffect(() => {
        const graphics = graphicsRef.current;
        return () => {
            graphics.forEach((g) => {
                try { g?.destroy(); } catch { /* ignore */ }
            });
            graphics.clear();
        };
    }, []);
}
