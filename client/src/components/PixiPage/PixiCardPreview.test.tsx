import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import type { Application } from 'pixi.js';

vi.mock('pixi.js', () => ({
    Container: class { addChild() {} destroy() {} },
    Sprite: class { width = 0; height = 0; destroy() {} },
    Texture: { from: () => ({ width: 40, height: 56, destroy: () => {} }) },
    RenderTexture: { create: ({ width, height }: { width: number; height: number }) => ({ width, height, destroy: () => {} }) },
}));
vi.mock('./filters', () => ({ DarkenFilter: class { destroy() {} }, AdjustmentFilter: class { destroy() {} } }));

import { PixiCardPreview } from './PixiCardPreview';
import { setPixiApp } from './pixiSingleton';
import { DEFAULT_RENDER_PARAMS } from '../CardCanvas/types';

describe('the card editor preview', () => {
    const putImageData = vi.fn();

    beforeEach(() => {
        putImageData.mockClear();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ putImageData } as never);
        vi.stubGlobal('ImageData', class {});
        vi.stubGlobal('Image', class { onload = () => {}; set src(_: string) { queueMicrotask(() => this.onload()); } });
        URL.createObjectURL = vi.fn(() => 'blob:picture');
        URL.revokeObjectURL = vi.fn();
    });
    afterEach(() => {
        setPixiApp(null);
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('opened before the page has its application, draws once the application is there', async () => {
        const picture = new Blob(['picture']);
        const preview = (brightness: number) =>
            <PixiCardPreview imageBlob={picture} params={{ ...DEFAULT_RENDER_PARAMS, brightness }} darknessFactor={0.5} width={40} height={56} />;
        setPixiApp(null);
        const { rerender } = render(preview(0));
        await act(async () => {});
        expect(putImageData).not.toHaveBeenCalled();

        const app = { renderer: { render: vi.fn(), extract: { pixels: () => ({ pixels: new Uint8Array(40 * 56 * 4) }) } } };
        setPixiApp(app as unknown as Application);
        rerender(preview(10));
        expect(app.renderer.render).toHaveBeenCalledTimes(1);
        expect(putImageData).toHaveBeenCalledTimes(1);
    });
});
