/**
 * The one bar over a catalogue's pictures: its controls are what the game's
 * picture source declares, and what is remembered is remembered for the game.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserPreferences } from '@/db';
import { games, gameModule } from '@/games/registry';
import type { Facet, SetInfo } from '@/games/types';
import { useUserPreferencesStore } from '@/store';
import { CatalogueFilterBar, type CatalogueFilterProps } from './CatalogueFilterBar';

const SETS: SetInfo[] = [
    { id: 'aaa', name: 'Alpha Set', released: '2001-01-01', icon: 'https://example.invalid/aaa.svg' },
    { id: 'bbb', name: 'Beta Set', released: '2003-01-01' },
    { id: 'ccc', name: 'Gamma Set', released: '2002-01-01' },
];

function propsFor(game: string, over: Partial<CatalogueFilterProps> = {}): CatalogueFilterProps {
    const source = gameModule(game).sources[0];
    return {
        mode: 'catalogue',
        game,
        source,
        sets: SETS,
        availableSets: new Set(['aaa', 'bbb']),
        selectedSets: new Set(),
        onSelectSet: vi.fn(),
        sortBy: source.sorts[0].id,
        setSortBy: vi.fn(),
        sortDir: source.sorts[0].firstDirection,
        setSortDir: vi.fn(),
        groupBySet: false,
        onToggleGroupBySet: vi.fn(),
        collapsedSets: new Set(),
        setCollapsedSets: vi.fn(),
        allSetsCollapsed: false,
        setAllSetsCollapsed: vi.fn(),
        totalCount: 5,
        filteredCount: 5,
        choices: {},
        onChoose: vi.fn(),
        switches: {},
        onSwitch: vi.fn(),
        ...over,
    };
}

function remember(tcgPreferences: UserPreferences['tcgPreferences']) {
    useUserPreferencesStore.setState({ preferences: { id: 'user', tcgPreferences } as unknown as UserPreferences });
}

/** The rows of the open set list, as "Name (CODE)". */
function setRows(): string[] {
    return screen.getAllByRole('checkbox').map((box) => box.closest('label')?.textContent?.replace(/\s+/g, ' ').trim() ?? '');
}

const catalogueGames = games().filter((game) => game.kind === 'catalogue');

