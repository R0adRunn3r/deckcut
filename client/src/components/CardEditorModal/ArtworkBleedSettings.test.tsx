import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { ImageSource } from '../../../../shared/types';
import * as matchers from '@testing-library/jest-dom/matchers';
expect.extend(matchers);
import { ArtworkBleedSettings } from './ArtworkBleedSettings';
import { useArtworkModalStore } from '@/store/artworkModal';
import { useSettingsStore } from '@/store/settings';
import { useSelectionStore } from '@/store/selection';
import { useCardEditorModalStore } from '@/store/cardEditorModal';
import { undoableUpdateCardBleedFill, undoableUpdateCardBleedSettings } from '@/helpers/undoableActions';
import { getHasBuiltInBleed } from '@/helpers/imageSpecs';
import { db } from '@/db';
import type { Mock } from 'vitest';

// Mock dependencies
vi.mock('@/store/artworkModal');
vi.mock('@/store/settings');
vi.mock('@/store/selection');
vi.mock('@/store/cardEditorModal');
vi.mock('@/helpers/undoableActions');
vi.mock('@/helpers/imageSpecs', () => ({
    getHasBuiltInBleed: vi.fn((card) => card?.hasBuiltInBleed ?? false),
}));
vi.mock('@/db', () => ({
    db: {
        cards: {
            get: vi.fn(),
        },
        images: {
            get: vi.fn(),
        },
    },
    ImageSource,
}));

// Mock BleedModeControl to simplify testing
interface MockBleedModeControlProps {
    mode: string;
    onModeChange: (mode: string) => void;
    amount?: number;
    onAmountChange: (amount: number) => void;
    defaultLabel?: string;
    manualLabel?: string;
    noneLabel?: string;
    showNone?: boolean;
}

vi.mock('./BleedModeControl', () => ({
    BleedModeControl: ({ mode, onModeChange, amount, onAmountChange, defaultLabel, manualLabel, noneLabel, showNone = true }: MockBleedModeControlProps) => (
        <div data-testid="bleed-mode-control">
            <div data-testid="mode-display">{mode}</div>
            <div data-testid="default-label">{defaultLabel}</div>
            <div data-testid="option-labels">{[defaultLabel, manualLabel, showNone ? noneLabel : null].filter(Boolean).join(' / ')}</div>
            <button onClick={() => onModeChange('default')}>Set Default</button>
            <button onClick={() => onModeChange('manual')}>Set Manual</button>
            <button onClick={() => onModeChange('none')}>Set None</button>
            <input
                data-testid="amount-input"
                type="number"
                value={amount}
                onChange={(e) => onAmountChange(parseFloat(e.target.value))}
            />
        </div>
    ),
}));

