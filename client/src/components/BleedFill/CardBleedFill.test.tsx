import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor, act } from '@testing-library/react';
import type { CardOption } from '@/types';
import type { BorderColorResult } from '@/helpers/borderColor';

const project = vi.hoisted(() => ({
    bleedEdge: true,
    bleedFill: 'extend' as 'extend' | 'mirror' | 'mirror-soft' | 'solid',
    bleedSolidMode: 'border' as 'border' | 'fixed',
    bleedSolidColor: '#000000',
}));

vi.mock('@/store/settings', () => ({
    useSettingsStore: vi.fn((selector) => selector(project)),
}));

vi.mock('@/helpers/undoableActions', () => ({
    undoableUpdateCardBleedFill: vi.fn(() => Promise.resolve()),
}));

vi.mock('@/helpers/cardBorderColor', () => ({
    getCardBorderColor: vi.fn(),
}));

vi.mock('@/db', () => ({ db: { images: { get: vi.fn() }, cardbacks: { get: vi.fn() } } }));

import { CardBleedFill } from './CardBleedFill';
import { undoableUpdateCardBleedFill } from '@/helpers/undoableActions';
import { getCardBorderColor } from '@/helpers/cardBorderColor';

const card = (over: Partial<CardOption> = {}): CardOption => ({
    uuid: 'card-1',
    name: 'Sol Ring',
    order: 0,
    imageId: 'img-1',
    isUserUpload: false,
    ...over,
} as CardOption);

const border = (color: string, dominant: boolean): BorderColorResult => ({
    color, rgb: [0, 0, 0], coverage: dominant ? 0.8 : 0.3, dominant, groups: [], samples: 100,
});

const typeRadio = (name: string) =>
    within(screen.getByRole('radiogroup', { name: 'Bleed type' })).getByRole('radio', { name: new RegExp(`^${name}`) });

