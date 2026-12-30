import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import React from 'react';

const mockState = vi.hoisted(() => ({
    bleedEdgeWidth: 3,
    bleedEdge: true,
    bleedEdgeUnit: 'mm' as 'mm' | 'in',
    withBleedSourceAmount: 3.175,
    withBleedTargetMode: 'global' as 'global' | 'manual' | 'none',
    withBleedTargetAmount: 3,
    noBleedTargetMode: 'global' as 'global' | 'manual' | 'none',
    noBleedTargetAmount: 3,
    bleedFill: 'extend' as 'extend' | 'mirror' | 'mirror-soft' | 'solid',
    bleedSolidMode: 'border' as 'border' | 'fixed',
    bleedSolidColor: '#000000',
    keepTransparency: true,
}));

const mockSetters = vi.hoisted(() => ({
    setBleedEdgeWidth: vi.fn(),
    setBleedEdge: vi.fn(),
    setBleedEdgeUnit: vi.fn(),
    setWithBleedSourceAmount: vi.fn(),
    setWithBleedTargetMode: vi.fn(),
    setWithBleedTargetAmount: vi.fn(),
    setNoBleedTargetMode: vi.fn(),
    setNoBleedTargetAmount: vi.fn(),
    setBleedFill: vi.fn(),
    setBleedSolidMode: vi.fn(),
    setBleedSolidColor: vi.fn(),
    setKeepTransparency: vi.fn(),
}));

vi.mock('@/store/settings', () => ({
    useSettingsStore: vi.fn((selector) => selector({ ...mockState, ...mockSetters })),
}));

vi.mock('@/components/common', () => ({
    NumberInput: React.forwardRef(({ id, disabled, defaultValue, onChange, onBlur }: { id?: string; disabled?: boolean; defaultValue?: number; onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void; onBlur?: () => void }, ref: React.Ref<HTMLInputElement>) => (
        <input ref={ref} id={id} type="number" disabled={disabled} defaultValue={defaultValue} onChange={onChange} onBlur={onBlur} />
    )),
}));

vi.mock('@/hooks/useInputHooks', () => ({
    useNormalizedInput: (value: number, onChange: (v: number) => void) => ({
        inputRef: { current: null },
        defaultValue: value,
        handleChange: (e: React.ChangeEvent<HTMLInputElement>) => {
            const val = parseFloat(e.target.value);
            if (!isNaN(val)) onChange(val);
        },
        handleBlur: vi.fn(),
    }),
}));

vi.mock('@/components/CardEditorModal/SourceBleedInput', () => ({
    SourceBleedInput: ({ label }: { label?: string }) => <div data-testid="source-bleed-input">{label}</div>,
}));

vi.mock('@/components/CardEditorModal/BleedModeControl', () => ({
    BleedModeControl: ({ idPrefix, defaultLabel, manualLabel, noneLabel }: { idPrefix: string; defaultLabel?: React.ReactNode; manualLabel?: React.ReactNode; noneLabel?: string }) => (
        <div data-testid={`bleed-mode-control-${idPrefix}`}>{defaultLabel} / {manualLabel} / {noneLabel}</div>
    ),
}));

import { BleedSection } from './BleedSection';

const typeGroup = () => screen.getByRole('radiogroup', { name: 'Bleed type' });
const typeRadio = (name: string) => within(typeGroup()).getByRole('radio', { name: new RegExp(`^${name}`) });

