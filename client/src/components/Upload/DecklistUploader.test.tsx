// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// --- Hoisted Mocks ---
const hoistedMocks = vi.hoisted(() => ({
    process: vi.fn(),
    importMissingTokens: vi.fn(),
    setLoadingTask: vi.fn(),
    /** What the search window hands over for a card picked in the catalogue */
    picked: { name: 'Prosperous Innkeeper', print: { set: 'afr', number: '200' } as { set: string; number: string; ref?: string } },
    state: {
        globalLanguage: 'en',
        preferredArtSource: 'scryfall' as 'scryfall' | 'mpc',
        autoImportTokens: true,
        setSortBy: vi.fn(),
        activeTcg: 'mtg',
        setActiveTcg: vi.fn(),
        excludeDigitalPrintings: true,
        includePromoPrintings: true,
        setExcludeDigitalPrintings: vi.fn(),
        setIncludePromoPrintings: vi.fn(),
    },
    projectState: {
        currentProjectId: 'test-project-id',
        projects: [],
    },
    cards: {
        toArray: vi.fn(),
        clear: vi.fn(),
        count: vi.fn(),
        update: vi.fn(),
        filter: vi.fn(() => ({
            first: vi.fn().mockResolvedValue(undefined),
            count: vi.fn().mockResolvedValue(0),
            toArray: vi.fn().mockResolvedValue([]),
        })),
        where: vi.fn(() => ({
            equals: vi.fn(() => ({
                filter: vi.fn(() => ({
                    toArray: vi.fn().mockResolvedValue([]),
                })),
                toArray: vi.fn().mockResolvedValue([]),
            })),
        })),
    },
    transaction: vi.fn((_mode, _table, cb) => cb()),
}));

// --- Mocks ---

vi.mock('dexie-react-hooks', () => ({
    useLiveQuery: (_querier: () => unknown) => {
        return false;
    }
}));

vi.mock('@/helpers/dbUtils', () => ({
    // Return a dummy ID for MPC image adds
    addRemoteImage: vi.fn().mockResolvedValue('mpc-id-123'),
}));

vi.mock('@/helpers/ImportOrchestrator', () => ({
    ImportOrchestrator: {
        process: hoistedMocks.process,
        importMissingTokens: hoistedMocks.importMissingTokens,
    },
}));

vi.mock('@/games/changeGame', () => ({
    changeGame: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/store', () => ({
    useCardsStore: vi.fn(() => ({
        clearAllCards: vi.fn(),
    })),
    useSettingsStore: Object.assign(
        vi.fn((selector) => {
            return typeof selector === 'function' ? selector(hoistedMocks.state) : hoistedMocks.state;
        }),
        {
            getState: vi.fn(() => hoistedMocks.state),
            setState: vi.fn((newState) => {
                Object.assign(hoistedMocks.state, newState);
            }),
        }
    ),
    useProjectStore: Object.assign(
        vi.fn((selector) => {
            return typeof selector === 'function' ? selector(hoistedMocks.projectState) : hoistedMocks.projectState.currentProjectId;
        }),
        {
            getState: vi.fn(() => hoistedMocks.projectState),
        }
    ),
}));

vi.mock('@/store/settings', () => ({
    useSettingsStore: Object.assign(
        vi.fn((selector) => {
            return typeof selector === 'function' ? selector(hoistedMocks.state) : hoistedMocks.state;
        }),
        {
            getState: vi.fn(() => hoistedMocks.state),
            setState: vi.fn((newState) => {
                Object.assign(hoistedMocks.state, newState);
            }),
        }
    ),
}));

vi.mock('@/store/loading', () => ({
    useLoadingStore: vi.fn((selector) => selector({ setLoadingTask: hoistedMocks.setLoadingTask })),
}));

vi.mock('../../db', () => ({
    db: {
        cards: hoistedMocks.cards,
        transaction: hoistedMocks.transaction,
    },
}));

vi.mock('@/store/projectStore', () => ({
    useProjectStore: Object.assign(
        vi.fn((selector) => {
            return typeof selector === 'function' ? selector(hoistedMocks.projectState) : hoistedMocks.projectState.currentProjectId;
        }),
        {
            getState: vi.fn(() => hoistedMocks.projectState),
        }
    ),
}));

