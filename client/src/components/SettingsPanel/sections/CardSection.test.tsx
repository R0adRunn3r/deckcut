import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';

// Mock hoisted values
const mockState = vi.hoisted(() => ({
    columns: 3,
    rows: 3,
    bleedEdgeWidth: 3,
    bleedEdge: true,
    pageWidth: 8.5,
    pageHeight: 11,
    pageSizeUnit: 'in' as 'in' | 'mm',
    cardSpacingMm: 0,
    cardPositionX: 0,
    cardPositionY: 0,
    cardWidthMm: 63,
    cardHeightMm: 88,
    cardCornerRadiusMm: 2.5,
    cardSizeUnit: 'mm' as 'mm' | 'in',
    pictureFit: 'fill' as 'fill' | 'whole',
    bleedFill: 'extend',
    useCustomBackOffset: false,
    cardBackPositionX: 0,
    cardBackPositionY: 0,
    dpi: 600,
    perCardBackOffsets: {},
}));

const mockSetters = vi.hoisted(() => ({
    setCardSpacingMm: vi.fn(),
    setCardPositionX: vi.fn(),
    setCardPositionY: vi.fn(),
    setUseCustomBackOffset: vi.fn(),
    setCardBackPositionX: vi.fn(),
    setCardBackPositionY: vi.fn(),
    setDpi: vi.fn(),
    setPictureFit: vi.fn(),
}));

const otherShape = vi.hoisted(() => ({ count: 0 }));
vi.mock('@/components/CardSize/useOtherShapeCount', () => ({
    useOtherShapeCount: () => otherShape.count,
}));

vi.mock('@/store/settings', () => ({
    useSettingsStore: vi.fn((selector) => {
        const state = {
            ...mockState,
            ...mockSetters,
        };
        return selector(state);
    }),
}));

vi.mock('flowbite-react', () => ({
    Label: ({ children }: { children: React.ReactNode }) => <label>{children}</label>,
    Checkbox: ({ id, checked, onChange }: { id: string; checked: boolean; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void }) => (
        <input type="checkbox" id={id} checked={checked} onChange={onChange} data-testid={`checkbox-${id}`} />
    ),
    Button: ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) => <button onClick={onClick}>{children}</button>,
    Modal: ({ children, show }: { children: React.ReactNode; show: boolean }) => show ? <div>{children}</div> : null,
    ModalHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    ModalBody: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    ModalFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('@/components/common', () => ({
    NumberInput: React.forwardRef(({ defaultValue, onChange, onBlur, placeholder, min, step, className }: { defaultValue?: number; onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void; onBlur?: () => void; placeholder?: string; min?: number; step?: number; className?: string }, ref: React.Ref<HTMLInputElement>) => (
        <input ref={ref} data-testid={`number-input-${placeholder || defaultValue}`} type="number" defaultValue={defaultValue} onChange={onChange} onBlur={onBlur} placeholder={placeholder} min={min} step={step} className={className} />
    )),
    AutoTooltip: ({ content }: { content: React.ReactNode }) => <span data-testid="tooltip">{typeof content === 'string' ? content : 'tip'}</span>,
}));

vi.mock('@/hooks/useInputHooks', () => ({
    useNormalizedInput: (value: number, onChange: (v: number) => void, options: { min: number; max: number }) => ({
        inputRef: { current: null },
        defaultValue: value,
        handleChange: (e: React.ChangeEvent<HTMLInputElement>) => {
            const val = parseFloat(e.target.value);
            if (!isNaN(val) && val >= options.min && val <= options.max) onChange(val);
        },
        handleBlur: vi.fn(),
        warning: value > options.max ? 'Too high' : null,
    }),
    usePositionInput: (value: number, onChange: (v: number) => void) => ({
        inputRef: { current: null },
        defaultValue: value,
        handleChange: (e: React.ChangeEvent<HTMLInputElement>) => {
            const val = parseFloat(e.target.value);
            if (!isNaN(val)) onChange(val);
        },
        handleBlur: vi.fn(),
    }),
}));

import { CardSection } from './CardSection';

describe('CardSection', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockState.dpi = 600;
        mockState.cardSpacingMm = 0;
        otherShape.count = 0;
    });

    describe('pictures of another shape', () => {
        it('is not there while every picture is the shape of the card', () => {
            render(<CardSection />);
            expect(screen.queryByText('Pictures of another shape')).toBeNull();
            expect(screen.queryByRole('radiogroup')).toBeNull();
        });

        it('comes first in the section while some pictures are another shape', () => {
            otherShape.count = 2;
            render(<CardSection />);
            const heading = screen.getByText('Pictures of another shape');
            expect(heading.compareDocumentPosition(screen.getByText('Card Spacing (mm)')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
            expect(screen.getByText('2 pictures have a different shape from this card (63 × 88 mm).')).toBeDefined();
            expect(screen.getByRole('radio', { name: /Fill the card/ })).toBeChecked();
        });
    });

    describe('rendering', () => {
        it('should render Card Spacing label and input', () => {
            render(<CardSection />);
            expect(screen.getByText('Card Spacing (mm)')).toBeDefined();
        });

        it('should render Card Position Adjustment section', () => {
            render(<CardSection />);
            expect(screen.getByText('Card Position Adjustment (mm)')).toBeDefined();
            expect(screen.getByText('Horizontal Offset')).toBeDefined();
            expect(screen.getByText('Vertical Offset')).toBeDefined();
        });

        it('should render tooltips', () => {
            render(<CardSection />);
            const tooltips = screen.getAllByTestId('tooltip');
            expect(tooltips.length).toBeGreaterThan(0);
        });
    });

    describe('card spacing', () => {
        it('should show warning when spacing exceeds max', () => {
            mockState.cardSpacingMm = 100; // Exceeds max
            render(<CardSection />);
            expect(screen.getByText('Too high')).toBeDefined();
        });
    });

    describe('card position', () => {
        it('should render horizontal offset input', () => {
            render(<CardSection />);
            expect(screen.getByText('Horizontal Offset')).toBeDefined();
        });

        it('should render vertical offset input', () => {
            render(<CardSection />);
            expect(screen.getByText('Vertical Offset')).toBeDefined();
        });
    });

    describe('back card offset', () => {
        // "Separate Back Offset" and the "Card Back Alignment Tool" moved to Two-Sided Printing,
        // "Fine-tune by hand" (tested in components/TwoSided/panel/FineTune.test.tsx)
        it('no longer holds the back offsets, and says where they are', () => {
            mockState.useCustomBackOffset = true;
            render(<CardSection />);
            expect(screen.queryByText('Separate Back Offset')).toBeNull();
            expect(screen.queryByText('Back Horizontal')).toBeNull();
            expect(screen.queryByText(/Alignement Tool/)).toBeNull();
            expect(screen.getByText(/The back offsets are in/)).toHaveTextContent('The back offsets are in Two-Sided Printing, under Fine-tune by hand.');
            expect(screen.getByRole('button', { name: 'Two-Sided Printing' })).toBeDefined();
        });
    });
});
