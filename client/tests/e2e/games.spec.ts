import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { openApp, searchField, searchWindow } from './test-helpers';

type StoredCard = {
    name: string;
    order: number;
    game?: string;
    source?: string;
    imageId?: string;
    set?: string;
    number?: string;
    lookupError?: string;
    type_line?: string;
    linkedFrontId?: string;
};

/** The cards as the app's database holds them, in sheet order (fronts only: every card also has a back) */
async function storedCards(page: Page): Promise<StoredCard[]> {
    return page.evaluate(() => new Promise<StoredCard[]>((resolve, reject) => {
        const open = indexedDB.open('DeckcutDB');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            const all = open.result.transaction('cards').objectStore('cards').getAll();
            all.onerror = () => reject(all.error);
            all.onsuccess = () => {
                open.result.close();
                resolve((all.result as StoredCard[]).filter((card) => !card.linkedFrontId).sort((a, b) => a.order - b.order));
            };
        };
    }));
}

const cardOverlays = (page: Page) => page.locator('[data-dnd-sortable-item]');

/** The game and the card size the open project stores (read from the database, whatever the controls look like) */
async function storedProject(page: Page): Promise<{ activeTcg?: string; cardSizePreset?: string }> {
    return page.evaluate(() => new Promise<{ activeTcg?: string; cardSizePreset?: string }>((resolve, reject) => {
        const open = indexedDB.open('DeckcutDB');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            const all = open.result.transaction('projects').objectStore('projects').getAll();
            all.onerror = () => reject(all.error);
            all.onsuccess = () => {
                open.result.close();
                resolve(((all.result[0] as { settings?: object } | undefined)?.settings ?? {}) as { activeTcg?: string; cardSizePreset?: string });
            };
        };
    }));
}

/** Choose the second game in the game control: a list that opens, or a plain select */
async function chooseSecondGame(page: Page) {
    const game = page.getByLabel('Game', { exact: true });
    if (await game.evaluate((element) => element.tagName === 'SELECT')) {
        await game.selectOption({ label: 'Pokémon' });
    } else {
        await game.click();
        await page.getByRole('option', { name: /Pokémon/ }).click();
    }
    await expect(page.getByPlaceholder(/1x Gengar/)).toBeVisible();
}

