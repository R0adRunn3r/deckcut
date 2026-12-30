/**
 * The pictures a card can take in the art window: asked of the card's game,
 * and only ever given for the card they were asked for.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrintInfo } from '../../../shared/types';

vi.mock('@/data/scryfall', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/data/scryfall')>()),
    getPrints: vi.fn(),
}));
vi.mock('@/games/pokemon/tcgdex', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/games/pokemon/tcgdex')>()),
    cardsNamed: vi.fn(),
}));

import { getPrints } from '@/data/scryfall';
import { cardsNamed } from '@/games/pokemon/tcgdex';
import { inventedModule } from '@/games/invented/smallCatalogue.testutil';
import { addGameForTests } from '@/games/registry';
import { CatalogueUnavailable } from '@/games/shared/failures';
import type { Catalogue, Printing } from '@/games/types';
import { askedOf, resetCataloguePrintingsForTests, useCataloguePrintings, type AskedCard } from './useCataloguePrintings';

const face = (set: string, number: string, faceName: string, side = 'front'): PrintInfo => ({
    imageUrl: `https://cards.scryfall.io/png/${side}/a/b/${set}-${number}.png`, set, number, lang: 'en', faceName,
});
const pokemonCard = (id: string, name: string) => ({
    id, localId: id.split('-')[1], name, image: `https://assets.tcgdex.net/en/x/${id.replace('-', '/')}`, set: { id: id.split('-')[0], name: 'A set' },
});

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}
const pause = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

describe("a card's pictures in its game's catalogue", () => {
    beforeEach(() => {
        vi.mocked(getPrints).mockReset();
        vi.mocked(cardsNamed).mockReset();
        resetCataloguePrintingsForTests();
    });

    it("lists the first game's printings in English, one per printing, a two-faced one with both faces", async () => {
        vi.mocked(getPrints).mockResolvedValue([
            face('mid', '47', 'Delver of Secrets'), face('mid', '47', 'Insectile Aberration', 'back'),
            face('isd', '51', 'Delver of Secrets'), face('isd', '51', 'Insectile Aberration', 'back'),
            // The card as a print of its art: two pictures under one name, which are not two faces
            face('amid', '21', 'Delver of Secrets'), face('amid', '21', 'Delver of Secrets', 'back'),
        ]);
        const { result } = renderHook(() => useCataloguePrintings('mtg', 'Delver of Secrets'));
        expect(result.current).toMatchObject({ prints: [], hasSearched: false, isLoading: true });
        await waitFor(() => expect(result.current.hasSearched).toBe(true));

        expect(vi.mocked(getPrints).mock.calls[0].slice(0, 2)).toEqual(['Delver of Secrets', 'en']);
        expect(cardsNamed).not.toHaveBeenCalled();
        expect(result.current.prints.map((print) => [print.set, print.faces?.map((f) => f.name), print.pictures?.length])).toEqual([
            ['mid', ['Delver of Secrets', 'Insectile Aberration'], 2],
            ['isd', ['Delver of Secrets', 'Insectile Aberration'], 2],
            ['amid', undefined, 1],
            ['amid', undefined, 1],
        ]);
        expect(result.current.prints[0].pictures?.[1].full).toContain('/back/');
    });

    it("lists every card the name brings for the second game, asked of its own catalogue", async () => {
        vi.mocked(cardsNamed).mockResolvedValue(new Map([['Pikachu', { cards: [pokemonCard('base1-58', 'Pikachu'), pokemonCard('swsh4-43', 'Pikachu V')] }]]));
        const { result } = renderHook(() => useCataloguePrintings('pokemon', 'Pikachu'));
        await waitFor(() => expect(result.current.prints).toHaveLength(2));
        expect(result.current.prints.map((print) => print.ref)).toEqual([
            { game: 'pokemon', source: 'tcgdex', id: 'base1-58' },
            { game: 'pokemon', source: 'tcgdex', id: 'swsh4-43' },
        ]);
        expect(getPrints).not.toHaveBeenCalled();
    });

    it('asks nothing for a game with no catalogue, for no name, or while it is told not to', async () => {
        const own = renderHook(() => useCataloguePrintings('own-game', 'My Hero'));
        const unnamed = renderHook(() => useCataloguePrintings('mtg', '  '));
        const off = renderHook(() => useCataloguePrintings('mtg', 'Sol Ring', false));
        await pause(300);
        expect(getPrints).not.toHaveBeenCalled();
        expect(cardsNamed).not.toHaveBeenCalled();
        for (const hook of [own, unnamed, off]) expect(hook.result.current).toEqual({ prints: [], isLoading: false, hasSearched: false });
    });

    it('never gives one card the list of another: none while the next is asked for, and a late answer is dropped', async () => {
        const second = deferred<PrintInfo[]>();
        vi.mocked(getPrints).mockImplementation((name: string) => (name === 'First Card' ? Promise.resolve([face('aaa', '1', 'First Card')]) : second.promise));
        const { result, rerender } = renderHook(({ name }) => useCataloguePrintings('mtg', name), { initialProps: { name: 'First Card' } });
        await waitFor(() => expect(result.current.prints).toHaveLength(1));

        rerender({ name: 'Second Card' });
        // In the very render the name changes, not one later
        expect(result.current.prints).toEqual([]);
        expect(result.current.hasSearched).toBe(false);
        await pause(300);
        expect(result.current.prints).toEqual([]);

        // Back to the first while the second is still on its way: the first's own list, at once and without asking
        rerender({ name: 'First Card' });
        expect(result.current.prints.map((print) => print.name)).toEqual(['First Card']);
        await act(async () => { second.resolve([face('bbb', '2', 'Second Card')]); await Promise.resolve(); });
        await pause(50);
        expect(result.current.prints.map((print) => print.name)).toEqual(['First Card']);
        expect(vi.mocked(getPrints).mock.calls.filter(([name]) => name === 'First Card')).toHaveLength(1);
    });

    it("keeps the same name of two games apart", async () => {
        vi.mocked(getPrints).mockResolvedValue([face('aaa', '1', 'Charizard')]);
        vi.mocked(cardsNamed).mockResolvedValue(new Map([['Charizard', { cards: [pokemonCard('base1-4', 'Charizard')] }]]));
        const { result, rerender } = renderHook(({ game }) => useCataloguePrintings(game, 'Charizard'), { initialProps: { game: 'mtg' } });
        await waitFor(() => expect(result.current.prints).toHaveLength(1));
        expect(result.current.prints[0].ref.game).toBe('mtg');

        rerender({ game: 'pokemon' });
        expect(result.current.prints).toEqual([]);
        await waitFor(() => expect(result.current.prints).toHaveLength(1));
        expect(result.current.prints[0].ref.game).toBe('pokemon');
    });

    it('makes one request for two places that wait for the same list, and stops it when neither waits any more', async () => {
        const slow = deferred<PrintInfo[]>();
        let stopped = false;
        vi.mocked(getPrints).mockImplementation((_name: string, _lang?: string, signal?: AbortSignal) => {
            signal?.addEventListener('abort', () => { stopped = true; });
            return slow.promise;
        });
        const one = renderHook(() => useCataloguePrintings('mtg', 'Slow Card'));
        const two = renderHook(() => useCataloguePrintings('mtg', 'Slow Card'));
        await pause(300);
        expect(getPrints).toHaveBeenCalledTimes(1);

        one.unmount();
        expect(stopped).toBe(false);
        two.unmount();
        expect(stopped).toBe(true);
    });

    it('says a card has been asked for when the catalogue failed, shows nothing, and asks again when the card comes back', async () => {
        vi.mocked(getPrints).mockRejectedValueOnce(new Error('unreachable'));
        const { result, rerender } = renderHook(({ name }) => useCataloguePrintings('mtg', name), { initialProps: { name: 'Sol Ring' } });
        await waitFor(() => expect(result.current.hasSearched).toBe(true));
        expect(result.current.prints).toEqual([]);

        vi.mocked(getPrints).mockImplementation((name: string) => Promise.resolve(name === 'Sol Ring' ? [face('c19', '221', 'Sol Ring')] : []));
        rerender({ name: 'Other Card' });
        await waitFor(() => expect(result.current.hasSearched).toBe(true));
        rerender({ name: 'Sol Ring' });
        await waitFor(() => expect(result.current.prints).toHaveLength(1));
    });
});

describe("in a game where several cards can share a name", () => {
    const print = (id: string, name: string): Printing => ({ ref: { game: inventedModule.id, source: "lanternindex", id }, name, set: "HB1", number: id.slice(4), lang: "en", attributes: {} });
    const printings = vi.fn<Catalogue["printings"]>();
    const choices = vi.fn<NonNullable<Catalogue["choices"]>>();
    const none = { why: "same-name" as const, candidates: [] };
    let remove: () => void;
    beforeEach(() => {
        printings.mockReset().mockResolvedValue([]);
        choices.mockReset().mockResolvedValue(none);
        resetCataloguePrintingsForTests();
        remove = addGameForTests({ ...inventedModule, catalogue: { ...inventedModule.catalogue!, printings, choices } });
        return () => remove();
    });
    const shown = async (name: string, asked?: AskedCard) => {
        const hook = renderHook((props: { name: string; asked?: AskedCard }) => useCataloguePrintings(inventedModule.id, props.name, true, props.asked), { initialProps: { name, asked } });
        await waitFor(() => expect(hook.result.current.hasSearched).toBe(true));
        return hook;
    };

    it("a card is asked for with what is known of it, and its list is of one card", async () => {
        printings.mockResolvedValue([print("HB1-004", "Tide Caller (red)")]);
        const { result } = await shown("My own name", { ref: "HB1-004", set: "HB1", number: "004" });
        expect(printings.mock.calls[0].slice(0, 1)).toEqual(["My own name"]);
        expect(printings.mock.calls[0][2]).toEqual({ ref: "HB1-004", set: "HB1", number: "004" });
        expect(choices).not.toHaveBeenCalled();
        expect(result.current.prints).toHaveLength(1);
        expect(result.current.choice).toBeUndefined();
    });

    it("a card that waits is asked about at once; one that nothing tells apart, when it has no list of its own", async () => {
        choices.mockResolvedValue({ why: "none-exact", candidates: [print("HB1-030", "Captain Nell (HB1-030)"), print("HB1-031", "Captain Nell (HB1-031)")] });
        const waits = await shown("Captain Nell", { waits: true });
        expect(printings).not.toHaveBeenCalled();
        expect(waits.result.current).toMatchObject({ choice: "none-exact", prints: [{ ref: { id: "HB1-030" } }, { ref: { id: "HB1-031" } }] });
        const plain = await shown("Captain Nell", {});
        expect(printings).toHaveBeenCalledTimes(1);
        expect(plain.result.current.choice).toBe("none-exact");
    });

    it("the lists of two cards of one name are two, and one waiting for a choice is neither", async () => {
        printings.mockImplementation(async (_name, _context, known) => (known?.ref ? [print(known.ref, "Captain Nell")] : []));
        const { result, rerender } = await shown("Captain Nell", { ref: "HB1-030" });
        expect(result.current.prints.map((one) => one.ref.id)).toEqual(["HB1-030"]);
        rerender({ name: "Captain Nell", asked: { ref: "HB1-031" } });
        expect(result.current).toMatchObject({ prints: [], isLoading: true });
        await waitFor(() => expect(result.current.prints.map((one) => one.ref.id)).toEqual(["HB1-031"]));
        rerender({ name: "Captain Nell", asked: { waits: true } });
        await waitFor(() => expect(result.current).toMatchObject({ prints: [], hasSearched: true }));
        expect(choices).toHaveBeenCalledTimes(1);
    });

    it("a card that takes another of its printings has its list still, without asking again", async () => {
        const both = [print("HB1-004", "Tide Caller (red)"), print("HB1-004-A", "Tide Caller (red)")];
        printings.mockResolvedValue(both);
        const { result, rerender } = await shown("Tide Caller (red)", { ref: "HB1-004" });
        rerender({ name: "Tide Caller (red)", asked: { ref: "HB1-004-A" } });
        expect(result.current).toMatchObject({ prints: both, isLoading: false, hasSearched: true });
        expect(printings).toHaveBeenCalledTimes(1);
    });

    it("says why when the catalogue could not be asked", async () => {
        printings.mockRejectedValue(new CatalogueUnavailable({ kind: "network", message: "Could not reach Lantern Index." }));
        const { result } = await shown("Captain Nell", {});
        expect(result.current).toMatchObject({ prints: [], problem: "Could not reach Lantern Index." });
    });

    it("what is known of a stored card: the reference of a back is its printing's", () => {
        expect(askedOf({ ref: "HB1-020/back", set: "HB1", number: "020" })).toEqual({ ref: "HB1-020", set: "HB1", number: "020", waits: undefined });
        expect(askedOf({ awaitsChoice: true })).toMatchObject({ waits: true });
        expect(askedOf(undefined)).toBeUndefined();
    });
});
