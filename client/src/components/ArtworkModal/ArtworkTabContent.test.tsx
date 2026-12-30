import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';

// Mock settings store
vi.mock('@/store', () => ({
    useSettingsStore: vi.fn((selector) => {
        const state = {
            preferredArtSource: 'scryfall',
            favoriteMpcSources: [],
        };
        return selector(state);
    }),
}));

vi.mock('flowbite-react', () => ({
    Button: ({ children, onClick, color, className, size, disabled, title }: { children: React.ReactNode; onClick?: () => void; color?: string; className?: string; size?: string; disabled?: boolean; title?: string }) => (
        <button onClick={onClick} data-color={color} className={className} data-size={size} disabled={disabled} title={title}>{children}</button>
    ),
    Checkbox: ({ checked, onChange, className }: { checked: boolean; onChange: (e: { target: { checked: boolean } }) => void; className?: string }) => (
        <input type="checkbox" checked={checked} onChange={onChange} className={className} data-testid="apply-to-all-checkbox" />
    ),
}));

vi.mock('lucide-react', () => ({
    Search: ({ className }: { className?: string }) => <span data-testid="search-icon" className={className}>🔍</span>,
    Filter: ({ className }: { className?: string }) => <span data-testid="filter-icon" className={className}>Funnel</span>,
    Image: ({ className }: { className?: string }) => <span data-testid="image-icon" className={className}>🖼️</span>,
    Settings: ({ className }: { className?: string }) => <span data-testid="settings-icon" className={className}>⚙️</span>,
}));

vi.mock('./CardbackLibrary', () => ({
    CardbackLibrary: () => <div data-testid="cardback-library">CardbackLibrary</div>,
}));

// Mock the CardArtContent component (imported from its own module, not through the common barrel)
vi.mock('../common/CardArtContent', () => {
    return {
        CardArtContent: ({ artSource, onSelectPrinting, game, face, query }: { artSource: string; onSelectPrinting?: (print: unknown, face: number) => void; game?: string; face?: number; query?: string }) => {
            let testId = 'mpc-art-content';
            if (artSource === 'scryfall') testId = 'scryfall-art-content';
            if (artSource === 'upload-library') testId = 'upload-library-art-content';
            return (
                <div
                    data-testid={testId}
                    data-game={game}
                    data-face={face}
                    data-query={query}
                    onClick={() => onSelectPrinting?.({ name: 'Test Card' }, face ?? 0)}
                >
                    {`CardArtContent-${artSource}`}
                </div>
            );
        },
    };
});

vi.mock('@/helpers/cardbackLibrary', () => ({
    isCardbackId: (id: string) => id?.startsWith('cardback-'),
}));

import { ArtworkTabContent, type ArtworkTabContentProps } from './ArtworkTabContent';

