import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { PlaceholderCard } from './PlaceholderCard';

describe('PlaceholderCard', () => {
    describe('loading state', () => {
        it('should render loading spinner when no error is provided', () => {
            const { container } = render(<PlaceholderCard />);

            // Should have the spinning loader
            const spinner = container.querySelector('.animate-spin');
            expect(spinner).not.toBeNull();
        });

        it('should not be clickable in loading state', () => {
            const { container } = render(<PlaceholderCard />);

            // Should have pointer-events-none class
            const card = container.firstChild as HTMLElement;
            expect(card.className).toContain('pointer-events-none');
        });
    });

    describe('error state', () => {
        it('should render error message when error is provided', () => {
            render(<PlaceholderCard name="Lightning Bolt" error="Card not found" />);

            // Should show the card name
            expect(screen.getByText(/Lightning Bolt/)).toBeDefined();

            // Should show "not found" message
            expect(screen.getByText('not found')).toBeDefined();

            // Should show "Click to replace" button
            expect(screen.getByText('Click to replace')).toBeDefined();
        });

        it('cuts a long name at a word, and has the whole of it for the pointer and for screen readers', () => {
            const name = 'The Rooster of the Seven Valleys (Promotional printing of the winter fair)';
            for (const props of [{ error: 'Card not found' }, { onTryAgain: vi.fn() }]) {
                const { unmount } = render(<PlaceholderCard name={name} {...props} />);
                expect(screen.getByTitle(name)).toBeInTheDocument();
                expect(screen.getByText('“The Rooster of the Seven Valleys (Promotional printing of…”')).toHaveAttribute('aria-hidden', 'true');
                expect(screen.getByText(name)).toHaveClass('sr-only');
                unmount();
            }
        });

        it('says that there is a choice to make, on a button, when several cards answer the name', () => {
            const onErrorClick = vi.fn();
            render(<PlaceholderCard name="Captain Nell" error="4 cards have this name" toChoose onErrorClick={onErrorClick} />);
            expect(screen.getByText('4 cards have this name')).toBeInTheDocument();
            expect(screen.queryByText('Click to replace')).toBeNull();
            fireEvent.click(screen.getByRole('button', { name: 'Click to choose' }));
            expect(onErrorClick).toHaveBeenCalledTimes(1);
        });

        it('should show the reason when the card failed for another reason', () => {
            const reason = 'Unknown language code "xx". Use one such as fr, de or ja.';
            render(<PlaceholderCard name="Sol Ring" error={reason} />);

            expect(screen.getByText(reason)).toBeDefined();
            expect(screen.queryByText('not found')).toBeNull();
        });

        it('should be clickable in error state', () => {
            const { container } = render(
                <PlaceholderCard name="Test Card" error="Card not found" />
            );

            // Should have pointer-events-auto class
            const card = container.firstChild as HTMLElement;
            expect(card.className).toContain('pointer-events-auto');
        });

        it('should call onErrorClick when clicked in error state', () => {
            const mockOnClick = vi.fn();
            const { container } = render(
                <PlaceholderCard
                    name="Test Card"
                    error="Card not found"
                    onErrorClick={mockOnClick}
                />
            );

            const card = container.firstChild as HTMLElement;
            fireEvent.click(card);

            expect(mockOnClick).toHaveBeenCalledTimes(1);
        });

        it('should not crash if onErrorClick is not provided', () => {
            const { container } = render(
                <PlaceholderCard name="Test Card" error="Card not found" />
            );

            const card = container.firstChild as HTMLElement;
            // Should not throw when clicked
            expect(() => fireEvent.click(card)).not.toThrow();
        });
    });

    describe('a picture that could not be loaded', () => {
        it('says so in plain words, with the card\'s name and a button that asks again; a click beside it is the card\'s own', () => {
            const onTryAgain = vi.fn();
            const onCardClick = vi.fn();
            const { container } = render(<div onClick={onCardClick}><PlaceholderCard name="Sol Ring" onTryAgain={onTryAgain} /></div>);
            expect(container.querySelector('.animate-spin')).toBeNull();
            expect(screen.getByText('“Sol Ring”')).toBeInTheDocument();
            fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
            expect(onTryAgain).toHaveBeenCalledTimes(1);
            expect(onCardClick).not.toHaveBeenCalled();
            fireEvent.click(screen.getByText('The picture could not be loaded'));
            expect(onCardClick).toHaveBeenCalledTimes(1);
            expect(onTryAgain).toHaveBeenCalledTimes(1);
        });

        it('gives way to a card that was not found', () => {
            render(<PlaceholderCard name="Sol Ring" error="Card not found" onTryAgain={vi.fn()} />);
            expect(screen.getByText('Click to replace')).toBeInTheDocument();
            expect(screen.queryByText('Try again')).toBeNull();
        });
    });

    describe('styling', () => {
        it('should apply custom className', () => {
            const { container } = render(
                <PlaceholderCard className="custom-class" />
            );

            const card = container.firstChild as HTMLElement;
            expect(card.className).toContain('custom-class');
        });

        it('should always have black background', () => {
            const { container } = render(<PlaceholderCard />);

            const card = container.firstChild as HTMLElement;
            expect(card.className).toContain('bg-black');
        });
    });
});