describe('BleedSection', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        Object.assign(mockState, {
            bleedEdge: true,
            bleedEdgeWidth: 3,
            bleedEdgeUnit: 'mm',
            bleedFill: 'extend',
            bleedSolidMode: 'border',
            bleedSolidColor: '#000000',
            keepTransparency: true,
        });
    });

    describe('transparent areas', () => {
        it.each([[true, true], [true, false], [false, true]])('has a switch of its own, the same with bleed on (%s) or off', (bleedEdge, keepTransparency) => {
            Object.assign(mockState, { bleedEdge, keepTransparency });
            render(<BleedSection />);
            const sw = screen.getByRole('switch', { name: 'Keep transparent areas' });
            expect(sw).toBeEnabled();
            expect(sw).toHaveAttribute('aria-checked', String(keepTransparency));
            expect(sw).toHaveAccessibleDescription('In pictures you upload, nothing is printed there, nor in the bleed beside them.');
            // Between the bleed type and the rules by image source
            expect(typeGroup().compareDocumentPosition(sw) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
            expect(screen.getByText('By image source').compareDocumentPosition(sw) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
            fireEvent.click(sw);
            expect(mockSetters.setKeepTransparency).toHaveBeenCalledWith(!keepTransparency);
        });
    });

    describe('bleed on or off', () => {
        it('has a switch that turns bleed off', () => {
            render(<BleedSection />);
            const sw = screen.getByRole('switch', { name: 'Print with bleed' });
            expect(sw).toHaveAttribute('aria-checked', 'true');
            fireEvent.click(sw);
            expect(mockSetters.setBleedEdge).toHaveBeenCalledWith(false);
        });

        it('when off, says so and disables the width, unit and type, explaining why', () => {
            mockState.bleedEdge = false;
            render(<BleedSection />);
            expect(screen.getByText(/Bleed is off: cards print at their cut size/)).toBeInTheDocument();
            expect(screen.getByLabelText('Bleed width')).toBeDisabled();
            expect(screen.getByRole('combobox', { name: 'Unit' })).toBeDisabled();
            for (const name of ['Extend the edge', 'Mirror', 'Soft mirror', 'Solid colour']) {
                expect(typeRadio(name)).toBeDisabled();
            }
            expect(typeGroup()).toHaveAccessibleDescription('Turn bleed on to choose how it is filled.');
        });
    });

    describe('bleed width', () => {
        it('changes the width', () => {
            render(<BleedSection />);
            fireEvent.change(screen.getByLabelText('Bleed width'), { target: { value: '5' } });
            expect(mockSetters.setBleedEdgeWidth).toHaveBeenCalledWith(5);
        });

        it('keeps the same length when the unit changes to inches', () => {
            mockState.bleedEdgeWidth = 25.4;
            render(<BleedSection />);
            fireEvent.change(screen.getByRole('combobox', { name: 'Unit' }), { target: { value: 'in' } });
            expect(mockSetters.setBleedEdgeWidth).toHaveBeenCalledWith(1);
            expect(mockSetters.setBleedEdgeUnit).toHaveBeenCalledWith('in');
        });

        it('keeps the same length when the unit changes to millimetres', () => {
            mockState.bleedEdgeWidth = 0.5;
            mockState.bleedEdgeUnit = 'in';
            render(<BleedSection />);
            fireEvent.change(screen.getByRole('combobox', { name: 'Unit' }), { target: { value: 'mm' } });
            expect(mockSetters.setBleedEdgeWidth).toHaveBeenCalledWith(12.7);
        });
    });

    describe('bleed type', () => {
        it('offers the four types, each with a line on when it suits, the current one chosen', () => {
            mockState.bleedFill = 'mirror';
            render(<BleedSection />);
            expect(within(typeGroup()).getAllByRole('radio')).toHaveLength(4);
            expect(typeRadio('Mirror')).toBeChecked();
            expect(typeRadio('Extend the edge')).not.toBeChecked();
            expect(screen.getByText('Reflects the picture across the cut. Best for full-art cards and textures.')).toBeInTheDocument();
        });

        it('choosing a type sets it for the project', () => {
            render(<BleedSection />);
            fireEvent.click(typeRadio('Soft mirror'));
            expect(mockSetters.setBleedFill).toHaveBeenCalledWith('mirror-soft');
        });

        it('shows nothing about colour unless the type is solid', () => {
            render(<BleedSection />);
            expect(screen.queryByRole('radiogroup', { name: 'Colour' })).not.toBeInTheDocument();
            expect(screen.queryByLabelText('Choose a colour')).not.toBeInTheDocument();
        });
    });

    describe('solid colour', () => {
        beforeEach(() => { mockState.bleedFill = 'solid'; });

        it('takes each card\'s border colour by default, with no colour field', () => {
            render(<BleedSection />);
            const source = screen.getByRole('radiogroup', { name: 'Colour' });
            expect(within(source).getByRole('radio', { name: "From each card's border" })).toBeChecked();
            expect(screen.getByText(/Each card takes the main colour of its own border/)).toBeInTheDocument();
            expect(screen.queryByLabelText('Choose a colour')).not.toBeInTheDocument();
        });

        it('switches to one colour for all', () => {
            render(<BleedSection />);
            fireEvent.click(screen.getByRole('radio', { name: 'One colour for all' }));
            expect(mockSetters.setBleedSolidMode).toHaveBeenCalledWith('fixed');
        });

        it('with one colour for all, shows the colour as text and lets it be typed or picked from quick colours', () => {
            mockState.bleedSolidMode = 'fixed';
            mockState.bleedSolidColor = '#2f7d4a';
            render(<BleedSection />);
            expect(screen.getByLabelText('Choose a colour')).toBeInTheDocument();
            const hex = screen.getByLabelText('Hex') as HTMLInputElement;
            expect(hex.value).toBe('#2f7d4a');

            fireEvent.change(hex, { target: { value: '#204060' } });
            fireEvent.keyDown(hex, { key: 'Enter' });
            expect(mockSetters.setBleedSolidColor).toHaveBeenCalledWith('#204060');

            fireEvent.click(screen.getByRole('button', { name: 'White (#ffffff)' }));
            expect(mockSetters.setBleedSolidColor).toHaveBeenCalledWith('#ffffff');
        });

        it('its little picture shows the one colour, or a neutral grey when each card takes its own border\'s', () => {
            const band = () => typeRadio('Solid colour').closest('label')!.querySelector('rect[stroke]');
            const { unmount } = render(<BleedSection />);
            expect(band()).toHaveAttribute('fill', '#8c939d');
            unmount();
            mockState.bleedSolidMode = 'fixed';
            mockState.bleedSolidColor = '#ffffff';
            render(<BleedSection />);
            expect(band()).toHaveAttribute('fill', '#ffffff');
        });

        it('says so when the typed text is not a colour, and saves nothing', () => {
            mockState.bleedSolidMode = 'fixed';
            render(<BleedSection />);
            const hex = screen.getByLabelText('Hex');
            fireEvent.change(hex, { target: { value: 'green' } });
            fireEvent.blur(hex);
            expect(hex).toHaveAttribute('aria-invalid', 'true');
            expect(screen.getByText(/That is not a colour/)).toBeInTheDocument();
            expect(mockSetters.setBleedSolidColor).not.toHaveBeenCalled();
        });
    });

    describe('by image source', () => {
        it('keeps images with bleed built in closed until asked', () => {
            render(<BleedSection />);
            const button = screen.getByRole('button', { name: /Images with bleed built in/ });
            expect(button).toHaveAttribute('aria-expanded', 'false');
            expect(screen.queryByTestId('source-bleed-input')).not.toBeInTheDocument();
            fireEvent.click(button);
            expect(button).toHaveAttribute('aria-expanded', 'true');
            expect(screen.getByTestId('source-bleed-input')).toHaveTextContent('Bleed already in the image');
            expect(screen.getByTestId('bleed-mode-control-wb')).toHaveTextContent('Same as the bleed width above / A different width / No bleed');
        });

        it('opens images without bleed', () => {
            render(<BleedSection />);
            fireEvent.click(screen.getByRole('button', { name: /Images without bleed/ }));
            expect(screen.getByTestId('bleed-mode-control-nb')).toBeInTheDocument();
        });
    });
});
