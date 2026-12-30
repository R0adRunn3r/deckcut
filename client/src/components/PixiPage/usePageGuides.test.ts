import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { Container } from 'pixi.js';

const lines = vi.hoisted(() => [] as Array<{ x0: number; y0: number; x1: number; y1: number }>);

vi.mock('pixi.js', () => ({
    Graphics: class {
        private from = { x: 0, y: 0 };
        clear() { lines.length = 0; }
        moveTo(x: number, y: number) { this.from = { x, y }; }
        lineTo(x: number, y: number) { lines.push({ x0: this.from.x, y0: this.from.y, x1: x, y1: y }); }
        stroke() {}
        destroy() {}
    },
}));

import { usePageGuides } from './usePageGuides';
import type { CardWithGlobalLayout } from './PixiVirtualCanvas';
import { cardSizeCssPx } from '@/helpers/cardSize';
import { cardSizeOf, useSettingsStore } from '@/store/settings';

describe('the page guides on screen', () => {
    it('have both lines on a shared edge, however many cards lie along it', () => {
        const { width, height } = cardSizeCssPx(cardSizeOf(useSettingsStore.getState()));
        const container = { addChild: vi.fn() } as unknown as Container;
        const pages = [{ pageIndex: 0, pageWidthPx: 3 * width, pageHeightPx: 3 * height, pageYOffset: 0 }];
        for (const count of [4, 5, 6, 7, 8, 9]) {
            const cards = Array.from({ length: count }, (_, i) => ({
                card: { uuid: `c${i}` }, globalX: (i % 3) * width, globalY: Math.floor(i / 3) * height, width, height, bleedMm: 0,
            })) as unknown as CardWithGlobalLayout[];
            const { unmount } = renderHook(() => usePageGuides({
                isReady: true, container, app: null, pages, cards, cutLineStyle: 'full', guidePlacement: 'outside', guideWidth: 2, clearFaces: new Map(),
            }));
            const near = (values: number[], edge: number) => values.filter((v) => Math.abs(v - edge) < 5).map((v) => v - edge).sort((a, b) => a - b);
            const across = near(lines.filter((l) => l.y0 === l.y1).map((l) => l.y0), height);
            const down = near(lines.filter((l) => l.x0 === l.x1).map((l) => l.x0), width);
            expect(across, `${count} cards, horizontal`).toEqual([expect.closeTo(-1, 6), expect.closeTo(1, 6)]);
            expect(down, `${count} cards, vertical`).toEqual([expect.closeTo(-1, 6), expect.closeTo(1, 6)]);
            unmount();
        }
    });
});
