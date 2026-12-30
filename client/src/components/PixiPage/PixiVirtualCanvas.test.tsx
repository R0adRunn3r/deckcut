import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import type { ComponentProps } from 'react';

const seen = vi.hoisted(() => ({ pageGuides: [] as unknown[], startedOn: [] as unknown[] }));

vi.mock('pixi.js', () => {
    class Container {
        label = '';
        y = 0;
        scale = { set: () => {} };
        addChild() {}
    }
    class Application {
        stage = new Container();
        ticker = { stop: () => {} };
        renderer = { resize: () => {} };
        async init({ canvas }: { canvas: unknown }) { seen.startedOn.push(canvas); }
        render() {}
        destroy() {}
    }
    return { Application, Container, Sprite: class {}, Texture: class {}, Graphics: class {}, Rectangle: class {} };
});
vi.mock('./filters', () => ({ DarkenFilter: class {}, AdjustmentFilter: class {} }));
vi.mock('./usePageGuides', () => ({ usePageGuides: ({ isReady, container }: { isReady: boolean; container: unknown }) => { if (isReady) seen.pageGuides.push(container); } }));
vi.mock('./usePerCardGuides', () => ({ usePerCardGuides: vi.fn() }));
vi.mock('./useRegistrationMarks', () => ({ useRegistrationMarks: vi.fn() }));

import PixiVirtualCanvas from './PixiVirtualCanvas';
import { getPixiApp, pixiSingleton, resetPixiSingleton } from './pixiSingleton';

const props: ComponentProps<typeof PixiVirtualCanvas> = {
    cards: [], pages: [], viewportWidth: 100, viewportHeight: 100, scrollTop: 0, zoom: 1,
    globalDarkenMode: 'none', flippedCards: new Set(), guideWidth: 1, cutLineStyle: 'full',
    perCardGuideStyle: 'none', perCardGuideColor: 0, perCardGuidePlacement: 'outside', cutGuideLengthMm: 5,
    registrationMarks: 'none', registrationMarksPortrait: false, isDarkMode: false,
};

describe('PixiVirtualCanvas with an application that exists already', () => {
    const pageGuides = { label: 'page-guides-container' };
    const existing = () => {
        const app = { stage: {}, renderer: { resize: vi.fn() }, render: vi.fn(), destroy: vi.fn() };
        Object.assign(pixiSingleton, {
            app, worldContainer: { scale: { set: vi.fn() }, y: 0 },
            pagesContainer: {}, pageGuidesContainer: pageGuides, cardsContainer: {}, guidesContainer: {},
        });
        return app;
    };
    /** The canvas is known only once the component has rendered it. */
    const drawsOnTheCanvasOnScreen = () => Object.defineProperty(pixiSingleton, 'canvas', { configurable: true, get: () => document.querySelector('canvas'), set: () => {} });

    beforeEach(() => {
        seen.pageGuides = [];
        seen.startedOn = [];
        vi.stubGlobal('matchMedia', () => ({ matches: false }));
    });
    afterEach(() => {
        Object.defineProperty(pixiSingleton, 'canvas', { configurable: true, enumerable: true, writable: true, value: null });
        resetPixiSingleton();
        vi.unstubAllGlobals();
    });

    it('gives the page guides their container', () => {
        existing();
        drawsOnTheCanvasOnScreen();
        render(<PixiVirtualCanvas {...props} />);
        expect(seen.pageGuides.at(-1)).toBe(pageGuides);
        expect(seen.startedOn).toEqual([]);
    });

    it('gives it to them also when the application was still starting', async () => {
        let started = () => {};
        pixiSingleton.isInitializing = true;
        pixiSingleton.initPromise = new Promise<void>((resolve) => { started = resolve; });
        render(<PixiVirtualCanvas {...props} />);
        expect(seen.pageGuides).toEqual([]);
        await act(async () => { existing(); started(); });
        expect(seen.pageGuides.at(-1)).toBe(pageGuides);
    });

    it('starts another one when that one draws on a canvas that is gone', async () => {
        const left = existing();
        pixiSingleton.canvas = document.createElement('canvas');
        const { container } = render(<PixiVirtualCanvas {...props} />);
        await act(async () => { await pixiSingleton.initPromise; });

        const canvas = container.querySelector('canvas');
        expect(seen.startedOn).toEqual([canvas]);
        expect(left.destroy).toHaveBeenCalled();
        expect(pixiSingleton.canvas).toBe(canvas);
        expect(seen.pageGuides.at(-1)).toBe(pixiSingleton.pageGuidesContainer);
    });

    it('leaves the card editor no destroyed application', async () => {
        const { unmount } = render(<PixiVirtualCanvas {...props} />);
        await act(async () => { await pixiSingleton.initPromise; });
        expect(getPixiApp()).toBe(pixiSingleton.app);
        expect(getPixiApp()).not.toBeNull();
        unmount();
        expect(getPixiApp()).toBeNull();
    });
});
