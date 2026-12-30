/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ImageSource } from '../../../shared/types';
import { streamCards } from './streamCards';
import { undoableAddCards } from './undoableActions';
import { addRemoteImage } from './dbUtils';
import { resolveCards, type ResolveCardsOptions } from '@/data/scryfall';
import { setServerStatusForTests } from '@/store/serverStatus';
import { cardsNamed } from '@/games/pokemon/tcgdex';
import { pokemonModule } from '@/games/pokemon';
import { inventedModule } from '@/games/invented/smallCatalogue.testutil';
import { addGameForTests } from '@/games/registry';
import type { Catalogue, ListLine, Resolution } from '@/games/types';
import { CatalogueError } from '@/games/shared/pacedClient';
import type { CardInfo, ReadLine, ScryfallCard } from '../../../shared/types';
import { useSettingsStore } from '../store';

// ------------------------------------------------------------------
// Mocks
// ------------------------------------------------------------------

// The second game's catalogue: its module is real, only its requests are replaced
vi.mock('@/games/pokemon/tcgdex', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/games/pokemon/tcgdex')>()),
    cardsNamed: vi.fn(),
    allSets: vi.fn().mockResolvedValue([]),
    cardDetail: vi.fn(),
}));

// Magic cards resolve in the browser through the Scryfall data module
vi.mock('@/data/scryfall', async (importOriginal) => ({
    RESOLVE_MESSAGES: (await importOriginal<typeof import('@/data/scryfall')>()).RESOLVE_MESSAGES,
    resolveCards: vi.fn(),
    getCardBySetAndNumber: vi.fn(),
    fetchTokenParts: vi.fn().mockResolvedValue([]),
    isAbortError: (e: unknown) => e instanceof Error && e.name === 'AbortError',
}));

/** Make the resolver report these cards, the i-th card for the i-th entry asked for. */
function mockResolvedCards(cards: ScryfallCard[]) {
    vi.mocked(resolveCards).mockImplementation(async (infos: CardInfo[], opts: ResolveCardsOptions) => {
        for (let i = 0; i < cards.length; i++) {
            await opts.onCard(cards[i], infos[i] ?? infos[0]);
            opts.onProgress?.(i + 1, infos.length);
        }
    });
}

/** Make the resolver report these entries as not found. */
function mockResolvedErrors(queries: CardInfo[], message = 'Card not found on Scryfall.') {
    vi.mocked(resolveCards).mockImplementation(async (_infos: CardInfo[], opts: ResolveCardsOptions) => {
        for (const query of queries) await opts.onError(query, message);
    });
}

// Mock DB actions
vi.mock('./undoableActions', () => ({
    undoableAddCards: vi.fn(),
    newImportStep: () => ({ parts: [] }),
    takeBackAdded: vi.fn(),
}));

vi.mock('./dbUtils', () => ({
    addCards: vi.fn(),
    addRemoteImage: vi.fn(),
    createLinkedBackCardsBulk: vi.fn(),
}));

// Mock DB itself
vi.mock('@/db', () => ({
    db: {
        cards: {
            orderBy: vi.fn(() => ({
                last: vi.fn().mockResolvedValue({ order: 100 }), // initialMaxOrder
            })),
        },
        cardbacks: {
            toArray: vi.fn().mockResolvedValue([]), // Default to empty cardbacks
        },
    },
    ImageSource,
}));

// Mock Settings
vi.mock('../store', () => ({
    useSettingsStore: {
        getState: vi.fn(() => ({
            preferredArtSource: 'scryfall', // Default to scryfall
            setSortBy: vi.fn(),
        })),
    },
}));

// Mock MPC Integration
vi.mock('./mpcImportIntegration', () => ({
    findBestMpcMatches: vi.fn().mockResolvedValue([]),
    parseMpcCardLogic: vi.fn(),
}));

vi.mock('./mpcAutofillApi', () => ({
    getMpcAutofillImageUrl: vi.fn(id => `http://mpc/${id}`),
}));

vi.mock('./importSession', () => ({
    trackImport: vi.fn(),
}));

// ------------------------------------------------------------------
// Tests
// ------------------------------------------------------------------

