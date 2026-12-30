/**
 * The list of a card's printings belongs to the card it was asked for: while
 * another card's printings are on their way the window shows none, so a click
 * can never give one card's name with another card's picture.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrintInfo } from '../../../../shared/types';

vi.mock('@/data/scryfall', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/data/scryfall')>()),
    getPrints: vi.fn(),
    fetchScryfallSets: vi.fn().mockResolvedValue([]),
}));
// The tile's picture as a plain element: what is on screen can be read from it
vi.mock('./CardImageSvg', () => ({
    CardImageSvg: ({ url }: { url: string }) => <img data-testid="tile-picture" src={url} alt="" />,
}));
vi.mock('@/hooks/useMpcSearch', () => ({
    useMpcSearch: () => ({ cards: [], filteredCards: [], filters: { sourceFilters: new Set(), tagFilters: new Set(), minDpi: 0 }, activeFilterCount: 0, hasSearched: false }),
}));

import { getPrints } from '@/data/scryfall';
import { useUserPreferencesStore } from '@/store';
import type { UserPreferences } from '@/db';
import { resetCataloguePrintingsForTests } from '@/hooks/useCataloguePrintings';
import type { Printing } from '@/games/types';
import { CardArtContent } from './CardArtContent';

const picture = (name: string) => `https://cards.scryfall.io/png/front/a/b/${name}.png`;
const printOf = (name: string): PrintInfo => ({ imageUrl: picture(name), set: 'tst', number: '1', lang: 'en', faceName: name });

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}

const pause = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

/** The pictures of the tiles on screen. */
function pictures(): string[] {
    return screen.queryAllByTestId('tile-picture').map((tile) => tile.getAttribute('src') ?? '');
}

type Pick = (name: string, picture: string) => void;

/** What clicking each tile on screen would choose: the name of the card the window is for, and the picture. */
function choices(onPick: ReturnType<typeof vi.fn<Pick>>): [string, string][] {
    onPick.mockClear();
    for (const tile of screen.queryAllByTestId('artwork-card')) fireEvent.click(tile);
    return onPick.mock.calls.map((call) => [String(call[0]), String(call[1])]);
}

/** The first game's tab of the art window, for a card of this name. */
function windowFor(name: string, onPick: Pick) {
    return (
        <CardArtContent
            game="mtg"
            artSource="scryfall"
            mode="prints"
            query={name}
            onSelectCard={() => { }}
            onSelectPrinting={(print: Printing) => onPick(name, print.pictures?.[0]?.full ?? '')}
            isActive
        />
    );
}

describe("a card's printings in the art window", () => {
    beforeEach(() => {
        vi.mocked(getPrints).mockReset();
        resetCataloguePrintingsForTests();
        // The lists a person's favourites are read from, as the app has them once it has started
        useUserPreferencesStore.setState({ preferences: { id: 'user', favoriteMpcSources: [], favoriteMpcTags: [], tcgPreferences: {} } as unknown as UserPreferences });
    });

    it('shows no printing of the card before while the next card is being asked for', async () => {
        const second = deferred<PrintInfo[]>();
        vi.mocked(getPrints).mockImplementation((name: string) => (name === 'First Card' ? Promise.resolve([printOf('first')]) : second.promise));
        const onPick = vi.fn<Pick>();

        const view = render(windowFor('First Card', onPick));
        await waitFor(() => expect(screen.getAllByTestId('artwork-card')).toHaveLength(1));
        expect(choices(onPick)).toEqual([['First Card', picture('first')]]);

        // The window moves to another card, whose printings take their time
        view.rerender(windowFor('Second Card', onPick));
        await pause(400);
        expect(pictures()).toEqual([]);
        expect(choices(onPick)).toEqual([]);

        second.resolve([printOf('second')]);
        await waitFor(() => expect(screen.getAllByTestId('artwork-card')).toHaveLength(1));
        expect(choices(onPick)).toEqual([['Second Card', picture('second')]]);
    });

    it('drops an answer that arrives after the window has moved on, and shows nothing of a card whose printings could not be asked', async () => {
        const first = deferred<PrintInfo[]>();
        const second = deferred<PrintInfo[]>();
        vi.mocked(getPrints).mockImplementation((name: string) => (name === 'Slow Card' ? first.promise : second.promise));
        const onPick = vi.fn<Pick>();

        const view = render(windowFor('Slow Card', onPick));
        await pause(200);
        view.rerender(windowFor('Other Card', onPick));
        await pause(200);

        first.resolve([printOf('slow')]);
        await pause(100);
        expect(pictures()).toEqual([]);
        expect(choices(onPick)).toEqual([]);

        second.reject(new Error('unreachable'));
        await pause(100);
        expect(pictures()).toEqual([]);
        expect(choices(onPick)).toEqual([]);
    });

    it('shows a card again at once when its printings are already known', async () => {
        vi.mocked(getPrints).mockImplementation((name: string) => Promise.resolve([printOf(name === 'Card One' ? 'one' : 'two')]));
        const onPick = vi.fn<Pick>();

        const view = render(windowFor('Card One', onPick));
        await waitFor(() => expect(choices(onPick)).toEqual([['Card One', picture('one')]]));
        view.rerender(windowFor('Card Two', onPick));
        await waitFor(() => expect(choices(onPick)).toEqual([['Card Two', picture('two')]]));

        view.rerender(windowFor('Card One', onPick));
        expect(choices(onPick)).toEqual([['Card One', picture('one')]]);
    });
});

describe("the card's own picture among its printings", () => {
    const tilesOf = (selected: string) => (
        <CardArtContent game="mtg" artSource="scryfall" mode="prints" query="Pinned Card" selectedArtId={selected} onSelectCard={() => { }} isActive />
    );

    beforeEach(() => {
        vi.mocked(getPrints).mockReset();
        resetCataloguePrintingsForTests();
        useUserPreferencesStore.setState({ preferences: { id: 'user', favoriteMpcSources: [], favoriteMpcTags: [], tcgPreferences: {} } as unknown as UserPreferences });
    });

    it('comes first every time the window is opened: also when the list is already known as the window opens', async () => {
        // Three printings of one card, in three sets
        const prints = ['newest', 'middle', 'own'].map((set) => ({ ...printOf(set), set, faceName: 'Pinned Card' }));
        vi.mocked(getPrints).mockResolvedValue(prints);

        // The first opening: the list arrives after the window
        const first = render(tilesOf(picture('own')));
        await waitFor(() => expect(pictures()).toHaveLength(3));
        expect(pictures()).toEqual([picture('own'), picture('newest'), picture('middle')]);
        first.unmount();

        // Opened again: the list is there from the start, and the card's own picture is still first
        render(tilesOf(picture('own')));
        expect(pictures()).toEqual([picture('own'), picture('newest'), picture('middle')]);
        expect(getPrints).toHaveBeenCalledTimes(1);
    });
});