describe('CardBleedFill', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        Object.assign(project, { bleedEdge: true, bleedFill: 'extend', bleedSolidMode: 'border', bleedSolidColor: '#000000' });
        vi.mocked(getCardBorderColor).mockResolvedValue(border('#16130e', true));
    });
    // The border measured for the solid picture arrives after some tests' last look: let it land inside act
    afterEach(async () => { await act(async () => {}); });

    it('follows the project by default and says which type that is now', async () => {
        project.bleedFill = 'mirror';
        render(<CardBleedFill card={card()} uuids={['card-1']} />);
        await act(async () => {});
        expect(typeRadio('Follow the project')).toBeChecked();
        expect(screen.getByText('Now: Mirror')).toBeInTheDocument();
        expect(within(screen.getByRole('radiogroup', { name: 'Bleed type' })).getAllByRole('radio')).toHaveLength(5);
    });

    it('a type of its own is written for the card, and following clears it', async () => {
        const { rerender } = render(<CardBleedFill card={card()} uuids={['card-1']} />);
        await act(async () => {});
        fireEvent.click(typeRadio('Soft mirror'));
        expect(undoableUpdateCardBleedFill).toHaveBeenCalledWith(['card-1'], { bleedFill: 'mirror-soft' });

        rerender(<CardBleedFill card={card({ bleedFill: 'mirror-soft' })} uuids={['card-1']} />);
        await act(async () => {});
        expect(typeRadio('Soft mirror')).toBeChecked();
        fireEvent.click(typeRadio('Follow the project'));
        expect(undoableUpdateCardBleedFill).toHaveBeenLastCalledWith(['card-1'], { bleedFill: null });
    });

    it('with several cards selected, says so and writes to all of them', async () => {
        const { rerender } = render(<CardBleedFill card={card()} uuids={['card-1', 'card-2', 'card-3']} />);
        expect(screen.getByText('Changes apply to the 3 selected cards.')).toBeInTheDocument();
        fireEvent.click(typeRadio('Mirror'));
        expect(undoableUpdateCardBleedFill).toHaveBeenCalledWith(['card-1', 'card-2', 'card-3'], { bleedFill: 'mirror' });
        // Not said again where the surrounding block already says it
        rerender(<CardBleedFill card={card()} uuids={['card-1', 'card-2', 'card-3']} selectionNote={false} />);
        expect(screen.queryByText('Changes apply to the 3 selected cards.')).not.toBeInTheDocument();
        await waitFor(() => expect(getCardBorderColor).toHaveBeenCalled());
    });

    it('shows no colour block unless the card ends up solid', async () => {
        render(<CardBleedFill card={card({ bleedFill: 'mirror' })} uuids={['card-1']} />);
        expect(screen.queryByText('Colour')).not.toBeInTheDocument();
        // The border is still measured once, for the little picture of "Solid colour"
        await waitFor(() => expect(getCardBorderColor).toHaveBeenCalledTimes(1));
    });

    it("the solid pictures show the colour this card would really get", async () => {
        const band = (name: string) => typeRadio(name).closest('label')!.querySelector('rect[stroke]');
        // Each card takes its border's colour: the measured one
        const { rerender } = render(<CardBleedFill card={card()} uuids={['card-1']} />);
        await waitFor(() => expect(band('Solid colour')).toHaveAttribute('fill', '#16130e'));
        // Following a solid project: that picture shows it too
        project.bleedFill = 'solid';
        rerender(<CardBleedFill card={card()} uuids={['card-1']} />);
        expect(band('Follow the project')).toHaveAttribute('fill', '#16130e');
        // A colour chosen for the card wins
        rerender(<CardBleedFill card={card({ bleedFillColor: '#ffffff' })} uuids={['card-1']} />);
        expect(band('Solid colour')).toHaveAttribute('fill', '#ffffff');
        // The project's one colour for all
        Object.assign(project, { bleedSolidMode: 'fixed', bleedSolidColor: '#2f7d4a' });
        rerender(<CardBleedFill card={card()} uuids={['card-1']} />);
        expect(band('Solid colour')).toHaveAttribute('fill', '#2f7d4a');
    });

    it('the solid picture is a neutral grey while the border colour is unknown', () => {
        vi.mocked(getCardBorderColor).mockReturnValue(new Promise(() => {}));
        render(<CardBleedFill card={card()} uuids={['card-1']} />);
        const band = typeRadio('Solid colour').closest('label')!.querySelector('rect[stroke]');
        expect(band).toHaveAttribute('fill', '#8c939d');
    });

    it('with solid, shows the border colour as text with where it comes from', async () => {
        render(<CardBleedFill card={card({ bleedFill: 'solid' })} uuids={['card-1']} />);
        expect(screen.getByText("Measuring this card's border")).toBeInTheDocument();
        expect(await screen.findByText('#16130e')).toBeInTheDocument();
        expect(screen.getByText("From this card's border")).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Use Mirror' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Back to/ })).not.toBeInTheDocument();
    });

    it('when the border has no single colour, says so kindly and offers Mirror in one click', async () => {
        vi.mocked(getCardBorderColor).mockResolvedValue(border('#373738', false));
        render(<CardBleedFill card={card({ bleedFill: 'solid' })} uuids={['card-1']} />);
        expect(await screen.findByText("This card's border has more than one colour")).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Use Mirror' }));
        expect(undoableUpdateCardBleedFill).toHaveBeenCalledWith(['card-1'], { bleedFill: 'mirror' });
    });

    it('when there is no border colour at all, says that instead', async () => {
        vi.mocked(getCardBorderColor).mockResolvedValue(null);
        render(<CardBleedFill card={card({ bleedFill: 'solid' })} uuids={['card-1']} />);
        expect(await screen.findByText('No border colour to take')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Use Mirror' })).toBeInTheDocument();
    });

    it("uses the project's colour, in words, when the project has one colour for all", () => {
        Object.assign(project, { bleedFill: 'solid', bleedSolidMode: 'fixed', bleedSolidColor: '#2f7d4a' });
        render(<CardBleedFill card={card()} uuids={['card-1']} />);
        expect(screen.getByText('#2f7d4a')).toBeInTheDocument();
        expect(screen.getByText("The project's colour")).toBeInTheDocument();
        expect(getCardBorderColor).not.toHaveBeenCalled();
    });

    it('another colour can be typed, and the way back returns to the proposal', async () => {
        const { rerender } = render(<CardBleedFill card={card({ bleedFill: 'solid' })} uuids={['card-1']} />);
        await screen.findByText('#16130e');
        const choose = screen.getByRole('button', { name: 'Choose another colour' });
        expect(choose).toHaveAttribute('aria-expanded', 'false');
        fireEvent.click(choose);
        const hex = screen.getByLabelText('Hex');
        fireEvent.change(hex, { target: { value: '#204060' } });
        fireEvent.keyDown(hex, { key: 'Enter' });
        expect(undoableUpdateCardBleedFill).toHaveBeenCalledWith(['card-1'], { bleedFillColor: '#204060' });

        rerender(<CardBleedFill card={card({ bleedFill: 'solid', bleedFillColor: '#204060' })} uuids={['card-1']} />);
        expect(screen.getByText('Chosen for this card')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Back to the border colour' }));
        expect(undoableUpdateCardBleedFill).toHaveBeenLastCalledWith(['card-1'], { bleedFillColor: null });
        expect(choose).toHaveFocus();
    });

    it('offers to pick a colour from the picture', async () => {
        render(<CardBleedFill card={card({ bleedFill: 'solid' })} uuids={['card-1']} />);
        await screen.findByText('#16130e');
        const pick = screen.getByRole('button', { name: 'Pick from the picture' });
        fireEvent.click(pick);
        expect(pick).toHaveAttribute('aria-expanded', 'true');
        expect(pick).toHaveTextContent('Done picking');
        // No picture in the test database: the picker says so rather than showing an empty box
        await waitFor(() => expect(screen.getByText('The picture is not available yet.')).toBeInTheDocument());
    });

    it('brings what "Choose another colour" and "Pick from the picture" open into view, moving only the scrolling box', async () => {
        // They open below the buttons, often past the bottom of the card window
        const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
            const box = (this as HTMLElement).dataset?.testid === 'box';
            return { top: box ? 0 : 500, bottom: box ? 300 : 600, left: 0, right: 300, width: 300, height: box ? 300 : 100, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
        });
        const scrollTo = vi.fn();
        try {
            render(
                <div data-testid="frame" style={{ overflowY: 'hidden' }}>
                    <div data-testid="box" style={{ overflowY: 'auto' }}>
                        <CardBleedFill card={card({ bleedFill: 'solid' })} uuids={['card-1']} />
                    </div>
                </div>,
            );
            const box = screen.getByTestId('box');
            Object.defineProperty(box, 'scrollHeight', { value: 1000 });
            Object.defineProperty(box, 'clientHeight', { value: 300 });
            box.scrollTo = scrollTo as unknown as typeof box.scrollTo;
            await screen.findByText('#16130e');
            fireEvent.click(screen.getByRole('button', { name: 'Choose another colour' }));
            expect(scrollTo).toHaveBeenCalledTimes(1);
            expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 316 }));
            fireEvent.click(screen.getByRole('button', { name: 'Pick from the picture' }));
            expect(scrollTo).toHaveBeenCalledTimes(2);
            // The card window's frame (hidden overflow) never moves, so its header stays in sight
            expect(screen.getByTestId('frame').scrollTop).toBe(0);
        } finally {
            rect.mockRestore();
        }
    });

    it('when bleed is off, the choice is disabled and says why', () => {
        project.bleedEdge = false;
        render(<CardBleedFill card={card({ bleedFill: 'solid' })} uuids={['card-1']} />);
        expect(typeRadio('Solid colour')).toBeDisabled();
        expect(screen.getByRole('radiogroup', { name: 'Bleed type' })).toHaveAccessibleDescription(
            'Bleed is off for this project, so the type only shows once it is on.',
        );
        expect(screen.queryByText('Colour')).not.toBeInTheDocument();
    });
});
