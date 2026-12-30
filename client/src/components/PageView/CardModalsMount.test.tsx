import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import type { CardModalsLoader } from './cardModals';

// A loader of our own each test: the chunk arrives, or fails as many times as asked
const chunk = vi.hoisted(() => ({ failures: 0, loads: 0, loader: null as CardModalsLoader | null }));
vi.mock('./cardModals', async (importOriginal) => {
    const actual = await importOriginal<typeof import('./cardModals')>();
    return {
        ...actual,
        loadCardModals: () => chunk.loader!.loadCardModals(),
        preloadCardModals: () => chunk.loader!.preloadCardModals(),
        loadedCardModals: () => chunk.loader!.loadedCardModals(),
        subscribeCardModals: (l: () => void) => chunk.loader!.subscribeCardModals(l),
    };
});
vi.mock('./cardModalParts', () => ({ ArtworkModal: () => null, CardEditorModalWrapper: () => null }));

import { CardModalsMount } from './CardModalsMount';
import { useArtworkModalStore } from '@/store/artworkModal';
import { useCardEditorModalStore } from '@/store/cardEditorModal';

const card = { uuid: 'c1', name: 'Sol Ring', order: 0, isUserUpload: false } as never;

describe('CardModalsMount', () => {
    beforeEach(async () => {
        chunk.failures = 0;
        chunk.loads = 0;
        const actual = await vi.importActual<typeof import('./cardModals')>('./cardModals');
        chunk.loader = actual.createCardModalsLoader(async () => {
            chunk.loads++;
            if (chunk.failures > 0) {
                chunk.failures--;
                throw new Error('Failed to fetch dynamically imported module');
            }
            return {
                ArtworkModal: () => <div>artwork modal</div>,
                CardEditorModalWrapper: () => <div>card editor</div>,
            };
        });
    });
    afterEach(() => {
        act(() => {
            if (useArtworkModalStore.getState().open) useArtworkModalStore.getState().closeModal();
            if (useCardEditorModalStore.getState().open) useCardEditorModalStore.getState().closeModal();
        });
        vi.useRealTimers();
    });

    it('loads the modals in idle time and keeps them mounted, closed, as before', async () => {
        vi.useFakeTimers();
        render(<CardModalsMount />);
        expect(screen.queryByText('artwork modal')).not.toBeInTheDocument();
        await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
        expect(screen.getByText('artwork modal')).toBeInTheDocument();
        expect(screen.getByText('card editor')).toBeInTheDocument();
        expect(chunk.loads).toBe(1);
    });

    it('a card opened before the chunk arrived opens as soon as it does, with nothing empty shown', async () => {
        render(<CardModalsMount />);
        act(() => { useArtworkModalStore.getState().openModal({ card, index: 0 }); });
        // While it loads: no dialog, only a quiet note (its appearance is delayed in CSS)
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(screen.getByRole('status')).toHaveTextContent('Opening the card…');
        expect(await screen.findByText('artwork modal')).toBeInTheDocument();
        expect(screen.queryByRole('status')).not.toBeInTheDocument();
        expect(useArtworkModalStore.getState().open).toBe(true);
        expect(chunk.loads).toBe(1);
    });

    it('when the chunk cannot load, says so and tries again on request', async () => {
        chunk.failures = 1;
        render(<CardModalsMount />);
        act(() => { useCardEditorModalStore.getState().openModal({ card, image: null }); });
        expect(await screen.findByRole('alert')).toHaveTextContent('The card window did not load');
        expect(screen.getByText('Check your connection, then try again. If a new version of the app is out, reload the page: your cards and settings are kept.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Reload the page' })).toBeInTheDocument();
        const retry = screen.getByRole('button', { name: 'Try again' });
        expect(retry).toHaveFocus();
        fireEvent.click(retry);
        expect(await screen.findByText('card editor')).toBeInTheDocument();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(useCardEditorModalStore.getState().open).toBe(true);
        expect(chunk.loads).toBe(2);
    });

    it('after a second failure, suggests reloading the page; Close gives up the opening', async () => {
        chunk.failures = 2;
        render(<CardModalsMount />);
        act(() => { useArtworkModalStore.getState().openModal({ card, index: 0 }); });
        await screen.findByRole('alert');
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        expect(await screen.findByText(/Reloading the page usually fixes this/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Reload the page' })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        expect(useArtworkModalStore.getState().open).toBe(false);
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('Escape while it loads cancels the opening', async () => {
        chunk.failures = 1;
        render(<CardModalsMount />);
        act(() => { useArtworkModalStore.getState().openModal({ card, index: 0 }); });
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(useArtworkModalStore.getState().open).toBe(false);
        // The failed load says nothing once the opening is given up
        await act(async () => { await Promise.resolve(); });
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
});