describe('ArtworkTabContent', () => {
    const defaultProps: ArtworkTabContentProps = {
        modalCard: { uuid: '1', name: 'Test Card', order: 0, isUserUpload: false },
        linkedBackCard: undefined,
        selectedFace: 'front',
        isDFC: false,
        previewCardData: null,
        showCardbackLibrary: false,
        setShowCardbackLibrary: vi.fn(),
        applyToAll: false,
        setApplyToAll: vi.fn(),
        tabLabels: { front: 'Test Card', back: 'Back' },
        defaultCardbackId: 'default-cardback',
        hasUploadLibraryItems: false,
        displayName: 'Test Card',
        displaySelectedArtId: undefined,
        finalProcessedDisplayUrl: null,
        zoomLevel: 100,
        onOpenSearch: vi.fn(),
        onSelectCardback: vi.fn(),
        onSetAsDefaultCardback: vi.fn(),
        onSelectPrinting: vi.fn(),
        onSelectMpcArt: vi.fn(),
        onClose: vi.fn(),
        onRequestDelete: vi.fn(),
        onExecuteDelete: vi.fn(),
        artSource: 'scryfall',
        setArtSource: vi.fn(),
    };

    beforeEach(() => {
        vi.clearAllMocks();
    });

    describe('rendering', () => {
        it('should return null when modalCard is null', () => {
            const { container } = render(<ArtworkTabContent {...defaultProps} modalCard={null} />);
            expect(container.innerHTML).toBe('');
        });

        it('should render search button', () => {
            render(<ArtworkTabContent {...defaultProps} />);
            expect(screen.getAllByText('Search for a different card...').length).toBeGreaterThan(0);
        });

        it('should render apply-to-all checkbox', () => {
            render(<ArtworkTabContent {...defaultProps} />);
            expect(screen.getByTestId('apply-to-all-checkbox')).toBeDefined();
        });

        it('should render card name in apply-to-all label', () => {
            render(<ArtworkTabContent {...defaultProps} />);
            expect(screen.getByText(/Apply to all cards named "Test Card"/)).toBeDefined();
        });
    });

    describe('search button', () => {
        it('should call onOpenSearch when clicked', () => {
            render(<ArtworkTabContent {...defaultProps} />);
            fireEvent.click(screen.getAllByText('Search for a different card...')[0]);
            expect(defaultProps.onOpenSearch).toHaveBeenCalled();
        });
    });

    describe('apply to all', () => {
        it('should call setApplyToAll when checkbox changes', () => {
            render(<ArtworkTabContent {...defaultProps} />);
            const checkbox = screen.getByTestId('apply-to-all-checkbox');
            fireEvent.click(checkbox);
            expect(defaultProps.setApplyToAll).toHaveBeenCalled();
        });
    });

    describe('scryfall art content', () => {
        it('should render scryfall art content when artSource is scryfall', () => {
            render(<ArtworkTabContent {...defaultProps} />);
            expect(screen.getByTestId('scryfall-art-content')).toBeDefined();
        });

        // Note: Get All Prints button is now hidden for Scryfall (prints auto-load)
        // The button only shows for MPC as "Get All Art"
    });

    describe('mpc art content', () => {
        it('should render mpc art content when artSource is mpc', () => {
            render(<ArtworkTabContent {...defaultProps} artSource="mpc" />);
            expect(screen.getByTestId('mpc-art-content')).toBeDefined();
        });

        // Note: Get All Art button was removed - MPC search is automatic via useMpcSearch hook
    });

    describe('a card whose game has no catalogue', () => {
        it('offers only the person\'s own pictures: no catalogue content mounted, no search', () => {
            render(<ArtworkTabContent {...defaultProps} artSource="upload-library" cardGame="own-game" />);
            expect(screen.getByTestId('upload-library-art-content')).toBeDefined();
            expect(screen.queryByTestId('scryfall-art-content')).toBeNull();
            expect(screen.queryByTestId('mpc-art-content')).toBeNull();
            expect(screen.queryByText('Search for a different card...')).toBeNull();
        });

        it('still offers the card backs on the back face', () => {
            render(<ArtworkTabContent
                {...defaultProps}
                cardGame="own-game"
                artSource="upload-library"
                selectedFace="back"
                linkedBackCard={{ uuid: '2', name: 'Back', order: 0, isUserUpload: false }}
            />);
            expect(screen.getAllByText('Use Cardback').length).toBeGreaterThan(0);
        });

        it('keeps the catalogue for a card of a game that has one', () => {
            render(<ArtworkTabContent {...defaultProps} cardGame="pokemon" />);
            expect(screen.getByTestId('scryfall-art-content')).toBeDefined();
            expect(screen.getAllByText('Search for a different card...').length).toBeGreaterThan(0);
        });
    });

    describe("the card's own game", () => {
        it('gives every place it looks in the game of the card, not the project\'s', () => {
            render(<ArtworkTabContent {...defaultProps} cardGame="pokemon" />);
            expect(screen.getByTestId('scryfall-art-content')).toHaveAttribute('data-game', 'pokemon');
            expect(screen.getByTestId('upload-library-art-content')).toHaveAttribute('data-game', 'pokemon');
        });

        it('mounts a second source only for a card whose game has one: no other game\'s source is asked', () => {
            const first = render(<ArtworkTabContent {...defaultProps} cardGame="mtg" />);
            expect(screen.getByTestId('mpc-art-content')).toHaveAttribute('data-game', 'mtg');
            first.unmount();

            render(<ArtworkTabContent {...defaultProps} cardGame="pokemon" />);
            expect(screen.queryByTestId('mpc-art-content')).toBeNull();
        });

        it('passes on the printing that was chosen, with its face', () => {
            const onSelectPrinting = vi.fn();
            render(<ArtworkTabContent {...defaultProps} cardGame="mtg" onSelectPrinting={onSelectPrinting} />);
            fireEvent.click(screen.getByTestId('scryfall-art-content'));
            expect(onSelectPrinting).toHaveBeenCalledWith({ name: 'Test Card' }, 0);
        });
    });

    describe('a two-faced card', () => {
        const back = { uuid: '2', name: 'Back Face', order: 0, isUserUpload: false };

        it('lists the front faces on the front, and the second faces on the back for the card that is its back', () => {
            const view = render(<ArtworkTabContent {...defaultProps} isDFC={true} linkedBackCard={back} />);
            expect(screen.getByTestId('scryfall-art-content')).toHaveAttribute('data-face', '0');
            view.rerender(<ArtworkTabContent {...defaultProps} isDFC={true} linkedBackCard={back} selectedFace="back" displayName="Back Face" tabLabels={{ front: 'Test Card', back: 'Back Face' }} />);
            expect(screen.getByTestId('scryfall-art-content')).toHaveAttribute('data-face', '1');
            // The printings are the front card's, whatever the back is now
            expect(screen.getByTestId('scryfall-art-content')).toHaveAttribute('data-query', 'Test Card');
            // The card's own second face; a card back is one step away
            expect(screen.queryByTestId('cardback-library')).toBeNull();
            expect(screen.getAllByText('Use Cardback').length).toBeGreaterThan(0);
        });

        for (const [what, card, uploads] of [
            ['a card back', { uuid: '2', name: 'Blank (No Back)', order: 0, isUserUpload: false, imageId: 'cardback_builtin_blank', source: 'cardback' }, 'Back Face'],
            ['an upload', { uuid: '2', name: 'my scan 01', order: 0, isUserUpload: true, imageId: 'ab'.repeat(32), source: 'upload-library' }, 'my scan 01'],
            ['missing', undefined, 'Back Face'],
        ] as const) {
            it(`offers its second face, the uploads and the card backs when its back is ${what}`, () => {
                render(<ArtworkTabContent
                    {...defaultProps} cardGame="mtg" isDFC={true} linkedBackCard={card as never} selectedFace="back"
                    displayName={card?.name ?? 'Test Card'} tabLabels={{ front: 'Test Card', back: 'Back Face' }}
                />);
                expect(screen.queryByTestId('cardback-library')).toBeNull();
                expect(screen.getByTestId('scryfall-art-content')).toHaveAttribute('data-query', 'Test Card');
                expect(screen.getByTestId('scryfall-art-content')).toHaveAttribute('data-face', '1');
                // A community lists the second face under its own name; the person's pictures are looked for by
                // that name too, except that a back that is one of them is found by its own
                expect(screen.getByTestId('mpc-art-content')).toHaveAttribute('data-query', 'Back Face');
                expect(screen.getByTestId('upload-library-art-content')).toHaveAttribute('data-query', uploads);
                expect(screen.getAllByText('Use Cardback').length).toBeGreaterThan(0);
            });
        }

        it('lists front faces on the back of a card that is not two-faced (another card as its back)', () => {
            render(<ArtworkTabContent {...defaultProps} linkedBackCard={back} selectedFace="back" />);
            expect(screen.getByTestId('scryfall-art-content')).toHaveAttribute('data-face', '0');
        });
    });

    describe('cardback library', () => {
        it('should show Use Cardback button for back face without DFC', () => {
            render(<ArtworkTabContent
                {...defaultProps}
                selectedFace="back"
                linkedBackCard={{ uuid: '2', name: 'Back', order: 0, isUserUpload: false }}
            />);
            expect(screen.getAllByText('Use Cardback').length).toBeGreaterThan(0);
        });

        it('should call setShowCardbackLibrary when Use Cardback clicked', () => {
            const setShowCardbackLibrary = vi.fn();
            render(<ArtworkTabContent
                {...defaultProps}
                selectedFace="back"
                linkedBackCard={{ uuid: '2', name: 'Back', order: 0, isUserUpload: false }}
                setShowCardbackLibrary={setShowCardbackLibrary}
            />);
            fireEvent.click(screen.getAllByText('Use Cardback')[0]);
            expect(setShowCardbackLibrary).toHaveBeenCalledWith(true);
        });

        it('is the back of a card with one face whose back is a card back, or that has none', () => {
            const view = render(<ArtworkTabContent
                {...defaultProps}
                selectedFace="back"
                linkedBackCard={{ uuid: '2', name: 'Rose', order: 0, isUserUpload: false, imageId: 'cardback_builtin_mtg', source: 'cardback' }}
            />);
            expect(screen.getByTestId('cardback-library')).toBeDefined();
            expect(screen.queryByTestId('scryfall-art-content')).toBeNull();
            view.rerender(<ArtworkTabContent {...defaultProps} selectedFace="back" linkedBackCard={undefined} />);
            expect(screen.getByTestId('cardback-library')).toBeDefined();
        });

        it('opens on the back of a two-faced card once it is asked for', () => {
            render(<ArtworkTabContent
                {...defaultProps}
                selectedFace="back"
                isDFC={true}
                showCardbackLibrary={true}
                linkedBackCard={{ uuid: '2', name: 'Back', order: 0, isUserUpload: false }}
            />);
            expect(screen.getByTestId('cardback-library')).toBeDefined();
            expect(screen.queryByText('Use Cardback')).toBeNull();
        });
    });

    // Note: Loading state tests removed - isGettingMore prop was removed
    // CardArtContent now handles loading state internally via its own search hooks
});