test.describe('Games', () => {
    test('a list of the second game is resolved by the browser, and its cards say their game and where their picture is from', async ({ page }) => {
        const toOurServer: string[] = [];
        const toCatalogue: string[] = [];
        page.on('request', (request) => {
            const url = request.url();
            if (/\/api\/(tcgdex|stream)\b/.test(url)) toOurServer.push(url);
            if (url.startsWith('https://api.tcgdex.net/') && request.method() !== 'OPTIONS') toCatalogue.push(`${request.method()} ${url}`);
        });

        await openApp(page);
        await chooseSecondGame(page);

        await page.getByPlaceholder(/1x Gengar/).fill('2x Pikachu\nMewtwo 059/159\n1 Xyzzy Nonexistent Card');
        await page.getByRole('button', { name: 'Fetch Cards' }).click();

        await expect(cardOverlays(page)).toHaveCount(4, { timeout: 30_000 });
        // A card that is not found shows "not found"; the whole reason is its tooltip
        await expect(cardOverlays(page).nth(3).getByTitle('Card not found at TCGdex.')).toBeVisible({ timeout: 30_000 });

        const cards = await storedCards(page);
        expect(cards.map((card) => card.name)).toEqual(['Pikachu', 'Pikachu', 'Mewtwo', 'Xyzzy Nonexistent Card']);
        for (const card of cards.slice(0, 3)) {
            expect(card.game).toBe('pokemon');
            expect(card.source).toBe('tcgdex');
            expect(card.imageId).toMatch(/^https:\/\/assets\.tcgdex\.net\/.+\/high\.webp$/);
            expect(card.type_line).toBe('Pokemon');
        }
        expect(cards[2].number).toBe('059');
        expect(cards[3]).toMatchObject({ game: 'pokemon', lookupError: 'Card not found at TCGdex.' });

        // One request for the three names and one for the sets, straight to the catalogue; nothing through a server of ours
        expect(toOurServer).toEqual([]);
        expect(toCatalogue).toEqual(['POST https://api.tcgdex.net/v2/graphql', 'POST https://api.tcgdex.net/v2/graphql']);
    });

    test('cards of the second game are still there, with their game, after a reload', async ({ page }) => {
        await openApp(page);
        await chooseSecondGame(page);
        await page.getByPlaceholder(/1x Gengar/).fill('1 Gengar');
        await page.getByRole('button', { name: 'Fetch Cards' }).click();
        await expect(cardOverlays(page)).toHaveCount(1, { timeout: 30_000 });

        await page.reload();
        await expect(cardOverlays(page)).toHaveCount(1, { timeout: 30_000 });
        // The project is still of the second game: the reload came within the second its settings take to be saved
        await expect(page.getByPlaceholder(/1x Gengar/)).toBeVisible();
        await expect.poll(async () => (await storedProject(page)).activeTcg).toBe('pokemon');
        expect((await storedCards(page))[0]).toMatchObject({ name: 'Gengar', game: 'pokemon', source: 'tcgdex' });
    });

    test('a card of the first game says its game and its catalogue too', async ({ page }) => {
        await openApp(page);
        await page.getByPlaceholder(/1x Sol Ring/).fill('1 Llanowar Elves');
        await page.getByRole('button', { name: 'Fetch Cards' }).click();
        await expect(cardOverlays(page)).toHaveCount(1, { timeout: 30_000 });
        await expect.poll(async () => (await storedCards(page))[0]).toMatchObject({ name: 'Llanowar Elves', game: 'mtg', source: 'scryfall' });
    });

    test('a list pasted while the catalogue cannot be reached stays in the box, which says why, for either game', async ({ page }) => {
        await page.route('https://api.scryfall.com/**', (route) => route.abort('failed'));
        await page.route('https://api.tcgdex.net/**', (route) => route.abort('failed'));
        await openApp(page);

        await page.getByPlaceholder(/1x Sol Ring/).fill('1 Sol Ring');
        await page.getByRole('button', { name: 'Fetch Cards' }).click();
        const why = page.getByRole('alert');
        await expect(why).toContainText('Could not reach Scryfall. Check your connection.', { timeout: 30_000 });
        await expect(page.getByLabel('Decklist', { exact: true })).toHaveValue('1 Sol Ring');

        await chooseSecondGame(page);
        await page.getByPlaceholder(/1x Gengar/).fill('1 Gengar');
        await page.getByRole('button', { name: 'Fetch Cards' }).click();
        await expect(why).toContainText('Could not reach TCGdex. Check your connection.', { timeout: 30_000 });
        await expect(page.getByLabel('Decklist', { exact: true })).toHaveValue('1 Gengar');
        expect(await storedCards(page)).toEqual([]);
    });

    test('a card search that cannot reach the catalogue says so, instead of finding no cards', async ({ page }) => {
        await openApp(page);
        await page.getByPlaceholder(/1x Sol Ring/).fill('1 Llanowar Elves');
        await page.getByRole('button', { name: 'Fetch Cards' }).click();
        await expect(cardOverlays(page)).toHaveCount(1, { timeout: 30_000 });

        await cardOverlays(page).first().click();
        await expect(page.getByText('Select Artwork for').first()).toBeVisible({ timeout: 10_000 });
        await page.getByRole('button', { name: 'Search for a different card...' }).click();

        // From here on the catalogue's searches fail
        await page.route('https://api.scryfall.com/cards/search**', (route) => route.abort('failed'));
        await searchField(page).fill('Mountain');
        await page.keyboard.press('Enter');

        await expect(searchWindow(page).getByText('Could not reach Scryfall. Check your connection.')).toBeVisible({ timeout: 30_000 });
        await expect(searchWindow(page).getByText('No cards found.')).toBeHidden();
    });

    test('changing the game leaves the cards already on the sheet what they were', async ({ page }) => {
        await openApp(page);
        await page.getByPlaceholder(/1x Sol Ring/).fill('1 Llanowar Elves');
        await page.getByRole('button', { name: 'Fetch Cards' }).click();
        await expect(cardOverlays(page)).toHaveCount(1, { timeout: 30_000 });

        await chooseSecondGame(page);
        await page.getByPlaceholder(/1x Gengar/).fill('1 Gengar');
        await page.getByRole('button', { name: 'Fetch Cards' }).click();
        await expect(cardOverlays(page)).toHaveCount(2, { timeout: 30_000 });

        await expect.poll(async () => (await storedCards(page)).map((card) => [card.name, card.game, card.source])).toEqual([
            ['Llanowar Elves', 'mtg', 'scryfall'],
            ['Gengar', 'pokemon', 'tcgdex'],
        ]);
        // The card size is the same for both games, so nothing about it is changed
        await expect.poll(async () => await storedProject(page)).toMatchObject({ activeTcg: 'pokemon', cardSizePreset: 'standard' });
    });
});
