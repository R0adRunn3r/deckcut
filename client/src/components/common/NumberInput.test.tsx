import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import React from 'react';

vi.mock('flowbite-react', () => ({
    TextInput: React.forwardRef(({ type, min, max, step, onChange, className, ...props }: { type?: string; min?: number; max?: number; step?: number; onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void; className?: string }, ref: React.Ref<HTMLInputElement>) => (
        <input ref={ref} type={type} min={min} max={max} step={step} onChange={onChange} className={className} data-testid="text-input" {...props} />
    )),
}));

vi.mock('lucide-react', () => ({
    ChevronUp: ({ className }: { className?: string }) => <span data-testid="chevron-up" className={className}>▲</span>,
    ChevronDown: ({ className }: { className?: string }) => <span data-testid="chevron-down" className={className}>▼</span>,
    Plus: ({ className }: { className?: string }) => <span data-testid="plus" className={className}>+</span>,
    Minus: ({ className }: { className?: string }) => <span data-testid="minus" className={className}>-</span>,
}));

import { NumberInput } from './NumberInput';

describe('NumberInput', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.clearAllMocks();
    });

    describe('rendering', () => {
        it('should render input element', () => {
            render(<NumberInput />);
            expect(screen.getByTestId('text-input')).toBeDefined();
        });

        it('should render increment button', () => {
            render(<NumberInput />);
            expect(screen.getByTestId('chevron-up')).toBeDefined();
        });

        it('should render decrement button', () => {
            render(<NumberInput />);
            expect(screen.getByTestId('chevron-down')).toBeDefined();
        });

        it('gives a finger two named 44 px steppers side by side, minus first', () => {
            render(<NumberInput />);
            const plus = screen.getByRole('button', { name: 'Increase' });
            const minus = screen.getByRole('button', { name: 'Decrease' });
            expect(plus.parentElement!.className).toContain('pointer-coarse:flex-row');
            expect(plus.parentElement!.className).toContain('pointer-coarse:w-[88px]');
            expect(minus.className).toContain('pointer-coarse:order-first');
            expect(screen.getByTestId('plus').className).toContain('pointer-coarse:block');
            expect(screen.getByTestId('chevron-up').className).toContain('pointer-coarse:hidden');
        });

        it('should apply className', () => {
            const { container } = render(<NumberInput className="custom-class" />);
            expect((container.firstChild as HTMLElement)?.className).toContain('custom-class');
        });
    });

    describe('value handling', () => {
        it('should pass value prop to input', () => {
            render(<NumberInput value={5} readOnly />);
            const input = screen.getByTestId('text-input') as HTMLInputElement;
            expect(input.value).toBe('5');
        });

        it('should call onChange when input changes', () => {
            const onChange = vi.fn();
            render(<NumberInput onChange={onChange} />);

            const input = screen.getByTestId('text-input');
            fireEvent.change(input, { target: { value: '10' } });

            expect(onChange).toHaveBeenCalled();
        });
    });

    describe('increment/decrement buttons', () => {
        it('should increment value on up button mousedown', async () => {
            const onChange = vi.fn();
            render(<NumberInput value={5} step={1} onChange={onChange} />);

            const upButton = screen.getByTestId('chevron-up').parentElement!;
            fireEvent.mouseDown(upButton);
            fireEvent.mouseUp(upButton);

            expect(onChange).toHaveBeenCalled();
        });

        it('should decrement value on down button mousedown', async () => {
            const onChange = vi.fn();
            render(<NumberInput value={5} step={1} onChange={onChange} />);

            const downButton = screen.getByTestId('chevron-down').parentElement!;
            fireEvent.mouseDown(downButton);
            fireEvent.mouseUp(downButton);

            expect(onChange).toHaveBeenCalled();
        });

        it('should respect min boundary', () => {
            const onChange = vi.fn();
            render(<NumberInput value={0} min={0} step={1} onChange={onChange} />);

            const downButton = screen.getByTestId('chevron-down').parentElement!;
            fireEvent.mouseDown(downButton);
            fireEvent.mouseUp(downButton);

            // Should not call onChange since we're at min
            expect(onChange).not.toHaveBeenCalled();
        });

        it('should respect max boundary', () => {
            const onChange = vi.fn();
            render(<NumberInput value={10} max={10} step={1} onChange={onChange} />);

            const upButton = screen.getByTestId('chevron-up').parentElement!;
            fireEvent.mouseDown(upButton);
            fireEvent.mouseUp(upButton);

            // Should not call onChange since we're at max
            expect(onChange).not.toHaveBeenCalled();
        });

        it('should handle touch events', () => {
            const onChange = vi.fn();
            render(<NumberInput value={5} step={1} onChange={onChange} />);

            const upButton = screen.getByTestId('chevron-up').parentElement!;
            fireEvent.touchStart(upButton);
            fireEvent.touchEnd(upButton);

            expect(onChange).toHaveBeenCalled();
        });
    });

    describe('spin behavior', () => {
        it('should continue spinning on long press', async () => {
            const onChange = vi.fn();
            render(<NumberInput value={5} step={1} onChange={onChange} />);

            const upButton = screen.getByTestId('chevron-up').parentElement!;

            fireEvent.mouseDown(upButton);

            // Initial call
            expect(onChange).toHaveBeenCalledTimes(1);

            // Advance past delay (800ms)
            act(() => {
                vi.advanceTimersByTime(850);
            });

            // Should have started interval
            act(() => {
                vi.advanceTimersByTime(100);
            });

            expect(onChange.mock.calls.length).toBeGreaterThan(1);

            fireEvent.mouseUp(upButton);
        });

        it('should stop spinning on mouseLeave', () => {
            const onChange = vi.fn();
            render(<NumberInput value={5} step={1} onChange={onChange} />);

            const upButton = screen.getByTestId('chevron-up').parentElement!;

            fireEvent.mouseDown(upButton);
            fireEvent.mouseLeave(upButton);

            act(() => {
                vi.advanceTimersByTime(1000);
            });

            // Should not continue spinning after leave
            const callCount = onChange.mock.calls.length;

            act(() => {
                vi.advanceTimersByTime(500);
            });

            expect(onChange.mock.calls.length).toBe(callCount);
        });
    });

    describe('typed as text with a dot', () => {
        it('is a text field for decimals, whatever the browser language', () => {
            render(<NumberInput decimalText value="2.5" onChange={() => {}} />);
            const input = screen.getByTestId('text-input') as HTMLInputElement;
            expect(input.type).toBe('text');
            expect(input.getAttribute('inputmode')).toBe('decimal');
            expect(input.value).toBe('2.5');
        });

        it('steps with the arrow keys within its limits, like a number field', () => {
            const onChange = vi.fn();
            const onKeyDown = vi.fn();
            render(<NumberInput decimalText defaultValue="2.5" step={0.125} min={0.4} max={2.6} onChange={onChange} onKeyDown={onKeyDown} />);
            const input = screen.getByTestId('text-input') as HTMLInputElement;
            fireEvent.keyDown(input, { key: 'ArrowDown' });
            expect(input.value).toBe('2.375');
            expect(onChange).toHaveBeenCalledTimes(1);
            fireEvent.keyDown(input, { key: 'ArrowUp' });
            fireEvent.keyDown(input, { key: 'ArrowUp' });
            // 2.625 would pass the maximum: the step stops on it
            expect(input.value).toBe('2.6');
            fireEvent.keyDown(input, { key: 'Enter' });
            expect(onKeyDown).toHaveBeenCalledTimes(4);
        });

        it('takes a value beyond a limit to that limit, with the arrows and with the buttons', () => {
            const onChange = vi.fn();
            render(<NumberInput decimalText defaultValue="300" step={1} min={10} max={277.4} onChange={onChange} />);
            const input = screen.getByTestId('text-input') as HTMLInputElement;
            fireEvent.keyDown(input, { key: 'ArrowDown' });
            expect(input.value).toBe('277.4');
            input.value = '300';
            fireEvent.keyDown(input, { key: 'ArrowUp' });
            expect(input.value).toBe('277.4');
            input.value = '4';
            const plus = screen.getByRole('button', { name: 'Increase' });
            fireEvent.mouseDown(plus);
            fireEvent.mouseUp(plus);
            expect(input.value).toBe('10');
            expect(onChange).toHaveBeenCalledTimes(3);
        });

        it('puts the value in use in an empty or unreadable field', () => {
            render(<NumberInput decimalText defaultValue="" step={1} min={10} max={277.4} emptyValue="88" />);
            const input = screen.getByTestId('text-input') as HTMLInputElement;
            fireEvent.keyDown(input, { key: 'ArrowUp' });
            expect(input.value).toBe('88');
            input.value = 'abc';
            const minus = screen.getByRole('button', { name: 'Decrease' });
            fireEvent.mouseDown(minus);
            fireEvent.mouseUp(minus);
            expect(input.value).toBe('88');
        });

        it('keeps the decimals typed: 88.9 and one step of 1 is 89.9', () => {
            render(<NumberInput decimalText defaultValue="88.9" step={1} />);
            const input = screen.getByTestId('text-input') as HTMLInputElement;
            fireEvent.keyDown(input, { key: 'ArrowUp' });
            expect(input.value).toBe('89.9');
        });

        it('leaves the arrow keys to the browser in a number field', () => {
            render(<NumberInput defaultValue="2" />);
            const input = screen.getByTestId('text-input') as HTMLInputElement;
            expect(input.type).toBe('number');
            fireEvent.keyDown(input, { key: 'ArrowUp' });
            expect(input.value).toBe('2');
        });
    });
});
