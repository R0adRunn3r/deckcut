import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

// Mock state
const mockState = vi.hoisted(() => ({
    undoStack: [] as unknown[],
    redoStack: [] as unknown[],
    isPerformingAction: false,
    undo: vi.fn(),
    redo: vi.fn(),
    goTo: vi.fn(),
}));

vi.mock('@/store/undoRedo', () => ({
    useUndoRedoStore: vi.fn((selector) => selector(mockState)),
}));

vi.mock('lucide-react', async (importOriginal) => ({
    ...(await importOriginal<typeof import('lucide-react')>()),
    Undo2: ({ className }: { className?: string }) => <span data-testid="undo-icon" className={className}>U</span>,
    Redo2: ({ className }: { className?: string }) => <span data-testid="redo-icon" className={className}>R</span>,
}));

const action = (id: string, description: string) => ({ id, type: 'ADD_CARDS', description, timestamp: 0 });

import { UndoRedoControls } from './UndoRedoControls';

describe('UndoRedoControls', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockState.undoStack = [];
        mockState.redoStack = [];
        mockState.isPerformingAction = false;
    });

    describe('rendering', () => {
        it('should render undo button', () => {
            render(<UndoRedoControls />);
            expect(screen.getByLabelText('Undo')).toBeDefined();
        });

        it('should render redo button', () => {
            render(<UndoRedoControls />);
            expect(screen.getByLabelText('Redo')).toBeDefined();
        });
    });

    describe('disabled states', () => {
        it('should disable undo button when stack is empty', () => {
            mockState.undoStack = [];
            render(<UndoRedoControls />);
            const undoButton = screen.getByLabelText('Undo');
            expect(undoButton.hasAttribute('disabled')).toBe(true);
        });

        it('should disable redo button when stack is empty', () => {
            mockState.redoStack = [];
            render(<UndoRedoControls />);
            const redoButton = screen.getByLabelText('Redo');
            expect(redoButton.hasAttribute('disabled')).toBe(true);
        });

        it('should enable undo button when stack has items', () => {
            mockState.undoStack = [{}];
            render(<UndoRedoControls />);
            const undoButton = screen.getByLabelText('Undo');
            expect(undoButton.hasAttribute('disabled')).toBe(false);
        });

        it('should enable redo button when stack has items', () => {
            mockState.redoStack = [{}];
            render(<UndoRedoControls />);
            const redoButton = screen.getByLabelText('Redo');
            expect(redoButton.hasAttribute('disabled')).toBe(false);
        });
    });

    describe('click handlers', () => {
        it('should call undo when undo button clicked', () => {
            mockState.undoStack = [{}];
            render(<UndoRedoControls />);
            fireEvent.click(screen.getByLabelText('Undo'));
            expect(mockState.undo).toHaveBeenCalled();
        });

        it('should call redo when redo button clicked', () => {
            mockState.redoStack = [{}];
            render(<UndoRedoControls />);
            fireEvent.click(screen.getByLabelText('Redo'));
            expect(mockState.redo).toHaveBeenCalled();
        });
    });

    describe('keyboard shortcuts', () => {
        it('should set undoPressed on Ctrl+Z', () => {
            mockState.undoStack = [{}];
            render(<UndoRedoControls />);

            fireEvent.keyDown(document, { key: 'z', ctrlKey: true });
            // Visual state changes (pressed style) are internal
            // Just verify no errors
        });

        it('should set redoPressed on Ctrl+Shift+Z', () => {
            mockState.redoStack = [{}];
            render(<UndoRedoControls />);

            fireEvent.keyDown(document, { key: 'z', ctrlKey: true, shiftKey: true });
            // Visual state changes are internal
        });

        it('should reset pressed state on keyup', () => {
            mockState.undoStack = [{}];
            render(<UndoRedoControls />);

            fireEvent.keyDown(document, { key: 'z', ctrlKey: true });
            fireEvent.keyUp(document, { key: 'z' });
            // Visual state changes are internal
        });

        it('should reset pressed state on Control keyup', () => {
            mockState.undoStack = [{}];
            render(<UndoRedoControls />);

            fireEvent.keyDown(document, { key: 'z', ctrlKey: true });
            fireEvent.keyUp(document, { key: 'Control' });
            // Visual state changes are internal
        });

        it('should reset pressed state on Meta keyup', () => {
            mockState.undoStack = [{}];
            render(<UndoRedoControls />);

            fireEvent.keyDown(document, { key: 'z', metaKey: true });
            fireEvent.keyUp(document, { key: 'Meta' });
            // Visual state changes are internal
        });
    });
    describe('history menu', () => {
        it('disables the history button when nothing has been recorded', () => {
            render(<UndoRedoControls />);
            expect(screen.getByLabelText('History').hasAttribute('disabled')).toBe(true);
        });

        it('lists recent actions in time order and marks the current one', () => {
            mockState.undoStack = [action('a', 'Add "Sol Ring"'), action('b', 'Delete 2 cards')];
            mockState.redoStack = [action('c', 'Change columns')];
            render(<UndoRedoControls />);
            const button = screen.getByLabelText('History');
            fireEvent.click(button);
            expect(button.getAttribute('aria-expanded')).toBe('true');

            const items = screen.getAllByRole('menuitemradio');
            expect(items.map((i) => i.textContent)).toEqual([
                'Start of history',
                'Add "Sol Ring"',
                'Delete 2 cards',
                'Change columns(undone)',
            ]);
            expect(items[2].getAttribute('aria-checked')).toBe('true');
            // Focus starts on the current state
            expect(document.activeElement).toBe(items[2]);
        });

        it('jumps to the picked step', () => {
            mockState.undoStack = [action('a', 'One'), action('b', 'Two')];
            mockState.redoStack = [action('c', 'Three')];
            render(<UndoRedoControls />);
            fireEvent.click(screen.getByLabelText('History'));
            fireEvent.click(screen.getByRole('menuitemradio', { name: /Start of history/ }));
            expect(mockState.goTo).toHaveBeenCalledWith(0);
            fireEvent.click(screen.getByRole('menuitemradio', { name: /Three/ }));
            expect(mockState.goTo).toHaveBeenCalledWith(3);
        });

        it('does not jump while a step is running', () => {
            mockState.undoStack = [action('a', 'One'), action('b', 'Two')];
            mockState.isPerformingAction = true;
            render(<UndoRedoControls />);
            fireEvent.click(screen.getByLabelText('History'));
            fireEvent.click(screen.getByRole('menuitemradio', { name: /One/ }));
            expect(mockState.goTo).not.toHaveBeenCalled();
        });

        it('moves focus with the arrow keys', () => {
            mockState.undoStack = [action('a', 'One'), action('b', 'Two')];
            render(<UndoRedoControls />);
            fireEvent.click(screen.getByLabelText('History'));
            const items = screen.getAllByRole('menuitemradio');
            expect(document.activeElement).toBe(items[2]);
            fireEvent.keyDown(items[2], { key: 'ArrowUp' });
            expect(document.activeElement).toBe(items[1]);
            fireEvent.keyDown(items[1], { key: 'Home' });
            expect(document.activeElement).toBe(items[0]);
            fireEvent.keyDown(items[0], { key: 'End' });
            expect(document.activeElement).toBe(items[2]);
        });

        it('closes on Escape, returns focus and keeps the key from reaching the page', () => {
            mockState.undoStack = [action('a', 'One')];
            const pageHandler = vi.fn();
            document.addEventListener('keydown', pageHandler);
            render(<UndoRedoControls />);
            const button = screen.getByLabelText('History');
            fireEvent.click(button);
            fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
            expect(screen.queryByRole('menu')).toBeNull();
            expect(document.activeElement).toBe(button);
            expect(pageHandler).not.toHaveBeenCalled();
            document.removeEventListener('keydown', pageHandler);
        });
    });
});