describe('streamCards', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(resolveCards).mockResolvedValue(undefined);
        setServerStatusForTests('available');
    });

    it('should handle direct MPC cards without a card lookup', async () => {
        const options: any = {
            cardInfos: [
                { name: 'MPC Card', mpcIdentifier: 'mpc-123', quantity: 1 }
            ],
            language: 'en',
            importType: 'deck',
            signal: new AbortController().signal,
        };

        (undoableAddCards as any).mockResolvedValue([{ uuid: 'new-uuid', name: 'MPC Card' }]);
        (addRemoteImage as any).mockResolvedValue('img-123');

        const result = await streamCards(options);

        expect(addRemoteImage).toHaveBeenCalledWith(['http://mpc/mpc-123'], 1, 'mpc');
        expect(undoableAddCards).toHaveBeenCalledWith(
            expect.arrayContaining([
                expect.objectContaining({ name: 'MPC Card', imageId: 'img-123' })
            ]),
            expect.anything()
        );
        expect(result.addedCardUuids).toEqual(['new-uuid']);
        expect(resolveCards).not.toHaveBeenCalled();
    });

    it('should resolve Magic cards in the browser, never through the server', async () => {
        const onComplete = vi.fn();
        const onProgress = vi.fn();
        const options: any = {
            cardInfos: [{ name: 'Test Card', quantity: 2 }, { name: 'Other Card' }],
            language: 'it',
            importType: 'deck',
            signal: new AbortController().signal,
            preferredSets: ['c19'],
            onComplete,
            onProgress,
        };

        await streamCards(options);

        expect(resolveCards).toHaveBeenCalledWith(
            [expect.objectContaining({ name: 'Test Card' }), expect.objectContaining({ name: 'Other Card' })],
            expect.objectContaining({ language: 'it', preferredSets: ['c19'], onProgress })
        );
        expect(onComplete).toHaveBeenCalledTimes(1);
    });

    it('keeps the same card in two languages apart and passes the printing preferences', async () => {
        vi.mocked(useSettingsStore.getState).mockImplementation(() => ({
            preferredArtSource: 'scryfall',
            setSortBy: vi.fn(),
            excludeDigitalPrintings: true,
            includePromoPrintings: false,
        }) as any);
        const options: any = {
            cardInfos: [{ name: 'Sol Ring', quantity: 2 }, { name: 'Sol Ring', language: 'fr' }, { name: 'Sol Ring' }],
            language: 'en',
            importType: 'deck',
            signal: new AbortController().signal,
        };

        await streamCards(options);

        expect(resolveCards).toHaveBeenCalledWith(
            [expect.objectContaining({ name: 'Sol Ring', quantity: 2 }), expect.objectContaining({ name: 'Sol Ring', language: 'fr' })],
            expect.objectContaining({ printing: { excludeDigital: true, includePromos: false } })
        );
        vi.mocked(useSettingsStore.getState).mockImplementation(() => ({ preferredArtSource: 'scryfall', setSortBy: vi.fn() }) as any);
    });

    it('shows the cards in the order of the list from the first one, and leaves a sort the person chooses while the others arrive', async () => {
        let sortBy = 'color';
        vi.mocked(useSettingsStore.getState).mockImplementation(() => ({ preferredArtSource: 'scryfall', setSortBy: (sort: string) => { sortBy = sort; } }) as any);
        const seen: string[] = [];
        (undoableAddCards as any).mockImplementation(async () => { seen.push(sortBy); return [{ uuid: 'a' }]; });
        vi.mocked(resolveCards).mockImplementation(async (infos: CardInfo[], opts: ResolveCardsOptions) => {
            await opts.onCard({ name: 'First', imageUrls: ['http://1'] }, infos[0]);
            // The person sorts by name as the first card shows
            sortBy = 'name';
            await opts.onCard({ name: 'Second', imageUrls: ['http://2'] }, infos[1]);
        });
        await streamCards({ cardInfos: [{ name: 'First' }, { name: 'Second' }], language: 'en', importType: 'deck' as never, signal: new AbortController().signal });
        expect(seen).toEqual(['manual', 'name']);
        expect(sortBy).toBe('name');
        vi.mocked(useSettingsStore.getState).mockImplementation(() => ({ preferredArtSource: 'scryfall', setSortBy: vi.fn() }) as any);
    });

    it('should place a card Scryfall corrected (fuzzy match) by the entry that asked for it', async () => {
        const options: any = {
            cardInfos: [{ name: 'Lightnig Bolt', quantity: 3, order: 40 }],
            language: 'en',
            importType: 'deck',
            signal: new AbortController().signal,
        };
        (undoableAddCards as any).mockResolvedValue([{ uuid: 'a' }, { uuid: 'b' }, { uuid: 'c' }]);
        (addRemoteImage as any).mockResolvedValue('img-bolt');
        mockResolvedCards([{ name: 'Lightning Bolt', imageUrls: ['http://bolt'], set: 'a25', number: '141' }]);

        await streamCards(options);

        const added = (undoableAddCards as any).mock.calls[0][0];
        expect(added).toHaveLength(3);
        expect(added.map((c: { order: number }) => c.order)).toEqual([40, 50, 60]);
        expect(added[0]).toEqual(expect.objectContaining({ name: 'Lightning Bolt', imageId: 'img-bolt' }));
    });

    it('should return without completing when the import is cancelled', async () => {
        const controller = new AbortController();
        const onComplete = vi.fn();
        vi.mocked(resolveCards).mockImplementation(async () => { controller.abort(); });

        const result = await streamCards({
            cardInfos: [{ name: 'Sol Ring' }],
            language: 'en',
            importType: 'deck',
            signal: controller.signal,
            onComplete,
        } as any);

        expect(onComplete).not.toHaveBeenCalled();
        expect(result.totalCardsAdded).toBe(0);
    });

    describe('a game resolved through its module', () => {
        const pikachu = {
            id: 'base1-58', localId: '58', name: 'Pikachu', image: 'https://assets.tcgdex.net/en/base/base1/58',
            rarity: 'Common', category: 'Pokemon', types: ['Lightning'], set: { id: 'base1', name: 'Base Set' },
        };

        it('a line named like a card back of the community library is looked up as a card; one named like the person\'s own back is that back', async () => {
            const { db } = await import('../db');
            vi.mocked(db.cardbacks.toArray).mockResolvedValueOnce([
                { id: 'cardback_mpc_1AbCdEf', displayName: 'Forest' },
                { id: 'cardback_custom_1', displayName: 'My Back' },
            ] as never);
            (undoableAddCards as any).mockResolvedValue([{ uuid: 'uuid-1', name: 'My Back' }]);
            vi.mocked(resolveCards).mockResolvedValue(undefined);

            await streamCards({
                cardInfos: [{ name: 'Forest' }, { name: 'My Back' }],
                language: 'en',
                importType: 'deck',
                signal: new AbortController().signal,
            } as any);

            // The person's own back became a card showing that back
            expect(vi.mocked(undoableAddCards).mock.calls[0][0]).toEqual([expect.objectContaining({ name: 'My Back', imageId: 'cardback_custom_1', source: 'cardback' })]);
            // The other line went to the catalogue
            expect(vi.mocked(resolveCards).mock.calls[0][0]).toEqual([expect.objectContaining({ name: 'Forest' })]);
        });

        it('asks the catalogue from the browser and stamps the card with its game and real source', async () => {
            vi.mocked(cardsNamed).mockResolvedValue(new Map([['Pikachu', { cards: [pikachu] }]]));
            (undoableAddCards as any).mockResolvedValue([{ uuid: 'uuid-1', name: 'Pikachu' }]);
            (addRemoteImage as any).mockResolvedValue('img-1');
            const fetchSpy = vi.spyOn(globalThis, 'fetch');

            const result = await streamCards({
                cardInfos: [{ name: 'Pikachu' }],
                language: 'en',
                importType: 'deck',
                tcg: 'pokemon',
                signal: new AbortController().signal,
            } as any);

            expect(resolveCards).not.toHaveBeenCalled();
            expect(fetchSpy).not.toHaveBeenCalled(); // nothing goes to a server of ours
            expect(cardsNamed).toHaveBeenCalledWith(['Pikachu'], 'en', expect.anything(), expect.any(Object));
            const picture = 'https://assets.tcgdex.net/en/base/base1/58/high.webp';
            expect(addRemoteImage).toHaveBeenCalledWith([picture], 1, 'tcgdex', [expect.objectContaining({ imageUrl: picture, set: 'base1', number: '58' })]);
            expect(vi.mocked(undoableAddCards).mock.calls[0][0]).toEqual([
                expect.objectContaining({
                    name: 'Pikachu', set: 'base1', number: '58', game: 'pokemon', source: 'tcgdex',
                    type_line: 'Pokemon', colors: ['Lightning'], rarity: 'Common',
                }),
            ]);
            expect(result.addedCardUuids).toEqual(['uuid-1']);
            fetchSpy.mockRestore();
        });

        it("asks the catalogue with the line as the game read it, and never reads its words again", async () => {
            const mewtwo = { ...pikachu, id: 'sv07-059', localId: '059', name: 'Mewtwo', image: 'https://assets.tcgdex.net/en/sv/sv07/059' };
            const other = { ...mewtwo, id: 'swsh12.5-031', localId: '031', image: 'https://assets.tcgdex.net/en/swsh/swsh12.5/031' };
            vi.mocked(cardsNamed).mockResolvedValue(new Map([['Mewtwo', { cards: [other, mewtwo] }]]));
            (undoableAddCards as any).mockResolvedValue([{ uuid: 'uuid-1', name: 'Mewtwo' }]);
            (addRemoteImage as any).mockResolvedValue('img-1');

            await streamCards({
                cardInfos: pokemonModule.list!.read('Mewtwo 059/159').lines.map((line) => ({ name: line.name, number: line.number, line })),
                language: 'en',
                importType: 'deck',
                tcg: 'pokemon',
                signal: new AbortController().signal,
            } as any);

            expect(cardsNamed).toHaveBeenCalledWith(['Mewtwo'], 'en', expect.anything(), expect.any(Object));
            expect(vi.mocked(undoableAddCards).mock.calls[0][0]).toEqual([
                expect.objectContaining({ name: 'Mewtwo', set: 'sv07', number: '059', ref: 'sv07-059' }),
            ]);
        });

        it('calls a card that is not found what the list called it, with its set and number only where those words leave them out', async () => {
            vi.mocked(cardsNamed).mockImplementation(async (names) => new Map(names.map((name) => [name, { cards: [] }])));
            const mockAddCards = await import('./dbUtils').then(m => m.addCards);
            (mockAddCards as any).mockResolvedValue([{ uuid: 'uuid-error' }]);
            const { lines } = pokemonModule.list!.read('Mewtwo 059/159\nMewtwo (SV7) 059\nMewtwo MEW 150');

            await streamCards({
                cardInfos: lines.map((line) => ({ name: line.name, set: line.set, number: line.number, line })),
                language: 'en',
                importType: 'deck',
                tcg: 'pokemon',
                signal: new AbortController().signal,
            } as any);

            expect(vi.mocked(mockAddCards).mock.calls.map(([[card]]) => [card.name, card.set, card.number])).toEqual([
                ['Mewtwo 059/159', undefined, undefined], ['Mewtwo', 'sv7', '059'], ['Mewtwo MEW 150', undefined, undefined],
            ]);
        });

        it('takes lines for one card when the common words are the same, as it always has: the same printing written in two ways stays two entries', async () => {
            vi.mocked(cardsNamed).mockResolvedValue(new Map([['Mewtwo', { cards: [{ ...pikachu, id: 'sv07-059', localId: '059', name: 'Mewtwo' }] }]]));
            (undoableAddCards as any).mockImplementation(async (cards: unknown[]) => cards.map((_, i) => ({ uuid: `uuid-${i}` })));
            (addRemoteImage as any).mockResolvedValue('img-1');
            const { lines } = pokemonModule.list!.read('2 Mewtwo 059/159\nMewtwo 059\nmewtwo 059/159');

            await streamCards({
                cardInfos: lines.map((line) => ({ name: line.name, number: line.number, quantity: line.quantity, line })),
                language: 'en',
                importType: 'deck',
                tcg: 'pokemon',
                signal: new AbortController().signal,
            } as any);

            expect(vi.mocked(undoableAddCards).mock.calls.map(([cards]) => cards.map((card) => card.order))).toEqual([[110, 120, 140], [130]]);
        });

        it('says the catalogue could not be reached, with no server status involved', async () => {
            setServerStatusForTests('unavailable');
            vi.mocked(cardsNamed).mockResolvedValue(new Map([['Pikachu', { error: new CatalogueError('network', 'Failed to fetch') }]]));
            const mockAddCards = await import('./dbUtils').then(m => m.addCards);
            (mockAddCards as any).mockResolvedValue([{ uuid: 'uuid-error' }]);

            await streamCards({
                cardInfos: [{ name: 'Pikachu' }],
                language: 'en',
                importType: 'deck',
                tcg: 'pokemon',
                signal: new AbortController().signal,
            } as any);

            expect(mockAddCards).toHaveBeenCalledWith(
                [expect.objectContaining({ name: 'Pikachu', game: 'pokemon', lookupError: 'Could not reach TCGdex. Check your connection.' })],
                undefined
            );
        });

        it('says a card is not found when the catalogue answers and has none', async () => {
            vi.mocked(cardsNamed).mockResolvedValue(new Map([['Xyzzy', { cards: [] }]]));
            const mockAddCards = await import('./dbUtils').then(m => m.addCards);
            (mockAddCards as any).mockResolvedValue([{ uuid: 'uuid-error' }]);

            await streamCards({
                cardInfos: [{ name: 'Xyzzy' }],
                language: 'en',
                importType: 'deck',
                tcg: 'pokemon',
                signal: new AbortController().signal,
            } as any);

            expect(mockAddCards).toHaveBeenCalledWith(
                [expect.objectContaining({ name: 'Xyzzy', lookupError: 'Card not found at TCGdex.' })],
                undefined
            );
        });

        it('marks every entry of a list pasted for a game with no cards to search', async () => {
            const mockAddCards = await import('./dbUtils').then(m => m.addCards);
            (mockAddCards as any).mockResolvedValue([{ uuid: 'uuid-error' }]);
            const onProgress = vi.fn();

            await streamCards({
                cardInfos: [{ name: 'Anything' }],
                language: 'en',
                importType: 'deck',
                tcg: 'own-game',
                signal: new AbortController().signal,
                onProgress,
            } as any);

            expect(resolveCards).not.toHaveBeenCalled();
            expect(cardsNamed).not.toHaveBeenCalled();
            expect(mockAddCards).toHaveBeenCalledWith(
                [expect.objectContaining({ name: 'Anything', game: 'own-game', lookupError: 'This game has no card search.' })],
                undefined
            );
            expect(onProgress).toHaveBeenLastCalledWith(1, 1);
        });
    });

    describe('a game that asks which of several cards a name means', () => {
        const print = (id: string, name: string) => ({
            ref: { game: inventedModule.id, source: 'lanternindex', id }, name, set: id.split('-')[0], number: id.split('-')[1], lang: 'en',
            pictures: [{ full: `https://pictures.lantern-tide.example/cards/${id}.webp` }], attributes: {},
        });
        const line = (asked: string, more: Partial<ReadLine> = {}): ReadLine => ({ raw: `1x ${asked}`, asked, quantity: 1, name: asked, ...more });
        const infoOf = (read: ReadLine, more: Partial<CardInfo> = {}): CardInfo => ({ name: read.name, set: read.set, number: read.number, quantity: read.quantity, category: read.section, line: read, ...more });

        /** Import with a catalogue that answers so; what was added is returned. */
        async function run(cardInfos: CardInfo[], answer: (line: ListLine) => Omit<Resolution, 'line'>, options: Record<string, unknown> = {}) {
            const asked: ListLine[] = [];
            const catalogue: Catalogue = {
                ...inventedModule.catalogue!,
                async *resolve(lines) {
                    for (const one of lines) {
                        asked.push(one);
                        yield { line: one, ...answer(one) } as Resolution;
                    }
                },
            };
            const remove = addGameForTests({ ...inventedModule, catalogue });
            (undoableAddCards as any).mockImplementation(async (cards: unknown[]) => cards.map((_, i) => ({ uuid: `uuid-${i}` })));
            (addRemoteImage as any).mockResolvedValue('img-1');
            try {
                const result = await streamCards({ cardInfos, language: 'en', importType: 'deck', tcg: inventedModule.id, signal: new AbortController().signal, ...options } as any);
                return { asked, result, added: vi.mocked(undoableAddCards).mock.calls.map(([cards]) => cards) };
            } finally {
                remove();
            }
        }

        it('has the cards wait, without a picture, called what was asked for, in their section and their place', async () => {
            const read = line('Harbor Watch (purple)', { raw: '2x Harbor Watch (purple)', quantity: 2, name: 'Harbor Watch', variant: 'purple', section: 'Crew' });
            const candidates = [print('HB1-001', 'Harbor Watch (red)'), print('HB1-002', 'Harbor Watch (yellow)')];
            const { asked, added, result } = await run([infoOf(read)], () => ({ status: 'ambiguous', why: 'none-exact', candidates }), { projectId: 'p' });

            expect(asked).toEqual([read]);
            expect(asked[0]).toBe(read);
            expect(added).toHaveLength(1);
            expect(added[0]).toEqual([110, 120].map((order) => expect.objectContaining({
                name: 'Harbor Watch (purple)', category: 'Crew', order, projectId: 'p', game: inventedModule.id, awaitsChoice: true, lookupError: 'No card is exactly this',
            })));
            expect(added[0][0].imageId).toBeUndefined();
            expect(added[0][0].set).toBeUndefined();
            expect(addRemoteImage).not.toHaveBeenCalled();
            // No picture of theirs is on its way
            expect(result).toEqual({ addedCardUuids: [], totalCardsAdded: 2 });
        });

        it('says how many cards have the name', async () => {
            const { added } = await run([infoOf(line('Captain Nell'))], () => ({ status: 'ambiguous', why: 'same-name', candidates: [1, 2, 3, 4].map((i) => print(`HB1-03${i}`, `Captain Nell (HB1-03${i})`)) }));
            expect(added[0][0].lookupError).toBe('4 cards have this name');
        });

        it('takes entries for one card only when everything they say is the same', async () => {
            const lines = [
                line('Tide Caller'), line('tide caller', { raw: '1 tide caller' }), line('Tide Caller', { variant: 'red' }), line('Tide Caller', { ref: 'HB1-004' }), line('Tide Caller', { ref: 'hb1-004' }),
                line('Tide Caller', { set: 'HB1' }), line('Tide Caller', { set: 'HB1', number: '004' }), line('Tide Caller', { lang: 'de' }), line('Burn Up // Shock'), line('Burn Up'),
            ];
            const { asked } = await run(lines.map((read) => infoOf(read)), (one) => ({ status: 'found', print: print('HB1-004', one.name) }));
            expect(asked).toEqual([lines[0], lines[2], lines[3], lines[5], lines[6], lines[7], lines[8], lines[9]]);
        });

        it('asks for a shared card by its picture as well, so that two versions of one number stay two', async () => {
            const shared = (picture: string, order: number): CardInfo => ({ name: 'Keeper of the Lamp', set: 'HB1', number: '020', preferredImageId: picture, order });
            const { asked, added } = await run(
                [shared('https://pictures.lantern-tide.example/cards/HB1-020.webp', 10), shared('https://pictures.lantern-tide.example/cards/HB1-020-A.webp', 20), shared('https://pictures.lantern-tide.example/cards/HB1-020.webp', 30)],
                (one) => ({ status: 'found', print: { ...print(/cards\/(.+)\.webp/.exec(one.picture!)![1], 'Keeper of the Lamp'), set: 'HB1', number: '020' } }),
            );
            expect(asked.map(({ asked: words, set, number, picture }) => [words, set, number, picture])).toEqual([
                ['Keeper of the Lamp', 'HB1', '020', 'https://pictures.lantern-tide.example/cards/HB1-020.webp'],
                ['Keeper of the Lamp', 'HB1', '020', 'https://pictures.lantern-tide.example/cards/HB1-020-A.webp'],
            ]);
            expect(added.map((cards) => cards.map(({ ref, order }) => [ref, order]))).toEqual([[['HB1-020', 10], ['HB1-020', 30]], [['HB1-020-A', 20]]]);
        });

        it('tells which names were read with a slip corrected', async () => {
            const onCorrected = vi.fn();
            await run([infoOf(line('Old Lighthuose')), infoOf(line('Breakwater'))], (one) => ({
                status: 'found', print: print('HB1-010', 'Old Lighthouse'), ...(one.name === 'Old Lighthuose' ? { readAs: 'Old Lighthouse' } : {}),
            }), { onCorrected });
            expect(onCorrected.mock.calls).toEqual([[{ asked: 'Old Lighthuose', name: 'Old Lighthouse' }]]);
        });

        it('tells which cards were asked for by a printing that is not there, and adds them all the same', async () => {
            const onPrintingNotFound = vi.fn();
            const { added } = await run([infoOf(line('Old Lighthouse [HB1-999]', { name: 'Old Lighthouse', ref: 'HB1-999' })), infoOf(line('Breakwater'))], (one) => ({
                status: 'found', print: print('HB1-010', 'Old Lighthouse'), ...(one.ref ? { printingNotFound: true as const } : {}),
            }), { onPrintingNotFound });
            expect(onPrintingNotFound.mock.calls).toEqual([['Old Lighthouse [HB1-999]']]);
            expect(added.flat()).toHaveLength(2);
        });

        it('calls a card named by its number alone by that number when it is not found', async () => {
            const mockAddCards = await import('./dbUtils').then(m => m.addCards);
            (mockAddCards as any).mockResolvedValue([{ uuid: 'uuid-error' }]);
            await run([infoOf(line('HB9-999', { name: '', number: 'HB9-999' }))], () => ({ status: 'not-found', reason: { kind: 'not-found', message: 'Card not found at Lantern Index.' } }));
            const [[card]] = vi.mocked(mockAddCards).mock.calls[0];
            expect(card).toMatchObject({ name: 'HB9-999', lookupError: 'Card not found at Lantern Index.' });
            expect(card.awaitsChoice).toBeUndefined();
        });
    });

    it('should add a found card', async () => {
        const options: any = {
            cardInfos: [{ name: 'Found Card' }],
            language: 'en',
            importType: 'deck',
            signal: new AbortController().signal,
        };

        (undoableAddCards as any).mockResolvedValue([{ uuid: 'uuid-1', name: 'Found Card' }]);
        (addRemoteImage as any).mockResolvedValue('img-1');

        // The resolver reports the card
        mockResolvedCards([{
            name: 'Found Card',
            imageUrls: ['http://img'],
            set: 'SET',
            number: '1',
            lang: 'en'
        }]);

        const result = await streamCards(options);

        expect(addRemoteImage).toHaveBeenCalledWith(['http://img'], 1, 'scryfall', undefined);
        expect(undoableAddCards).toHaveBeenCalled();
        expect(result.addedCardUuids).toContain('uuid-1');
    });

    describe('Token detection', () => {
        it('should set isToken from CardInfo when importing from deck builder', async () => {
            const options: any = {
                cardInfos: [{ name: 'Soldier Token', isToken: true }],
                language: 'en',
                importType: 'deck',
                signal: new AbortController().signal,
            };

            (undoableAddCards as any).mockResolvedValue([{ uuid: 'uuid-token', name: 'Soldier' }]);
            (addRemoteImage as any).mockResolvedValue('img-token');

            mockResolvedCards([{
                name: 'Soldier',
                imageUrls: ['http://img'],
                set: 'SET',
                number: '1',
                lang: 'en',
                type_line: 'Token Creature — Soldier'
            }]);

            await streamCards(options);

            // Should pass isToken: true from CardInfo
            expect(undoableAddCards).toHaveBeenCalledWith(
                expect.arrayContaining([
                    expect.objectContaining({ name: 'Soldier', isToken: true })
                ]),
                { step: expect.anything() }
            );
        });

        it('should detect isToken from Scryfall type_line containing "token"', async () => {
            const options: any = {
                cardInfos: [{ name: 'Treasure Token' }],  // No isToken set in CardInfo
                language: 'en',
                importType: 'deck',
                signal: new AbortController().signal,
            };

            (undoableAddCards as any).mockResolvedValue([{ uuid: 'uuid-treasure', name: 'Treasure' }]);
            (addRemoteImage as any).mockResolvedValue('img-treasure');

            mockResolvedCards([{
                name: 'Treasure',
                imageUrls: ['http://img'],
                set: 'SET',
                number: '1',
                lang: 'en',
                type_line: 'Token Artifact — Treasure'  // Contains "Token"
            }]);

            await streamCards(options);

            // Should detect isToken from type_line
            expect(undoableAddCards).toHaveBeenCalledWith(
                expect.arrayContaining([
                    expect.objectContaining({ name: 'Treasure', isToken: true })
                ]),
                { step: expect.anything() }
            );
        });

        it('should set isToken: false for non-token cards', async () => {
            const options: any = {
                cardInfos: [{ name: 'Lightning Bolt' }],
                language: 'en',
                importType: 'deck',
                signal: new AbortController().signal,
            };

            (undoableAddCards as any).mockResolvedValue([{ uuid: 'uuid-bolt', name: 'Lightning Bolt' }]);
            (addRemoteImage as any).mockResolvedValue('img-bolt');

            mockResolvedCards([{
                name: 'Lightning Bolt',
                imageUrls: ['http://img'],
                set: 'A25',
                number: '141',
                lang: 'en',
                type_line: 'Instant'  // Not a token
            }]);

            await streamCards(options);

            // Should have isToken: false (not undefined)
            expect(undoableAddCards).toHaveBeenCalledWith(
                expect.arrayContaining([
                    expect.objectContaining({ name: 'Lightning Bolt', isToken: false })
                ]),
                { step: expect.anything() }
            );
        });
    });

    it('should add an error placeholder for a card that was not found', async () => {
        const options: any = {
            cardInfos: [{ name: 'Missing Card' }],
            language: 'en',
            importType: 'deck',
            signal: new AbortController().signal,
        };

        // For placeholders, it calls addCards directly (not undoableAddCards in this specific path? let's check implementation)
        // Implementation: `const added = await addCards(...)` for card-error path.
        const mockAddCards = await import('./dbUtils').then(m => m.addCards);
        (mockAddCards as any).mockResolvedValue([{ uuid: 'uuid-error', name: 'Missing Card' }]);

        mockResolvedErrors([{ name: 'Missing Card' }]);

        await streamCards(options);

        expect(mockAddCards).toHaveBeenCalledWith(
            expect.arrayContaining([expect.objectContaining({ name: 'Missing Card', imageId: undefined })]),
            undefined
        );
    });

    describe('DFC back-face imports', () => {
        it('should use front face art when importing back face name', async () => {
            const options: any = {
                cardInfos: [{ name: 'Insectile Aberration' }], // Back face of Delver of Secrets
                language: 'en',
                importType: 'deck',
                signal: new AbortController().signal,
            };

            (undoableAddCards as any).mockResolvedValue([{ uuid: 'uuid-1', name: 'Delver of Secrets' }]);
            // Order: back face art is fetched first, then front face art for back-face imports
            (addRemoteImage as any).mockResolvedValueOnce('back-img-id').mockResolvedValueOnce('front-img-id');

            // The resolver reports a double-faced card
            mockResolvedCards([{
                name: 'Delver of Secrets', // Server returns canonical front face name
                imageUrls: ['http://back-img'], // Server prioritizes requested face
                set: 'ISD',
                number: '51',
                lang: 'en',
                card_faces: [
                    { name: 'Delver of Secrets', imageUrl: 'http://front-img' },
                    { name: 'Insectile Aberration', imageUrl: 'http://back-img' }
                ]
            }]);

            await streamCards(options);

            // First call: back face art for linked back card
            expect(addRemoteImage).toHaveBeenNthCalledWith(1, ['http://back-img'], 0, 'scryfall');
            // Second call: front face art for the main card (since back face name was imported)
            expect(addRemoteImage).toHaveBeenNthCalledWith(2, ['http://front-img'], 1, 'scryfall', undefined);
            // Should have passed isFlipped: true
            expect(undoableAddCards).toHaveBeenCalledWith(
                expect.arrayContaining([
                    expect.objectContaining({
                        name: 'Delver of Secrets',
                        imageId: 'front-img-id',
                        isFlipped: true
                    })
                ]),
                { step: expect.anything() }
            );
        });

        it('should use normal image when importing front face name', async () => {
            const options: any = {
                cardInfos: [{ name: 'Delver of Secrets' }], // Front face
                language: 'en',
                importType: 'deck',
                signal: new AbortController().signal,
            };

            (undoableAddCards as any).mockResolvedValue([{ uuid: 'uuid-1', name: 'Delver of Secrets' }]);
            // Order: back face art is fetched first, then main image
            (addRemoteImage as any).mockResolvedValueOnce('back-img-id').mockResolvedValueOnce('front-img-id');

            mockResolvedCards([{
                name: 'Delver of Secrets',
                imageUrls: ['http://front-img'],
                set: 'ISD',
                number: '51',
                lang: 'en',
                card_faces: [
                    { name: 'Delver of Secrets', imageUrl: 'http://front-img' },
                    { name: 'Insectile Aberration', imageUrl: 'http://back-img' }
                ]
            }]);

            await streamCards(options);

            // Should NOT have isFlipped for front face imports
            expect(undoableAddCards).toHaveBeenCalledWith(
                expect.arrayContaining([
                    expect.objectContaining({
                        name: 'Delver of Secrets',
                        isFlipped: undefined
                    })
                ]),
                { step: expect.anything() }
            );
        });

        it('should create linked back card with back face art', async () => {
            const options: any = {
                cardInfos: [{ name: 'Delver of Secrets' }],
                language: 'en',
                importType: 'deck',
                signal: new AbortController().signal,
            };

            const createLinkedBackCardsBulk = await import('./dbUtils').then(m => m.createLinkedBackCardsBulk);
            (undoableAddCards as any).mockResolvedValue([{ uuid: 'uuid-front', name: 'Delver of Secrets' }]);
            // Order: back face art is fetched first, then main image
            (addRemoteImage as any).mockResolvedValueOnce('back-img-id').mockResolvedValueOnce('front-img-id');

            mockResolvedCards([{
                name: 'Delver of Secrets',
                imageUrls: ['http://front-img'],
                set: 'ISD',
                number: '51',
                lang: 'en',
                card_faces: [
                    { name: 'Delver of Secrets', imageUrl: 'http://front-img' },
                    { name: 'Insectile Aberration', imageUrl: 'http://back-img' }
                ]
            }]);

            await streamCards(options);

            // Should create linked back cards
            expect(createLinkedBackCardsBulk).toHaveBeenCalledWith(
                expect.arrayContaining([
                    expect.objectContaining({
                        frontUuid: 'uuid-front',
                        backImageId: 'back-img-id',
                        backName: 'Insectile Aberration'
                    })
                ])
            );
        });
    });

    describe('Custom back face handling', () => {
        it('should use direct URL for backImageId if it is a URL', async () => {
            const options: any = {
                cardInfos: [{
                    name: 'Front Name',
                    linkedBackImageId: 'https://scryfall.com/back.png',
                    linkedBackName: 'Back Name'
                }],
                language: 'en',
                importType: 'deck',
                signal: new AbortController().signal,
            };

            (undoableAddCards as any).mockResolvedValue([{ uuid: 'front-uuid', name: 'Front Name' }]);
            (addRemoteImage as any).mockResolvedValue('resolved-url-id');

            // The resolver returns basic card data
            mockResolvedCards([{
                name: 'Front Name',
                imageUrls: ['http://front'],
            }]);

            await streamCards(options);

            // Should add the direct URL without wrapping in MPC proxy, as a picture of the source its address is of
            expect(addRemoteImage).toHaveBeenCalledWith(['https://scryfall.com/back.png'], 0, 'scryfall');
        });

        it('should use MPC proxy for backImageId if it is an MPC ID', async () => {
            const options: any = {
                cardInfos: [{
                    name: 'Front Name',
                    linkedBackImageId: 'mpc-id-123',
                    linkedBackName: 'Back Name'
                }],
                language: 'en',
                importType: 'deck',
                signal: new AbortController().signal,
            };

            (undoableAddCards as any).mockResolvedValue([{ uuid: 'front-uuid', name: 'Front Name' }]);
            (addRemoteImage as any).mockResolvedValue('resolved-mpc-id');

            // The resolver returns basic card data
            mockResolvedCards([{
                name: 'Front Name',
                imageUrls: ['http://front'],
            }]);

            await streamCards(options);

            // Should wrap in MPC proxy URL
            expect(addRemoteImage).toHaveBeenCalledWith(['http://mpc/mpc-id-123'], 0, 'mpc');
        });
    });

    describe('Share import preferredImageId', () => {
        it('should apply preferredImageId to override default art', async () => {
            const options: any = {
                cardInfos: [{
                    name: 'Forest',
                    set: 'm20',
                    number: '277',
                    preferredImageId: 'https://custom-art.com/forest-alt.png',
                }],
                language: 'en',
                importType: 'deck',
                signal: new AbortController().signal,
            };

            (undoableAddCards as any).mockResolvedValue([{ uuid: 'uuid-forest', name: 'Forest' }]);
            (addRemoteImage as any)
                .mockResolvedValueOnce('default-img')
                .mockResolvedValueOnce('preferred-img');

            mockResolvedCards([{
                name: 'Forest',
                imageUrls: ['https://scryfall.io/default-forest.png'],
                set: 'm20',
                number: '277',
                lang: 'en',
            }]);

            await streamCards(options);

            expect(addRemoteImage).toHaveBeenCalledWith(
                ['https://custom-art.com/forest-alt.png'], 1, 'mpc'
            );
            expect(undoableAddCards).toHaveBeenCalledWith(
                expect.arrayContaining([
                    expect.objectContaining({ name: 'Forest', imageId: 'preferred-img' })
                ]),
                { step: expect.anything() }
            );
        });

        it('should apply different preferredImageId per instance for same-name cards', async () => {
            const options: any = {
                cardInfos: [
                    {
                        name: 'Forest',
                        set: 'm20',
                        number: '277',
                        preferredImageId: 'https://art-a.png',
                        order: 10,
                    },
                    {
                        name: 'Forest',
                        set: 'm20',
                        number: '277',
                        preferredImageId: 'https://art-b.png',
                        order: 20,
                    },
                ],
                language: 'en',
                importType: 'deck',
                signal: new AbortController().signal,
            };

            const addedCards = [
                { uuid: 'uuid-forest-1', name: 'Forest' },
                { uuid: 'uuid-forest-2', name: 'Forest' },
            ];
            (undoableAddCards as any).mockResolvedValue(addedCards);
            (addRemoteImage as any).mockImplementation(async (urls: string[]) => {
                if (urls[0] === 'https://art-a.png') return 'resolved-art-a';
                if (urls[0] === 'https://art-b.png') return 'resolved-art-b';
                return 'default-img';
            });

            mockResolvedCards([{
                name: 'Forest',
                imageUrls: ['https://scryfall.io/default-forest.png'],
                set: 'm20',
                number: '277',
                lang: 'en',
            }]);

            await streamCards(options);

            const addCall = (undoableAddCards as any).mock.calls[0][0];
            expect(addCall).toHaveLength(2);
            expect(addCall[0]).toEqual(expect.objectContaining({ imageId: 'resolved-art-a', order: 10 }));
            expect(addCall[1]).toEqual(expect.objectContaining({ imageId: 'resolved-art-b', order: 20 }));
        });

        it('should not regress: same-name cards without preferredImageId share default art', async () => {
            const options: any = {
                cardInfos: [
                    { name: 'Forest', set: 'm20', number: '277', order: 10 },
                    { name: 'Forest', set: 'm20', number: '277', order: 20 },
                ],
                language: 'en',
                importType: 'deck',
                signal: new AbortController().signal,
            };

            const addedCards = [
                { uuid: 'uuid-1', name: 'Forest' },
                { uuid: 'uuid-2', name: 'Forest' },
            ];
            (undoableAddCards as any).mockResolvedValue(addedCards);
            (addRemoteImage as any).mockResolvedValue('default-forest-img');

            mockResolvedCards([{
                name: 'Forest',
                imageUrls: ['https://scryfall.io/forest.png'],
                set: 'm20',
                number: '277',
                lang: 'en',
            }]);

            await streamCards(options);

            const addCall = (undoableAddCards as any).mock.calls[0][0];
            expect(addCall).toHaveLength(2);
            expect(addCall[0]).toEqual(expect.objectContaining({ imageId: 'default-forest-img', order: 10 }));
            expect(addCall[1]).toEqual(expect.objectContaining({ imageId: 'default-forest-img', order: 20 }));
        });
    });
});
