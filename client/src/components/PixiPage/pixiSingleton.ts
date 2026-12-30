/** The one PixiJS application: WebGL contexts are expensive to create. */

import { Application, Container } from 'pixi.js';

interface PixiSingletonState {
    app: Application | null;
    canvas: HTMLCanvasElement | null;
    worldContainer: Container | null;
    pagesContainer: Container | null;
    pageGuidesContainer: Container | null;
    cardsContainer: Container | null;
    guidesContainer: Container | null;
    initPromise: Promise<void> | null;
    isInitializing: boolean;
}

export const pixiSingleton: PixiSingletonState = {
    app: null,
    canvas: null,
    worldContainer: null,
    pagesContainer: null,
    pageGuidesContainer: null,
    cardsContainer: null,
    guidesContainer: null,
    initPromise: null,
    isInitializing: false,
};

let pixiApp: Application | null = null;

export function resetPixiSingleton(): void {
    if (pixiSingleton.app) {
        try {
            pixiSingleton.app.ticker?.stop();
            pixiSingleton.app.destroy(true, {
                children: true,
                texture: true,
                textureSource: true,
            });
        } catch (e) {
            console.warn('[PixiSingleton] Error during cleanup:', e);
        }
    }
    pixiSingleton.app = null;
    pixiSingleton.canvas = null;
    pixiSingleton.worldContainer = null;
    pixiSingleton.pagesContainer = null;
    pixiSingleton.pageGuidesContainer = null;
    pixiSingleton.cardsContainer = null;
    pixiSingleton.guidesContainer = null;
    pixiSingleton.initPromise = null;
    pixiSingleton.isInitializing = false;
    pixiApp = null;
}

export function setPixiApp(app: Application | null): void {
    pixiApp = app;
}

export function getPixiApp(): Application | null {
    return pixiApp;
}

// PixiJS does not survive hot module replacement: reload the page instead
if (import.meta.hot) {
    import.meta.hot.accept(() => {
        import.meta.hot!.invalidate();
    });
}
