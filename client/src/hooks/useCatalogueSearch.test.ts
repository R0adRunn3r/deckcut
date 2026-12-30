/**
 * The search of a game's catalogue, as the art window and "search to add" use
 * it: the game that is given is the one asked, and an answer only ever reaches
 * the query it was asked for.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScryfallCard } from '../../../shared/types';

vi.mock('@/data/scryfall', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/data/scryfall')>()),
    searchCards: vi.fn(),
    getCardBySetAndNumber: vi.fn(),
}));
vi.mock('@/games/pokemon/tcgdex', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/games/pokemon/tcgdex')>()),
    cardsNamed: vi.fn(),
}));

import { getCardBySetAndNumber, searchCards } from '@/data/scryfall';
import { ScryfallError } from '@/data/scryfall/http';
import { cardsNamed } from '@/games/pokemon/tcgdex';
import { CatalogueError } from '@/games/shared/pacedClient';
import { resetCatalogueSearchForTests, useCatalogueSearch } from './useCatalogueSearch';

const mtgCard = (name: string, extra: Partial<ScryfallCard> = {}): ScryfallCard => ({
    name, set: 'tst', number: '1', lang: 'en', imageUrls: [`https://cards.scryfall.io/png/front/a/b/${name.replace(/\W/g, '')}.png`], ...extra,
});
const pokemonCard = (id: string, name: string) => ({
    id, localId: id.split('-')[1], name, image: `https://assets.tcgdex.net/en/x/${id.replace('-', '/')}`, rarity: 'Rare', category: 'Pokemon', types: ['Psychic'], set: { id: id.split('-')[0], name: 'A set' },
});

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}

const names = (result: { current: { prints: { name: string }[] } }) => result.current.prints.map((print) => print.name);
const settle = { timeout: 3000 };

describe("the search of a game's catalogue", () => {
    beforeEach(() => {
        vi.mocked(searchCards).mockReset();
        vi.mocked(getCardBySetAndNumber).mockReset();
        vi.mocked(cardsNamed).mockReset();
        resetCatalogueSearchForTests();
    });

    it('asks the catalogue of the game it is given, and no other', async () => {
        vi.mocked(searchCards).mockResolvedValue([mtgCard('Sol Ring')]);
        vi.mocked(cardsNamed).mockResolvedValue(new Map([['Gengar', { cards: [pokemonCard('base3-5', 'Gengar')] }]]));

        const first = renderHook(() => useCatalogueSearch('mtg', 'Sol Ring'));
        await waitFor(() => expect(names(first.result)).toEqual(['Sol Ring']), settle);
        expect(first.result.current.prints[0].ref).toMatchObject({ game: 'mtg', source: 'scryfall' });
        expect(searchCards).toHaveBeenCalledTimes(1);
        expect(cardsNamed).not.toHaveBeenCalled();

        const second = renderHook(() => useCatalogueSearch('pokemon', 'Gengar'));
        await waitFor(() => expect(names(second.result)).toEqual(['Gengar']), settle);
        expect(second.result.current.prints[0].ref).toMatchObject({ game: 'pokemon', source: 'tcgdex', id: 'base3-5' });
        expect(vi.mocked(cardsNamed).mock.calls[0].slice(0, 2)).toEqual([['Gengar'], 'en']);
        expect(searchCards).toHaveBeenCalledTimes(1);
    });

    it('asks nothing for a game with no catalogue', async () => {
        const { result } = renderHook(() => useCatalogueSearch('own-game', 'Anything'));
        await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
        expect(result.current.prints).toEqual([]);
        expect(searchCards).not.toHaveBeenCalled();
        expect(cardsNamed).not.toHaveBeenCalled();
    });

    it('does not search while it is told not to, nor for one letter', async () => {
        const off = renderHook(() => useCatalogueSearch('mtg', 'Sol Ring', { autoSearch: false }));
        const short = renderHook(() => useCatalogueSearch('mtg', 'S'));
        await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
        expect(searchCards).not.toHaveBeenCalled();
        expect(off.result.current.hasSearched).toBe(false);
        expect(short.result.current.prints).toEqual([]);
    });

    it("sends the search's own choice with it, and keeps each choice's answer apart", async () => {
        vi.mocked(searchCards).mockImplementation(async (query: string) => (query.includes('unique:cards') ? [mtgCard('Sol Ring')] : [mtgCard('Sol Ring'), mtgCard('Sol Ring', { set: 'c19' })]));
        const { result, rerender } = renderHook(({ mode }) => useCatalogueSearch('mtg', 'Sol Ring', { choices: { mode } }), { initialProps: { mode: 'prints' } });
        await waitFor(() => expect(result.current.prints).toHaveLength(2), settle);
        expect(vi.mocked(searchCards).mock.calls[0][0]).toContain('unique:prints');

        rerender({ mode: 'cards' });
        await waitFor(() => expect(result.current.prints).toHaveLength(1), settle);
        expect(vi.mocked(searchCards).mock.calls[1][0]).toContain('unique:cards');

        // Back to the first choice: its answer is still there, nothing is asked
        rerender({ mode: 'prints' });
        await waitFor(() => expect(result.current.prints).toHaveLength(2));
        expect(searchCards).toHaveBeenCalledTimes(2);
    });

    it('ranks the name itself, then names that start with it, first', async () => {
        vi.mocked(searchCards).mockResolvedValue([mtgCard('Solemn Offering'), mtgCard('Sol Ring'), mtgCard('Marble Sol'), mtgCard('Sol Talisman')]);
        const { result } = renderHook(() => useCatalogueSearch('mtg', 'Sol'));
        await waitFor(() => expect(result.current.prints).toHaveLength(4), settle);
        expect(names(result)).toEqual(['Sol Ring', 'Sol Talisman', 'Solemn Offering', 'Marble Sol']);
    });

    it('looks up one printing for a set and a number, and searches the exact name within a set', async () => {
        vi.mocked(getCardBySetAndNumber).mockResolvedValue(mtgCard('Sol Ring', { set: 'c21', number: '263' }));
        const byNumber = renderHook(() => useCatalogueSearch('mtg', 'Sol Ring (C21) 263'));
        await waitFor(() => expect(byNumber.result.current.prints).toHaveLength(1), settle);
        expect(vi.mocked(getCardBySetAndNumber).mock.calls[0].slice(0, 2)).toEqual(['c21', '263']);
        expect(byNumber.result.current.prints[0]).toMatchObject({ set: 'c21', number: '263' });
        expect(searchCards).not.toHaveBeenCalled();

        vi.mocked(searchCards).mockResolvedValue([mtgCard('Sol Ring', { set: 'c21' })]);
        const bySet = renderHook(() => useCatalogueSearch('mtg', 'Sol Ring (c21)'));
        await waitFor(() => expect(bySet.result.current.prints).toHaveLength(1), settle);
        expect(vi.mocked(searchCards).mock.calls[0][0]).toBe('!"Sol Ring" set:c21 unique:prints');
    });

    it('waits while a filter is still being written, leaving the answer on screen', async () => {
        vi.mocked(searchCards).mockResolvedValue([mtgCard('Sol Ring')]);
        const { result, rerender } = renderHook(({ query }) => useCatalogueSearch('mtg', query), { initialProps: { query: 'Sol Ring' } });
        await waitFor(() => expect(names(result)).toEqual(['Sol Ring']), settle);
        rerender({ query: 'Sol Ring set:' });
        await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
        expect(searchCards).toHaveBeenCalledTimes(1);
        expect(names(result)).toEqual(['Sol Ring']);
        expect(result.current.answered).toBe('Sol Ring');
    });

    it('says the catalogue could not be asked instead of looking like a card that does not exist, and asks again next time', async () => {
        vi.mocked(searchCards).mockRejectedValueOnce(new ScryfallError('network', 'Failed to fetch'));
        const { result, rerender } = renderHook(({ query }) => useCatalogueSearch('mtg', query), { initialProps: { query: 'Sol Ring' } });
        await waitFor(() => expect(result.current.error).toBe('Could not reach Scryfall. Check your connection.'), settle);
        expect(result.current.prints).toEqual([]);
        expect(result.current.hasSearched).toBe(true);

        // The same words again, after others: asked again, and answered
        vi.mocked(searchCards).mockResolvedValue([mtgCard('Sol Ring')]);
        rerender({ query: 'Sol Rin' });
        rerender({ query: 'Sol Ring' });
        await waitFor(() => expect(names(result)).toEqual(['Sol Ring']), settle);
        expect(result.current.error).toBeNull();
    });

    it("says so in the second game's own words", async () => {
        vi.mocked(cardsNamed).mockResolvedValue(new Map([['Mewtwo', { error: new CatalogueError('rate-limited', 'HTTP 429') }]]));
        const { result } = renderHook(() => useCatalogueSearch('pokemon', 'Mewtwo'));
        await waitFor(() => expect(result.current.error).toBe('TCGdex is busy. Try again in a minute.'), settle);
    });

    it('a search the catalogue answered with nothing has no error', async () => {
        vi.mocked(searchCards).mockResolvedValue([]);
        const { result } = renderHook(() => useCatalogueSearch('mtg', 'Xyzzy'));
        await waitFor(() => expect(result.current.hasSearched).toBe(true), settle);
        expect(result.current.prints).toEqual([]);
        expect(result.current.error).toBeNull();
    });

    it('drops an answer that arrives after the words have changed, and says which words the answer on screen is for', async () => {
        const slow = deferred<ScryfallCard[]>();
        vi.mocked(searchCards).mockImplementation((query: string) => (query.includes('Slow') ? slow.promise : Promise.resolve([mtgCard('Quick Card')])));
        const { result, rerender } = renderHook(({ query }) => useCatalogueSearch('mtg', query), { initialProps: { query: 'Slow Card' } });
        await waitFor(() => expect(searchCards).toHaveBeenCalledTimes(1), settle);

        rerender({ query: 'Quick Card' });
        await waitFor(() => expect(names(result)).toEqual(['Quick Card']), settle);
        expect(result.current.answered).toBe('Quick Card');

        // The first search answers at last: it is not this query's answer
        await act(async () => { slow.resolve([mtgCard('Slow Card')]); await Promise.resolve(); });
        await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
        expect(names(result)).toEqual(['Quick Card']);
        expect(result.current.answered).toBe('Quick Card');
    });

    it('keeps the answer before on screen, under its own words, until the next one is there', async () => {
        const next = deferred<ScryfallCard[]>();
        vi.mocked(searchCards).mockImplementation((query: string) => (query.includes('Second') ? next.promise : Promise.resolve([mtgCard('First Card')])));
        const { result, rerender } = renderHook(({ query }) => useCatalogueSearch('mtg', query), { initialProps: { query: 'First Card' } });
        await waitFor(() => expect(names(result)).toEqual(['First Card']), settle);

        rerender({ query: 'Second Card' });
        await waitFor(() => expect(searchCards).toHaveBeenCalledTimes(2), settle);
        expect(names(result)).toEqual(['First Card']);
        expect(result.current.answered).toBe('First Card');

        await act(async () => { next.resolve([mtgCard('Second Card')]); await Promise.resolve(); });
        await waitFor(() => expect(names(result)).toEqual(['Second Card']));
        expect(result.current.answered).toBe('Second Card');
    });

    it('shows nothing, and says nothing about a search, once the words are taken away', async () => {
        vi.mocked(searchCards).mockResolvedValue([mtgCard('Sol Ring')]);
        const { result, rerender } = renderHook(({ query }) => useCatalogueSearch('mtg', query), { initialProps: { query: 'Sol Ring' } });
        await waitFor(() => expect(names(result)).toEqual(['Sol Ring']), settle);
        rerender({ query: '' });
        expect(result.current.prints).toEqual([]);
        expect(result.current.hasSearched).toBe(false);
        expect(result.current.answered).toBeNull();
    });
});
