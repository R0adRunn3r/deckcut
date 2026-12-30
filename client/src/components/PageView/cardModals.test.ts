import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('./cardModalParts', () => ({ ArtworkModal: () => null, CardEditorModalWrapper: () => null }));

import { createCardModalsLoader, failedModuleUrl, retryUrl, type CardModals } from './cardModals';

const parts: CardModals = { ArtworkModal: () => null, CardEditorModalWrapper: () => null };
const chromeError = new TypeError('Failed to fetch dynamically imported module: https://deckcut.example/assets/cardModalParts-AbC123.js');

describe('createCardModalsLoader', () => {
    afterEach(() => { vi.useRealTimers(); });

    it('loads once, however often it is asked', async () => {
        const importer = vi.fn(async () => parts);
        const l = createCardModalsLoader(importer);
        expect(l.loadedCardModals()).toBeNull();
        l.preloadCardModals();
        l.preloadCardModals();
        const m = await l.loadCardModals();
        expect(importer).toHaveBeenCalledTimes(1);
        expect(importer).toHaveBeenCalledWith(null);
        expect(m.ArtworkModal).toBe(parts.ArtworkModal);
        expect(l.loadedCardModals()).toEqual(parts);
        l.preloadCardModals();
        await l.loadCardModals();
        expect(importer).toHaveBeenCalledTimes(1);
    });

    it('tells its listeners when the components arrive', async () => {
        const l = createCardModalsLoader(async () => parts);
        const listener = vi.fn();
        const stop = l.subscribeCardModals(listener);
        await l.loadCardModals();
        expect(listener).toHaveBeenCalledTimes(1);
        stop();
    });

    it('forgets a failed load; the next one asks for the failed address under a new one', async () => {
        const importer = vi.fn()
            .mockRejectedValueOnce(chromeError)
            .mockResolvedValueOnce(parts);
        const l = createCardModalsLoader(importer);
        l.preloadCardModals(); // quiet
        await expect(l.loadCardModals()).rejects.toThrow('Failed to fetch');
        expect(l.loadedCardModals()).toBeNull();
        await expect(l.loadCardModals()).resolves.toEqual(parts);
        expect(importer).toHaveBeenNthCalledWith(1, null);
        expect(importer).toHaveBeenNthCalledWith(2, 'https://deckcut.example/assets/cardModalParts-AbC123.js?retry=2');
    });

    it('an attempt that never settles counts as failed, and a late arrival is still used', async () => {
        vi.useFakeTimers();
        let arrive: (m: CardModals) => void = () => {};
        const importer = vi.fn(() => new Promise<CardModals>((resolve) => { arrive = resolve; }));
        const l = createCardModalsLoader(importer, 1000);
        const listener = vi.fn();
        l.subscribeCardModals(listener);
        const first = l.loadCardModals();
        const check = expect(first).rejects.toThrow('took too long');
        await vi.advanceTimersByTimeAsync(1000);
        await check;
        arrive(parts);
        await vi.advanceTimersByTimeAsync(0);
        expect(l.loadedCardModals()).toEqual(parts);
        expect(listener).toHaveBeenCalledTimes(1);
    });
});

describe('failedModuleUrl / retryUrl', () => {
    it('reads the address from Chrome and Firefox messages, not from Safari\'s', () => {
        expect(failedModuleUrl(chromeError)).toBe('https://deckcut.example/assets/cardModalParts-AbC123.js');
        expect(failedModuleUrl(new TypeError('error loading dynamically imported module: http://localhost:4173/assets/x-1.js'))).toBe('http://localhost:4173/assets/x-1.js');
        expect(failedModuleUrl(new TypeError('Importing a module script failed.'))).toBeNull();
        expect(failedModuleUrl(undefined)).toBeNull();
    });

    it('gives the same module a new address', () => {
        expect(retryUrl('https://a.example/assets/x.js', 1)).toBe('https://a.example/assets/x.js?retry=1');
        expect(retryUrl('https://a.example/assets/x.js?retry=1', 2)).toBe('https://a.example/assets/x.js?retry=2');
    });
});