describe('the bar over a catalogue\'s pictures', () => {
    beforeEach(() => remember({}));

    it.each(catalogueGames.map((game) => [game.id, game] as const))('%s: offers the sorts and controls its source declares, and nothing else', (id, game) => {
        const source = game.sources[0];
        render(<CatalogueFilterBar {...propsFor(id)} />);

        // The sort in use is named; the list has every sort of the source
        fireEvent.click(screen.getByText(source.sorts[0].label));
        for (const sort of source.sorts) expect(screen.getAllByText(sort.label).length).toBeGreaterThan(0);

        // A list of sets when the source has one
        const setList = source.filters.find((facet) => facet.control === 'set-list');
        if (setList) expect(screen.getAllByText(setList.label).length).toBeGreaterThan(0);
        else expect(screen.queryAllByText('Set')).toHaveLength(0);

        // One button per switch, worded as "off" at first; one list per choice, on its initial option
        for (const facet of source.filters) {
            const options = facet.options === 'from-results' ? [] : facet.options;
            if (facet.control === 'toggle') {
                const button = screen.getByRole('button', { name: options[0].label });
                expect(button).toHaveAttribute('title', options[0].description);
            }
            if (facet.control === 'choice') {
                expect(screen.getByText(facet.label)).toBeInTheDocument();
                expect(screen.getByText(options.find((option) => option.value === facet.initial)!.label)).toBeInTheDocument();
            }
        }
    });

    it('has a switch and a choice to show among the games, so both are looked at above', () => {
        const controls = catalogueGames.flatMap((game) => game.sources[0].filters.map((facet) => facet.control));
        expect(controls).toEqual(expect.arrayContaining(['toggle', 'choice']));
    });

    it('has a list of values for a facet that is one, several to choose at once, and none while there is nothing to choose from', () => {
        const colour: Facet = { id: 'colour', label: 'Colour', field: 'colour', control: 'chips', options: [{ value: 'red', label: 'Red' }, { value: 'blue', label: 'Blue' }] };
        const base = propsFor('mtg');
        const props = { ...base, source: { ...base.source, filters: [colour] }, onPickValues: vi.fn() };
        const { rerender } = render(<CatalogueFilterBar {...props} facetValues={{ colour: [] }} />);
        expect(screen.queryByText('Colour')).toBeNull();

        rerender(<CatalogueFilterBar {...props} facetValues={{ colour: ['red', 'blue', 'other'] }} pickedValues={{ colour: ['red'] }} />);
        fireEvent.click(screen.getByText('Colour').closest('button') ?? screen.getByText('Colour').parentElement!.querySelector('button')!);
        const values = within(screen.getByRole('group', { name: 'Colour' }));
        expect(values.getAllByRole('checkbox').map((one) => [one.closest('label')?.textContent, (one as HTMLInputElement).checked])).toEqual([['Red', true], ['Blue', false], ['other', false]]);
        fireEvent.click(values.getByRole('checkbox', { name: 'Blue' }));
        expect(props.onPickValues).toHaveBeenLastCalledWith('colour', ['red', 'blue']);
        fireEvent.click(values.getByRole('checkbox', { name: 'Red' }));
        expect(props.onPickValues).toHaveBeenLastCalledWith('colour', []);
    });

    it('has no list for a facet that everything listed has one value of, unless that one is chosen', () => {
        const colour: Facet = { id: 'colour', label: 'Colour', field: 'colour', control: 'chips', options: 'from-results' };
        const base = propsFor('mtg');
        const props = { ...base, source: { ...base.source, filters: [colour] }, onPickValues: vi.fn() };
        const { rerender } = render(<CatalogueFilterBar {...props} facetValues={{ colour: ['red'] }} />);
        expect(screen.queryByText('Colour')).toBeNull();
        rerender(<CatalogueFilterBar {...props} facetValues={{ colour: ['red', 'blue'] }} />);
        expect(screen.getByText('Colour')).toBeInTheDocument();

        rerender(<CatalogueFilterBar {...props} facetValues={{ colour: ['red'] }} pickedValues={{ colour: ['red'] }} />);
        fireEvent.click(screen.getByText('Colour').closest('button')!);
        // Taken away in the open list, the list stays until it is closed
        rerender(<CatalogueFilterBar {...props} facetValues={{ colour: ['red'] }} />);
        expect(screen.getByRole('checkbox', { name: 'red' })).not.toBeChecked();
        fireEvent.click(screen.getByText('Colour').closest('button')!);
        expect(screen.queryByText('Colour')).toBeNull();
    });

    it('has no list of sets when everything listed is of one set, unless a set is chosen; and has it while nothing is listed', () => {
        const { rerender } = render(<CatalogueFilterBar {...propsFor('mtg', { availableSets: new Set(['aaa']) })} />);
        expect(screen.queryByText('Set')).toBeNull();
        rerender(<CatalogueFilterBar {...propsFor('mtg', { availableSets: new Set(['aaa']), selectedSets: new Set(['bbb']) })} />);
        expect(screen.getByText('Set')).toBeInTheDocument();
        rerender(<CatalogueFilterBar {...propsFor('mtg', { availableSets: new Set() })} />);
        expect(screen.getByText('Set')).toBeInTheDocument();
    });

    it('lists the sets in the results by their names, with those chosen or favourite; a set not in the results cannot be ticked', () => {
        remember({ mtg: { favoriteSets: ['ccc'] } });
        const props = propsFor('mtg');
        render(<CatalogueFilterBar {...props} />);
        fireEvent.click(screen.getByText('Set').closest('button')!);

        // The favourite first, then by date, newest first
        expect(setRows()).toEqual(['Gamma Set (CCC)', 'Beta Set (BBB)', 'Alpha Set (AAA)']);
        const [gamma, beta] = screen.getAllByRole('checkbox');
        expect(gamma).toBeDisabled();
        fireEvent.click(beta);
        expect(props.onSelectSet).toHaveBeenCalledWith(new Set(['bbb']));
        // A set's symbol is shown when the catalogue has one
        expect(document.querySelectorAll('img[src="https://example.invalid/aaa.svg"]')).toHaveLength(1);
    });

    it('names a set the catalogue does not list by its code, and orders by name when the sort is not a date', () => {
        const props = propsFor('pokemon', { availableSets: new Set(['zzz9', 'bbb', 'aaa']) });
        render(<CatalogueFilterBar {...props} />);
        fireEvent.click(screen.getByText('Set').closest('button')!);
        expect(setRows()).toEqual(['Alpha Set (AAA)', 'Beta Set (BBB)', 'ZZZ9 (ZZZ9)']);
    });

    it('says the sets are loading only while none is known', () => {
        const view = render(<CatalogueFilterBar {...propsFor('mtg', { sets: [], setsLoading: true })} />);
        fireEvent.click(screen.getByText('Set').closest('button')!);
        expect(screen.getByText('Loading sets...')).toBeInTheDocument();
        view.rerender(<CatalogueFilterBar {...propsFor('mtg', { setsLoading: true })} />);
        expect(screen.queryByText('Loading sets...')).toBeNull();
    });

    it('a switch says what it does while on, and asks to be turned when clicked', () => {
        const source = gameModule('pokemon').sources[0];
        const facet = source.filters.find((f) => f.control === 'toggle')!;
        const [off, on] = facet.options as readonly { label: string; description?: string }[];
        const props = propsFor('pokemon');
        const view = render(<CatalogueFilterBar {...props} />);
        fireEvent.click(screen.getByRole('button', { name: off.label }));
        expect(props.onSwitch).toHaveBeenCalledWith(facet.id);

        view.rerender(<CatalogueFilterBar {...propsFor('pokemon', { switches: { [facet.id]: true } })} />);
        expect(screen.getByRole('button', { name: on.label })).toHaveAttribute('title', on.description);
    });

    it("a choice of the search lists its options with what each does, and is left out of a card's own pictures", () => {
        const source = gameModule('mtg').sources[0];
        const facet = source.filters.find((f) => f.control === 'choice')!;
        const options = facet.options as readonly { value: string; label: string; description?: string }[];
        const other = options.find((option) => option.value !== facet.initial)!;
        const props = propsFor('mtg');
        const view = render(<CatalogueFilterBar {...props} />);

        fireEvent.click(screen.getByText(facet.label).closest('button')!);
        for (const option of options) expect(screen.getByText(option.description!)).toBeInTheDocument();
        fireEvent.click(screen.getByText(other.description!).closest('button')!);
        expect(props.onChoose).toHaveBeenCalledWith(facet.id, other.value);

        view.rerender(<CatalogueFilterBar {...propsFor('mtg', { hideSearchChoices: true })} />);
        expect(screen.queryByText(facet.label)).toBeNull();
    });

    it("remembers favourites for the bar's own game only", async () => {
        const toggleFavoriteTcgSet = vi.fn();
        const setFavoriteTcgSearchMode = vi.fn();
        useUserPreferencesStore.setState({ toggleFavoriteTcgSet, setFavoriteTcgSearchMode });
        remember({ mtg: { favoriteSets: ['aaa'] }, pokemon: { favoriteSets: ['bbb'] } });

        const view = render(<CatalogueFilterBar {...propsFor('pokemon')} />);
        fireEvent.click(screen.getByText('Set').closest('button')!);
        // The second game's favourite is first, the first game's is not one here
        expect(setRows()).toEqual(['Beta Set (BBB)', 'Alpha Set (AAA)']);
        const row = screen.getByText('Alpha Set').closest('div')!;
        fireEvent.click(within(row).getByTitle('Add to favorites'));
        expect(toggleFavoriteTcgSet).toHaveBeenCalledWith('pokemon', 'aaa');
        view.unmount();

        const mtg = gameModule('mtg').sources[0];
        const facet = mtg.filters.find((f) => f.control === 'choice')!;
        render(<CatalogueFilterBar {...propsFor('mtg')} />);
        fireEvent.click(screen.getByText(facet.label).closest('button')!);
        fireEvent.click(screen.getAllByTitle('Set as default')[0]);
        expect(setFavoriteTcgSearchMode).toHaveBeenCalledWith('mtg', (facet.options as readonly { value: string }[])[0].value);
    });
});