describe('ArtworkBleedSettings', () => {
    const mockCloseModal = vi.fn();
    const mockOpenEditorModal = vi.fn();

    const defaultFrontCard = {
        uuid: 'front-uuid',
        name: 'Front Card',
        bleedMode: 'default',
        imageId: 'img-1',
        linkedBackId: 'back-uuid',
    };

    const defaultBackCard = {
        uuid: 'back-uuid',
        name: 'Back Card',
        bleedMode: 'default',
        imageId: 'img-2',
    };

    beforeEach(() => {
        vi.clearAllMocks();

        // Default Store Mocks
        (useArtworkModalStore as unknown as Mock).mockImplementation((selector) => {
            return selector({
                card: defaultFrontCard,
                closeModal: mockCloseModal,
            });
        });

        (useSettingsStore as unknown as Mock).mockImplementation((selector) => {
            return selector({
                bleedEdgeWidth: 3,
                bleedEdgeUnit: 'mm',
                withBleedSourceAmount: 3.175,
            });
        });

        (useSelectionStore as unknown as Mock).mockImplementation((state) => state);
        (useSelectionStore.getState as unknown as Mock).mockReturnValue({
            selectedCards: new Set(['front-uuid']),
        });

        (useCardEditorModalStore as unknown as Mock).mockReturnValue({
            openModal: mockOpenEditorModal
        });
        (useCardEditorModalStore.getState as unknown as Mock).mockReturnValue({
            openModal: mockOpenEditorModal
        });

        // Default DB Mocks
        (db.cards.get as Mock).mockImplementation((id) => {
            if (id === 'back-uuid') return Promise.resolve(defaultBackCard);
            return Promise.resolve(undefined);
        });

        (db.images.get as Mock).mockResolvedValue({ id: 'img-1', url: 'blob:test' });

        // Reset helper mocks
        vi.mocked(getHasBuiltInBleed).mockReset();
        vi.mocked(getHasBuiltInBleed).mockImplementation((card) => card?.hasBuiltInBleed ?? false);
    });

    describe('Front Face', () => {
        it('renders bleed settings for front face, in the same words as the project\'s Bleed section', () => {
            render(<ArtworkBleedSettings selectedFace="front" />);
            expect(screen.getByRole('heading', { name: 'Bleed for this card' })).toBeInTheDocument();
            expect(screen.getByText("What you set here replaces the project's bleed for this card.")).toBeInTheDocument();
            const builtIn = screen.getByLabelText('Bleed built into the image');
            expect(builtIn).toHaveAccessibleDescription('Tick it when the picture already runs past the cut, as print-ready files do.');
            expect(screen.getByRole('heading', { name: 'Bleed width' })).toBeInTheDocument();
            expect(screen.getByTestId('option-labels')).toHaveTextContent('Same as the project / A different width / No bleed');
        });

        it('initializes with default values when card has no specific settings', () => {
            render(<ArtworkBleedSettings selectedFace="front" />);
            expect(screen.getByTestId('mode-display')).toHaveTextContent('default');
            expect(screen.getByTestId('default-label')).toHaveTextContent('Same as the project');
            // What "same as the project" means for this kind of image
            expect(screen.getByText(/the width the project sets for images without bleed/)).toBeInTheDocument();
        });

        it('says when the settings apply to several selected cards', () => {
            (useSelectionStore as unknown as Mock).mockImplementation((selector) => selector({ selectedCards: new Set(['front-uuid', 'front-uuid-2']) }));
            render(<ArtworkBleedSettings selectedFace="front" />);
            expect(screen.getByText("What you set here replaces the project's bleed for the 2 selected cards.")).toBeInTheDocument();
            // Said once, not again beside the bleed type
            expect(screen.queryByText('Changes apply to the 2 selected cards.')).not.toBeInTheDocument();
        });

        it('initializes with manual values when card has specific settings', async () => {
            const manualCard = {
                ...defaultFrontCard,
                bleedMode: 'generate' as const,
                generateBleedMm: 5.5,
                existingBleedMm: 2.0,
                hasBuiltInBleed: true // trigger source mode logic
            };

            (useArtworkModalStore as unknown as Mock).mockImplementation((selector) => {
                return selector({
                    card: manualCard,
                    closeModal: mockCloseModal,
                });
            });

            vi.mocked(getHasBuiltInBleed).mockReturnValue(true);

            render(<ArtworkBleedSettings selectedFace="front" />);

            await waitFor(() => {
                // Check source amount initialization
                expect(screen.getByLabelText('Bleed built into the image')).toBeChecked();
            });
        });

        it('initializes with checked Built-in Bleed when matched (Standard persistence case)', async () => {
            // In the new model, we persist the detected value to the card, so the card itself will have hasBuiltInBleed = true
            const persistedCard = {
                ...defaultFrontCard,
                hasBuiltInBleed: true, // Persisted
            };

            (useArtworkModalStore as unknown as Mock).mockImplementation((selector) => {
                return selector({
                    card: persistedCard,
                    closeModal: mockCloseModal,
                });
            });

            render(<ArtworkBleedSettings selectedFace="front" />);

            await waitFor(() => {
                expect(screen.getByLabelText('Bleed built into the image')).toBeChecked();
            });

            expect(getHasBuiltInBleed).toHaveBeenCalledWith(persistedCard);
        });

        it('toggling "Bleed built into the image" shows/hides the amount already in the image', () => {
            render(<ArtworkBleedSettings selectedFace="front" />);
            const checkbox = screen.getByLabelText('Bleed built into the image');

            // Should start unchecked (mock reset in beforeEach)
            expect(checkbox).not.toBeChecked();
            expect(screen.queryByRole('heading', { name: 'Bleed already in the image' })).not.toBeInTheDocument();

            fireEvent.click(checkbox);
            expect(checkbox).toBeChecked();

            expect(screen.getByRole('heading', { name: 'Bleed already in the image' })).toBeInTheDocument();
            expect(screen.getAllByTestId('option-labels')[0]).toHaveTextContent('Same as the project / A different amount');
            expect(screen.getByText(/Set 0 mm to ignore it/)).toBeInTheDocument();
            // The width's "same as the project" now means the setting for images with bleed built in
            expect(screen.getByText(/the width the project sets for images with bleed built in/)).toBeInTheDocument();
        });

        it('saves changes correctly', async () => {
            render(<ArtworkBleedSettings selectedFace="front" />);

            // Enable built-in bleed
            fireEvent.click(screen.getByLabelText('Bleed built into the image'));

            // Set Target to None
            const noneBtns = screen.getAllByText('Set None');
            fireEvent.click(noneBtns[noneBtns.length - 1]); // Last one is target



            await waitFor(() => {
                expect(undoableUpdateCardBleedSettings).toHaveBeenCalledWith(
                    ['front-uuid'],
                    expect.objectContaining({
                        hasBuiltInBleed: true,
                        bleedMode: 'none',
                        existingBleedMm: undefined, // Default source
                        generateBleedMm: undefined  // None target
                    })
                );
            });
        });

        it('opens adjust art modal', async () => {
            render(<ArtworkBleedSettings selectedFace="front" />);

            const adjustBtn = screen.getByText('Adjust Art');
            fireEvent.click(adjustBtn);

            expect(mockCloseModal).toHaveBeenCalled();
            expect(mockOpenEditorModal).toHaveBeenCalledWith(expect.objectContaining({
                card: defaultFrontCard
            }));
        });
    });

    describe('Bleed type', () => {
        it('shows the card as stored now, not the copy the modal opened with', async () => {
            (db.cards.get as Mock).mockImplementation((id) => {
                if (id === 'front-uuid') return Promise.resolve({ ...defaultFrontCard, bleedFill: 'mirror' });
                if (id === 'back-uuid') return Promise.resolve(defaultBackCard);
                return Promise.resolve(undefined);
            });
            render(<ArtworkBleedSettings selectedFace="front" />);
            const group = screen.getByRole('radiogroup', { name: 'Bleed type' });
            expect(within(group).getByRole('radio', { name: /^Follow the project/ })).toBeChecked();
            await waitFor(() => expect(within(group).getByRole('radio', { name: /^Mirror/ })).toBeChecked());
        });
    });

    describe('Back Face', () => {
        it('shows warning if no linked back card', async () => {
            // Mock no linked back
            (useArtworkModalStore as unknown as Mock).mockImplementation((selector) => {
                return selector({
                    card: { ...defaultFrontCard, linkedBackId: undefined },
                    closeModal: mockCloseModal,
                });
            });

            render(<ArtworkBleedSettings selectedFace="back" />);

            await waitFor(() => {
                expect(screen.getByText('No back yet')).toBeInTheDocument();
                expect(screen.getByText('Choose a back in the Artwork tab, then set its bleed here.')).toBeInTheDocument();
            });
        });

        it('shows "Same as front" option when linked back exists', async () => {
            render(<ArtworkBleedSettings selectedFace="back" />);

            await waitFor(() => {
                expect(screen.getByLabelText('Same as the front')).toBeInTheDocument();
            });
        });

        it('initializes "Same as front" based on settings comparison', async () => {
            // Mock different settings
            (db.cards.get as Mock).mockResolvedValue({
                ...defaultBackCard,
                bleedMode: 'none' // Front is default
            });

            render(<ArtworkBleedSettings selectedFace="back" />);

            await waitFor(() => {
                expect(screen.getByLabelText('Same as the front')).not.toBeChecked();
            });
        });

        it('hides bleed settings when "Same as front" is checked', async () => {
            render(<ArtworkBleedSettings selectedFace="back" />);

            await waitFor(() => {
                expect(screen.getByLabelText('Same as the front')).toBeChecked();
                expect(screen.queryByText('Bleed for this card')).not.toBeInTheDocument();
            });
        });

        it('saves front settings to back card when "Same as front" is saved', async () => {
            // Mock specific front settings to verify they are copied
            const frontCard = { ...defaultFrontCard, bleedMode: 'none' as const };
            (useArtworkModalStore as unknown as Mock).mockImplementation((selector) => {
                return selector({
                    card: frontCard,
                    closeModal: mockCloseModal,
                });
            });

            render(<ArtworkBleedSettings selectedFace="back" />);

            // Front is "none", back is default: they differ, so "Same as the front" settles unchecked
            await waitFor(() => expect(screen.getByLabelText('Same as the front')).not.toBeChecked());
            fireEvent.click(screen.getByLabelText('Same as the front'));



            await waitFor(() => {
                expect(undoableUpdateCardBleedSettings).toHaveBeenCalledWith(
                    ['back-uuid'], // Should operate on back card
                    expect.objectContaining({
                        bleedMode: 'none'
                    })
                );
            });
        });

        it('"Same as front" copies the front\'s bleed type and colour to the back', async () => {
            const frontCard = { ...defaultFrontCard, bleedFill: 'mirror' as const, bleedFillColor: '#204060' };
            (useArtworkModalStore as unknown as Mock).mockImplementation((selector) => selector({ card: frontCard, closeModal: mockCloseModal }));

            render(<ArtworkBleedSettings selectedFace="back" />);
            await waitFor(() => expect(screen.getByLabelText('Same as the front')).not.toBeChecked());
            fireEvent.click(screen.getByLabelText('Same as the front'));

            await waitFor(() => {
                expect(undoableUpdateCardBleedFill).toHaveBeenCalledWith(['back-uuid'], { bleedFill: 'mirror', bleedFillColor: '#204060' });
            });
        });

        it('saves independent settings for back card when unchecked', async () => {
            render(<ArtworkBleedSettings selectedFace="back" />);

            await waitFor(() => expect(screen.getByLabelText('Same as the front')).toBeInTheDocument());

            fireEvent.click(screen.getByLabelText('Same as the front')); // Uncheck

            // Should now see settings
            expect(screen.getByText('Bleed for this card')).toBeInTheDocument();

            // Change something
            const setNoneBtns = screen.getAllByText('Set None');
            fireEvent.click(setNoneBtns[setNoneBtns.length - 1]); // Target is last



            await waitFor(() => {
                expect(undoableUpdateCardBleedSettings).toHaveBeenCalledWith(
                    ['back-uuid'],
                    expect.objectContaining({
                        bleedMode: 'none'
                    })
                );
            });
        });
    });

    describe('Multi-select Behavior', () => {
        it('applies to multiple front cards', async () => {
            (useSelectionStore.getState as unknown as Mock).mockReturnValue({
                selectedCards: new Set(['front-uuid', 'front-uuid-2']),
            });

            render(<ArtworkBleedSettings selectedFace="front" />);

            // Set target manual
            const manualBtns = screen.getAllByText('Set Manual');
            fireEvent.click(manualBtns[manualBtns.length - 1]); // Target



            await waitFor(() => {
                expect(undoableUpdateCardBleedSettings).toHaveBeenCalledWith(
                    ['front-uuid', 'front-uuid-2'],
                    expect.anything()
                );
            });
        });

        it('ignores multi-select for back face', async () => {
            (useSelectionStore.getState as unknown as Mock).mockReturnValue({
                selectedCards: new Set(['front-uuid', 'front-uuid-2']),
            });

            render(<ArtworkBleedSettings selectedFace="back" />);

            await waitFor(() => expect(screen.getByLabelText('Same as the front')).toBeInTheDocument());

            // Uncheck same as front to set explicit settings
            fireEvent.click(screen.getByLabelText('Same as the front'));



            await waitFor(() => {
                // Should only include the active back card UUID, not multiple
                expect(undoableUpdateCardBleedSettings).toHaveBeenCalledWith(
                    ['back-uuid'],
                    expect.anything()
                );
            });
        });
    });
});
