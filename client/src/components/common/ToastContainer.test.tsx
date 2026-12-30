import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { useToastStore } from '@/store/toast';
import { useSettingsStore } from '@/store/settings';
import { addGameForTests } from '@/games/registry';
import type { BulkState } from '@/games/types';
import { inventedModuleWith, smallCatalogue } from '@/games/invented/smallCatalogue.testutil';
import { ToastContainer } from './ToastContainer';

describe('ToastContainer', () => {
    const writeText = vi.fn<(text: string) => Promise<void>>();

    beforeEach(() => {
        useToastStore.getState().clearToasts();
        writeText.mockReset().mockResolvedValue(undefined);
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    });

    afterEach(() => {
        vi.useRealTimers();
        useToastStore.getState().clearToasts();
    });

    it('should render nothing when there are no toasts', () => {
        const { container } = render(<ToastContainer />);
        expect(container.firstChild).toBeNull();
    });

    it('keeps normal toasts quiet: no copy button', () => {
        act(() => {
            useToastStore.getState().addToast({ type: 'success', message: 'Copied Decklist!', dismissible: true });
        });
        render(<ToastContainer />);

        expect(screen.getByText('Copied Decklist!')).toBeDefined();
        expect(screen.queryByRole('button', { name: 'Copy message' })).toBeNull();
        expect(screen.getByRole('button', { name: 'Dismiss' })).toBeDefined();
    });

    it('shows what is no success in the neutral colour, not in green', () => {
        act(() => {
            useToastStore.getState().addToast({ type: 'success', message: 'Copied Decklist!', dismissible: true });
            useToastStore.getState().addToast({ type: 'info', message: 'One card was not found.', dismissible: true });
        });
        render(<ToastContainer />);

        const [done, toKnow] = screen.getAllByRole('status');
        expect(done).toHaveClass('bg-green-600');
        expect(toKnow).toHaveClass('bg-gray-700');
        expect(toKnow).not.toHaveClass('bg-green-600');
        expect(toKnow.querySelector('.animate-spin')).toBeNull();
    });

    it('makes error text selectable and copies it with the copy button', async () => {
        const message = 'Failed to fetch cards: 500 Internal Server Error - {"detail":"boom"}';
        act(() => useToastStore.getState().showErrorToast(message));
        render(<ToastContainer />);

        expect(screen.getByRole('alert')).toBeDefined();
        expect(screen.getByText(message).className).toContain('select-text');

        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Copy message' }));
        });

        expect(writeText).toHaveBeenCalledWith(message);
        expect(screen.getByRole('button', { name: 'Copied' })).toBeDefined();
    });

    it('selects the text when the clipboard cannot be used', async () => {
        writeText.mockRejectedValue(new Error('denied'));
        act(() => useToastStore.getState().showErrorToast('Something broke'));
        render(<ToastContainer />);

        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Copy message' }));
        });

        expect(window.getSelection()?.toString()).toBe('Something broke');
    });

    describe('while cards wait for a card list that is loading', () => {
        let state: BulkState;
        let changed: () => void;
        let remove: () => void;
        const set = (next: BulkState) => act(() => { state = next; changed(); });
        const game = inventedModuleWith({
            ...smallCatalogue,
            bulk: { state: () => ({ ...state }), subscribe: (listener) => { changed = listener; return () => undefined; }, load: async () => undefined },
        });

        beforeEach(() => {
            state = { phase: 'loading', percent: 12 };
            changed = () => undefined;
            remove = addGameForTests(game);
        });
        afterEach(() => {
            remove();
            useSettingsStore.setState({ showProcessingToasts: true });
        });

        it('says over the page what the line under Add Cards says, from when they are asked for until the list is there', () => {
            const { container } = render(<ToastContainer />);
            // Nobody waits yet: the line under Add Cards says it alone
            expect(container).toBeEmptyDOMElement();
            let done = () => {};
            act(() => { done = useToastStore.getState().askFor([game.id]); });
            expect(screen.getByRole('status')).toHaveTextContent('Loading the card list… 12%');
            set({ phase: 'loading', percent: 60 });
            expect(screen.getByRole('status')).toHaveTextContent('Loading the card list… 60%');
            expect(screen.getByText('60%')).toHaveAttribute('aria-live', 'off');
            set({ phase: 'ready' });
            expect(screen.queryByRole('status')).toBeNull();
            act(() => done());
            expect(container).toBeEmptyDOMElement();
        });

        it('goes when nobody waits any more, and is there once for two lists of one game', () => {
            render(<ToastContainer />);
            const done: (() => void)[] = [];
            act(() => { done.push(useToastStore.getState().askFor([game.id]), useToastStore.getState().askFor([game.id])); });
            expect(screen.getAllByRole('status')).toHaveLength(1);
            act(() => done[0]());
            expect(screen.getAllByRole('status')).toHaveLength(1);
            act(() => done[1]());
            expect(screen.queryByRole('status')).toBeNull();
        });

        it('can be closed, and is not shown to who has turned such messages off', () => {
            const { unmount } = render(<ToastContainer />);
            let done = () => {};
            act(() => { done = useToastStore.getState().askFor([game.id]); });
            fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
            set({ phase: 'loading', percent: 70 });
            expect(screen.queryByRole('status')).toBeNull();
            unmount();
            useSettingsStore.setState({ showProcessingToasts: false });
            render(<ToastContainer />);
            expect(screen.queryByRole('status')).toBeNull();
            act(() => done());
        });

        it('says nothing for games whose cards are asked for one by one', () => {
            render(<ToastContainer />);
            let done = () => {};
            act(() => { done = useToastStore.getState().askFor(['mtg', 'pokemon', 'own-game', 'a-later-game']); });
            expect(screen.queryByRole('status')).toBeNull();
            act(() => done());
        });
    });

    it('keeps a message that can be closed in sight, whole, for as long as it is there', () => {
        vi.useFakeTimers();
        const long = `10 lines were left out: ${'“A line that was left out”, '.repeat(3)}and 7 more.`;
        act(() => {
            const toasts = useToastStore.getState();
            toasts.scheduleRemoval(toasts.addToast({ type: 'copy', message: long, dismissible: true }), 12000);
        });
        render(<ToastContainer />);
        const box = screen.getByRole('status');
        // The animation of a short word of success ends out of sight after two seconds
        expect(box.className).not.toContain('animate-fade-in-out');
        expect(screen.getByText(long).className).not.toContain('whitespace-nowrap');
        fireEvent.mouseEnter(box);
        act(() => { vi.advanceTimersByTime(60000); });
        expect(screen.getByText(long)).toBeDefined();
        fireEvent.mouseLeave(box);
        act(() => { vi.advanceTimersByTime(4000); });
        expect(screen.queryByText(long)).toBeNull();
    });

    it('keeps an error open while the pointer is on it', () => {
        vi.useFakeTimers();
        act(() => useToastStore.getState().showErrorToast('Read me slowly'));
        render(<ToastContainer />);

        fireEvent.mouseEnter(screen.getByRole('alert'));
        act(() => { vi.advanceTimersByTime(20000); });
        expect(screen.getByText('Read me slowly')).toBeDefined();

        fireEvent.mouseLeave(screen.getByRole('alert'));
        act(() => { vi.advanceTimersByTime(4000); });
        expect(screen.queryByText('Read me slowly')).toBeNull();
    });
});