vi.mock('../ArtworkModal/AdvancedSearch', () => ({
    AdvancedSearch: ({ onSelectCard }: { onSelectCard: (name: string, img?: string, print?: unknown) => void }) => (
        <button
            data-testid="mock-advanced-search-select"
            onClick={() => {
                if (hoistedMocks.state.preferredArtSource === 'mpc') {
                    onSelectCard('Prosperous Innkeeper', 'https://example.com/mpc-image.jpg', undefined);
                } else {
                    onSelectCard(hoistedMocks.picked.name, undefined, hoistedMocks.picked.print);
                }
            }}
        >
            Select Card
        </button>
    ),
}));

vi.mock('../common', () => ({
    AutoTooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

// The card size control has its own tests (components/CardSize/CardSizeControl.test.tsx)
vi.mock('../CardSize/CardSizeControl', () => ({
    CardSizeControl: () => <div data-testid="card-size-control" />,
}));

// The notice after a change of game has its own tests (components/Games/GameChangeNotice.test.tsx)
vi.mock('../Games/GameChangeNotice', () => ({
    GameChangeNotice: () => <div data-testid="game-change-notice" />,
}));

import { DecklistUploader } from './DecklistUploader';
import { FORMAT_HELP_OPEN_KEY } from './decklistFormats';
import { setServerStatusForTests } from '@/store/serverStatus';
import { changeGame } from '@/games/changeGame';
import { addGameForTests, games } from '@/games/registry';
import { inventedModule } from '@/games/invented/smallCatalogue.testutil';
import { parseDeckList } from '@/helpers/importParsers';
import { useToastStore } from '@/store/toast';

// --- Tests ---

describe('DecklistUploader', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        hoistedMocks.state.autoImportTokens = true;
        hoistedMocks.state.preferredArtSource = 'scryfall';
        hoistedMocks.cards.toArray.mockResolvedValue([]);
        hoistedMocks.cards.count.mockResolvedValue(0);

        // Ensure process calls onComplete to trigger the chain
        hoistedMocks.process.mockImplementation(async (_intents, options) => {
            if (options && options.onComplete) {
                options.onComplete();
            }
        });
    });

    it('should render Add Cards heading', () => {
        render(<DecklistUploader cardCount={0} />);
        expect(screen.getByText(/Add Cards/)).toBeDefined();
    });

    describe('game', () => {
        const gameNames = () => screen.getAllByRole('option').map((o) => o.querySelector('span.block')?.textContent);

        it('is the list labelled Game, with the own game first and each game by its own name', () => {
            render(<DecklistUploader cardCount={0} />);
            const game = screen.getByRole('combobox', { name: 'Game' });
            expect(game).toHaveTextContent('Magic: The Gathering');
            fireEvent.click(game);
            expect(gameNames()).toEqual(games().map((one) => one.name));
            expect(gameNames()[0]).toBe('My own game');
            expect(gameNames()).toEqual(expect.arrayContaining(['Magic: The Gathering', 'Pokémon']));
            expect(screen.queryByText('TCG')).toBeNull();
            expect(screen.queryByText('MTG')).toBeNull();
        });

        it('offers every game when no server is reachable: none of them needs one', () => {
            setServerStatusForTests('unavailable');
            render(<DecklistUploader cardCount={0} />);
            fireEvent.click(screen.getByRole('combobox', { name: 'Game' }));
            expect(gameNames()).toEqual(games().map((one) => one.name));
        });

        it('changes the game through the rule that keeps the cards what they are', () => {
            render(<DecklistUploader cardCount={0} />);
            fireEvent.click(screen.getByRole('combobox', { name: 'Game' }));
            fireEvent.click(screen.getByRole('option', { name: /Pokémon/ }));
            expect(changeGame).toHaveBeenCalledWith('pokemon');
            expect(hoistedMocks.state.setActiveTcg).not.toHaveBeenCalled();
        });

        it('has the card size right under it, before the list', () => {
            render(<DecklistUploader cardCount={0} />);
            const game = screen.getByLabelText('Game');
            const size = screen.getByTestId('card-size-control');
            const list = screen.getByLabelText('Decklist');
            expect(game.compareDocumentPosition(size) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
            expect(size.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
            // The list box gave 16 px to the card size (224 to 208)
            expect(list.className).toContain('h-52');
        });
    });

    it('should trigger token import when autoImportTokens is true (Scryfall Source)', async () => {
        // Setup
        hoistedMocks.state.preferredArtSource = 'scryfall';

        // Mock importMissingTokens to resolve successfully
        hoistedMocks.importMissingTokens.mockResolvedValue([
            { name: 'Treasure', quantity: 1, isToken: true }
        ]);

        render(<DecklistUploader cardCount={0} />);

        // Action: Select card from Advanced Search
        const openSearchBtn = screen.getByText('Advanced Search');
        fireEvent.click(openSearchBtn);

        const selectBtn = await screen.findByTestId('mock-advanced-search-select');
        fireEvent.click(selectBtn);

        // Assert 1: Main card added via Orchestrator.process()
        await waitFor(() => {
            expect(hoistedMocks.process).toHaveBeenCalledWith(expect.arrayContaining([
                expect.objectContaining({ name: 'Prosperous Innkeeper' })
            ]), expect.anything());
        });

        // Assert 2: Token import triggered via Orchestrator.importMissingTokens()
        await waitFor(() => {
            expect(hoistedMocks.importMissingTokens).toHaveBeenCalledWith(expect.objectContaining({
                skipExisting: true, // Auto-import uses skipExisting: true (silent mode)
            }));
        });
    });

    it('should trigger token import when autoImportTokens is true (MPC Source)', async () => {
        // Setup
        hoistedMocks.state.preferredArtSource = 'mpc';

        // Mock importMissingTokens to resolve successfully
        hoistedMocks.importMissingTokens.mockResolvedValue([
            { name: 'Treasure', quantity: 1, isToken: true }
        ]);

        render(<DecklistUploader cardCount={0} />);

        // Action: Select card
        const openSearchBtn = screen.getByText('Advanced Search');
        fireEvent.click(openSearchBtn);

        const selectBtn = await screen.findByTestId('mock-advanced-search-select');
        fireEvent.click(selectBtn);

        // Assert 1: Main card added via Orchestrator (Manual MPC intent)
        await waitFor(() => {
            const calls = hoistedMocks.process.mock.calls;
            const manualCall = calls.find(call =>
                Array.isArray(call[0]) &&
                call[0][0].name === 'Prosperous Innkeeper' &&
                call[0][0].sourcePreference === 'manual'
            );
            expect(manualCall).toBeDefined();
        });

        // Assert 2: Token import triggered via Orchestrator.importMissingTokens()
        await waitFor(() => {
            expect(hoistedMocks.importMissingTokens).toHaveBeenCalledWith(expect.objectContaining({
                skipExisting: true, // Auto-import uses skipExisting: true (silent mode)
            }));
        });
    });

    describe('a pasted list', () => {
        const box = () => screen.getByLabelText('Decklist') as HTMLTextAreaElement;
        const paste = (text: string) => fireEvent.change(box(), { target: { value: text } });
        const fetchCards = () => fireEvent.click(screen.getByRole('button', { name: 'Fetch Cards' }));
        const entries = () => hoistedMocks.process.mock.calls[0][0];
        const messages = () => useToastStore.getState().toasts.map((toast) => toast.message);
        let remove: () => void;

        beforeEach(() => {
            useToastStore.getState().clearToasts();
            vi.mocked(fetch).mockReset();
            remove = addGameForTests(inventedModule);
        });
        afterEach(() => {
            remove();
            hoistedMocks.state.activeTcg = 'mtg';
        });

        it('becomes the entries it always has, each with its line, and the box is emptied', async () => {
            const onUploadComplete = vi.fn();
            render(<DecklistUploader cardCount={0} onUploadComplete={onUploadComplete} />);
            const text = '4 Sol Ring (C21) 263\nt:Treasure\n\nSideboard\n2 Duress lang:fr\n1 Opt [mpc:12345]\nA title that is no card';
            paste(text);
            fetchCards();

            await waitFor(() => expect(box().value).toBe(''));
            const always = parseDeckList(text).map((entry) => ({ ...entry, sourcePreference: entry.sourcePreference || 'scryfall' }));
            expect(entries().map(({ line: _line, ...entry }: { line: unknown }) => entry)).toEqual(always);
            expect(entries()[0].line).toEqual({ raw: '4 Sol Ring (C21) 263', asked: 'Sol Ring (C21) 263', quantity: 4, name: 'Sol Ring', set: 'c21', number: '263', section: 'Mainboard' });
            expect(onUploadComplete).toHaveBeenCalled();
            expect(messages()).toEqual([]);
            expect(hoistedMocks.setLoadingTask).not.toHaveBeenCalled();
        });

        it('keeps the lines it left out in the box, to be mended, and names them', async () => {
            hoistedMocks.state.activeTcg = inventedModule.id;
            render(<DecklistUploader cardCount={0} />);
            paste('A deck of mine\nCrew (4)\n3x Harbor Watch (red)\n1 ???\n1x Old Lighthouse\nMade with Tide Decks');
            fetchCards();

            await waitFor(() => expect(box().value).toBe('A deck of mine\n1 ???'));
            expect(entries()).toEqual([
                expect.objectContaining({ name: 'Harbor Watch', quantity: 3, category: 'Crew', line: expect.objectContaining({ variant: 'red' }) }),
                expect.objectContaining({ name: 'Old Lighthouse', quantity: 1, category: 'Crew' }),
            ]);
            expect(messages()).toEqual(['2 lines were left out: “A deck of mine” and “1 ???”.']);
        });

        it('imports nothing and says so when no line is a card', async () => {
            hoistedMocks.state.activeTcg = inventedModule.id;
            const onUploadComplete = vi.fn();
            render(<DecklistUploader cardCount={0} onUploadComplete={onUploadComplete} />);
            paste('1 ???');
            fetchCards();
            await waitFor(() => expect(messages()).toEqual(['One line was left out: “1 ???”.']));
            expect(box().value).toBe('1 ???');
            expect(hoistedMocks.process).not.toHaveBeenCalled();
            // (on a phone the page is not turned to: there is nothing new on it)
            expect(onUploadComplete).not.toHaveBeenCalled();
        });

        it('says how a name with a typing slip was read, once the import is over', async () => {
            hoistedMocks.process.mockImplementation(async (_entries, options) => {
                options.onCorrected({ asked: 'Old Lighthuose', name: 'Old Lighthouse' });
                expect(messages()).toEqual([]);
                options.onComplete();
            });
            hoistedMocks.state.activeTcg = inventedModule.id;
            render(<DecklistUploader cardCount={0} />);
            paste('1x Old Lighthuose');
            fetchCards();
            await waitFor(() => expect(messages()).toEqual(['“Old Lighthuose” was read as “Old Lighthouse”.']));
        });

        it('says which printing was not there, once the import is over', async () => {
            hoistedMocks.process.mockImplementation(async (_entries, options) => {
                options.onPrintingNotFound('Old Lighthouse [HB1-999]');
                options.onComplete();
            });
            hoistedMocks.state.activeTcg = inventedModule.id;
            render(<DecklistUploader cardCount={0} />);
            paste('1x Old Lighthouse [HB1-999]');
            fetchCards();
            await waitFor(() => expect(messages()).toEqual(['The printing “Old Lighthouse [HB1-999]” was not found, so another one was used.']));
        });

        it('says how many cards were not found and how many wait for a choice', async () => {
            hoistedMocks.process.mockImplementation(async (_entries, options) => {
                options.onNotFound(4);
                options.onToChoose(3);
                options.onNotFound(1);
                options.onComplete();
            });
            render(<DecklistUploader cardCount={0} />);
            paste('4 Xyzzy');
            fetchCards();
            await waitFor(() => expect(messages()).toEqual(['5 cards were not found. 3 cards are waiting for your choice.']));
        });

        describe('while the catalogue cannot be reached', () => {
            const reason = 'Could not reach Lantern Index. Check your connection.';
            /** No answer for the lines with these names */
            const unreachable = (...unreached: string[]) => hoistedMocks.process.mockImplementation(async (list, options) => {
                for (const entry of list) if (unreached.includes(entry.name)) options.onUnreached([entry, entry], reason);
                options.onComplete();
            });
            beforeEach(() => { hoistedMocks.state.activeTcg = inventedModule.id; });

            it('stays in the box as it is, says why under it, and is asked for again by the same button', async () => {
                const text = 'A deck of mine\nCrew\n3x Harbor Watch (red)\n\nPlaces\n1x Old Lighthouse';
                unreachable('Harbor Watch', 'Old Lighthouse');
                render(<DecklistUploader cardCount={0} />);
                paste(text);
                fetchCards();
                const why = await screen.findByRole('alert');
                expect(why).toHaveTextContent(`${reason} Your list is still in the box: press Fetch Cards to try again.`);
                expect(box().value).toBe(text);
                expect(box().getAttribute('aria-describedby')).toBe(why.id);
                expect(screen.getByRole('button', { name: 'Fetch Cards' })).toBeEnabled();

                unreachable();
                fetchCards();
                await waitFor(() => expect(box().value).toBe('A deck of mine'));
                expect(screen.queryByRole('alert')).toBeNull();
                expect(entries()).toHaveLength(2);
            });

            it('keeps only the lines that got no answer when some did, under their headings', async () => {
                unreachable('Old Lighthouse', 'Night Market');
                render(<DecklistUploader cardCount={0} />);
                paste('A deck of mine\nCrew\n3x Harbor Watch (red)\nPlaces\n1x Old Lighthouse\n2 Night Market');
                fetchCards();
                expect(await screen.findByRole('alert')).toHaveTextContent(`${reason} The lines that got no answer are still in the box: press Fetch Cards to try again.`);
                expect(box().value).toBe('A deck of mine\nPlaces\n1x Old Lighthouse\n2 Night Market');
            });

            it('is told over the page on a phone, where the box is on another tab', async () => {
                unreachable('Old Lighthouse');
                render(<DecklistUploader mobile cardCount={0} />);
                paste('1x Old Lighthouse');
                fetchCards();
                await waitFor(() => expect(messages()).toEqual([`${reason} Your list is still in the box: press Fetch Cards to try again.`]));
            });
        });

        describe('fetched by the keyboard', () => {
            const press = (detail: number) => {
                const button = screen.getByRole('button', { name: 'Fetch Cards' });
                button.focus();
                fireEvent.click(button, { detail });
            };
            const ends = () => hoistedMocks.process.mockImplementation(async (_entries, options) => { options.onComplete(); });

            it('gives the focus to the box, which the button would lose', async () => {
                ends();
                render(<DecklistUploader cardCount={0} />);
                paste('Opt');
                press(0);
                await waitFor(() => expect(box()).toHaveFocus());
            });

            it('keeps it when the list is to be asked for again', async () => {
                hoistedMocks.process.mockImplementation(async (list, options) => { options.onUnreached(list, 'Could not reach it.'); options.onComplete(); });
                render(<DecklistUploader cardCount={0} />);
                paste('Opt');
                press(0);
                await screen.findByRole('alert');
                await new Promise((drawn) => setTimeout(drawn, 50));
                expect(screen.getByRole('button', { name: 'Fetch Cards' })).toHaveFocus();
            });

            it('leaves it where the person has taken it, and where a pointer has put it', async () => {
                hoistedMocks.process.mockImplementation(async (_entries, options) => { screen.getByRole('combobox', { name: 'Game' }).focus(); options.onComplete(); });
                render(<DecklistUploader cardCount={0} />);
                paste('Opt');
                press(0);
                await waitFor(() => expect(box().value).toBe(''));
                expect(screen.getByRole('combobox', { name: 'Game' })).toHaveFocus();
                ends();
                paste('Opt');
                press(1);
                await waitFor(() => expect(box().value).toBe(''));
                expect(box()).not.toHaveFocus();
            });
        });

        it('stays whole in the box when its import fails', async () => {
            hoistedMocks.process.mockRejectedValue(new Error('No active project'));
            hoistedMocks.state.activeTcg = inventedModule.id;
            render(<DecklistUploader cardCount={0} />);
            paste('A deck of mine\n3x Harbor Watch (red)');
            fetchCards();
            await waitFor(() => expect(messages()).toEqual(['No active project']));
            expect(box().value).toBe('A deck of mine\n3x Harbor Watch (red)');
        });

        it('a card added from the search leaves the lines to mend where they are, and is asked for by its own id where names are shared', async () => {
            hoistedMocks.state.activeTcg = inventedModule.id;
            hoistedMocks.picked = { name: 'Captain Nell (PR-001)', print: { set: 'PR', number: '001', ref: 'PR-001-A' } };
            render(<DecklistUploader cardCount={0} />);
            paste('1 ???\n1x Old Lighthouse');
            fetchCards();
            await waitFor(() => expect(box().value).toBe('1 ???'));

            hoistedMocks.process.mockClear();
            fireEvent.click(screen.getByText('Advanced Search'));
            fireEvent.click(await screen.findByTestId('mock-advanced-search-select'));
            await waitFor(() => expect(hoistedMocks.process).toHaveBeenCalled());
            expect(entries()).toEqual([expect.objectContaining({
                name: 'Captain Nell (PR-001)', set: 'PR', number: '001', quantity: 1,
                line: { raw: 'Captain Nell (PR-001)', asked: 'Captain Nell (PR-001)', quantity: 1, name: 'Captain Nell (PR-001)', set: 'PR', number: '001', ref: 'PR-001-A' },
            })]);
            expect(box().value).toBe('1 ???');
            hoistedMocks.picked = { name: 'Prosperous Innkeeper', print: { set: 'afr', number: '200' } };
        });

        it('a card added from the search in a game that takes the first of a name has no line', async () => {
            render(<DecklistUploader cardCount={0} />);
            fireEvent.click(screen.getByText('Advanced Search'));
            fireEvent.click(await screen.findByTestId('mock-advanced-search-select'));
            await waitFor(() => expect(hoistedMocks.process).toHaveBeenCalled());
            expect(entries()).toEqual([{ name: 'Prosperous Innkeeper', quantity: 1, set: 'afr', number: '200', isToken: false, sourcePreference: 'scryfall' }]);
        });

        describe('that is a link', () => {
            it('is the list at that address, read before the page is turned to', async () => {
                const onUploadComplete = vi.fn();
                vi.mocked(fetch).mockImplementation(async () => {
                    expect(onUploadComplete).not.toHaveBeenCalled();
                    expect(hoistedMocks.setLoadingTask).toHaveBeenLastCalledWith('Fetching cards');
                    await waitFor(() => expect(screen.getByRole('button', { name: 'Fetch Cards' })).toBeDisabled());
                    return new Response(JSON.stringify({ deck: [{ count: 2, card: 'HB1-001' }] }));
                });
                hoistedMocks.state.activeTcg = inventedModule.id;
                render(<DecklistUploader cardCount={0} onUploadComplete={onUploadComplete} />);
                paste('  https://decks.lantern-tide.example/decks/77 \n');
                fetchCards();
                await waitFor(() => expect(box().value).toBe(''));
                expect(entries()).toEqual([expect.objectContaining({ quantity: 2, line: expect.objectContaining({ ref: 'HB1-001' }) })]);
                expect(hoistedMocks.setLoadingTask).toHaveBeenLastCalledWith(null);
                expect(onUploadComplete).toHaveBeenCalled();
            });

            it('nobody can read is not turned into a card: the reason is under the box until the text or the game changes', async () => {
                render(<DecklistUploader cardCount={0} />);
                paste('https://example.org/decks/1');
                fetchCards();
                const reason = await screen.findByRole('alert');
                expect(reason).toHaveTextContent("Lists can't be read from this link. Paste the list itself, or a list link from Archidekt or Moxfield.");
                expect(box()).toHaveAttribute('aria-invalid', 'true');
                expect(box().getAttribute('aria-describedby')).toBe(reason.id);
                expect(box().value).toBe('https://example.org/decks/1');
                expect(hoistedMocks.process).not.toHaveBeenCalled();

                paste('https://example.org/decks/12');
                expect(screen.queryByRole('alert')).toBeNull();
                expect(box()).not.toHaveAttribute('aria-invalid');

                fetchCards();
                await screen.findByRole('alert');
                fireEvent.click(screen.getByRole('combobox', { name: 'Game' }));
                fireEvent.click(screen.getByRole('option', { name: /Pokémon/ }));
                expect(screen.queryByRole('alert')).toBeNull();
            });

            it('of a site that does not answer gives its reason, and the box can be used again', async () => {
                vi.mocked(fetch).mockResolvedValue(new Response('', { status: 404 }));
                render(<DecklistUploader cardCount={0} />);
                paste('https://archidekt.com/decks/123456/a-deck');
                fetchCards();
                expect(await screen.findByRole('alert')).toHaveTextContent('Deck not found. It may be private or deleted.');
                expect(screen.getByRole('button', { name: 'Fetch Cards' })).toBeEnabled();
                expect(hoistedMocks.setLoadingTask).toHaveBeenLastCalledWith(null);
                expect(hoistedMocks.process).not.toHaveBeenCalled();
            });
        });
    });

    describe('line formats help', () => {
        beforeEach(() => {
            localStorage.removeItem(FORMAT_HELP_OPEN_KEY);
            hoistedMocks.state.activeTcg = 'mtg';
        });

        it('starts closed', () => {
            render(<DecklistUploader cardCount={0} />);
            const toggle = screen.getByRole('button', { name: 'Line formats' });
            expect(toggle.getAttribute('aria-expanded')).toBe('false');
            expect(screen.queryByText('Sol Ring [C21] {263}')).toBeNull();
        });

        it('opens with the examples and remembers that it is open', () => {
            const { unmount } = render(<DecklistUploader cardCount={0} />);
            fireEvent.click(screen.getByRole('button', { name: 'Line formats' }));

            expect(screen.getByRole('button', { name: 'Line formats' }).getAttribute('aria-expanded')).toBe('true');
            expect(screen.getByText('Sol Ring [C21] {263}')).toBeDefined();
            expect(screen.getByText('t:Treasure')).toBeDefined();
            expect(screen.getByText('Sol Ring lang:fr')).toBeDefined();
            expect(localStorage.getItem(FORMAT_HELP_OPEN_KEY)).toBe('true');

            unmount();
            render(<DecklistUploader cardCount={0} />);
            expect(screen.getByRole('button', { name: 'Line formats' }).getAttribute('aria-expanded')).toBe('true');
        });

        it('remembers that it was closed again', () => {
            localStorage.setItem(FORMAT_HELP_OPEN_KEY, 'true');
            render(<DecklistUploader cardCount={0} />);
            fireEvent.click(screen.getByRole('button', { name: 'Line formats' }));
            expect(localStorage.getItem(FORMAT_HELP_OPEN_KEY)).toBe('false');
            expect(screen.queryByText('t:Treasure')).toBeNull();
        });

        it("shows each game's own formats and printing options, from its module", () => {
            hoistedMocks.state.activeTcg = 'pokemon';
            render(<DecklistUploader cardCount={0} />);
            fireEvent.click(screen.getByRole('button', { name: 'Line formats' }));
            expect(screen.getByText('Mewtwo 059/159')).toBeDefined();
            expect(screen.queryByText('t:Treasure')).toBeNull();
            // The line about language codes belongs to the game that gives their address
            expect(screen.queryByText(/work too, with any/)).toBeNull();
            expect(screen.getByLabelText('Exclude digital printings')).toBeDefined();
            expect(screen.queryByLabelText('Include promotional printings')).toBeNull();
            expect(screen.queryByRole('button', { name: /Add Associated Tokens/ })).toBeNull();
            hoistedMocks.state.activeTcg = 'mtg';
        });

        it('says where the language codes are, without naming a catalogue', () => {
            localStorage.setItem(FORMAT_HELP_OPEN_KEY, 'true');
            render(<DecklistUploader cardCount={0} />);
            expect(screen.getByRole('link', { name: 'language code' })).toBeDefined();
        });

        it('is not there for the own game, which has no list', () => {
            hoistedMocks.state.activeTcg = 'own-game';
            render(<DecklistUploader cardCount={0} />);
            expect(screen.queryByRole('button', { name: 'Line formats' })).toBeNull();
            expect(screen.queryByLabelText('Decklist')).toBeNull();
            expect(screen.queryByRole('button', { name: 'Fetch Cards' })).toBeNull();
            expect(screen.getByText(/Your own game has no card search/)).toBeDefined();
            hoistedMocks.state.activeTcg = 'mtg';
        });
    });

    describe('printing options', () => {
        it('shows both options, on by default, with labels tied to the checkboxes', () => {
            render(<DecklistUploader cardCount={0} />);
            const digital = screen.getByLabelText('Exclude digital printings') as HTMLInputElement;
            const promo = screen.getByLabelText('Include promotional printings') as HTMLInputElement;
            expect(digital.checked).toBe(true);
            expect(promo.checked).toBe(true);
            // The hint is read out with the checkbox
            expect(document.getElementById(digital.getAttribute('aria-describedby') ?? '')?.textContent)
                .toMatch(/Arena or MTGO/);
        });

        it('stores changes in the settings', () => {
            render(<DecklistUploader cardCount={0} />);
            fireEvent.click(screen.getByLabelText('Exclude digital printings'));
            fireEvent.click(screen.getByLabelText('Include promotional printings'));
            expect(hoistedMocks.state.setExcludeDigitalPrintings).toHaveBeenCalledWith(false);
            expect(hoistedMocks.state.setIncludePromoPrintings).toHaveBeenCalledWith(false);
        });
    });
});
