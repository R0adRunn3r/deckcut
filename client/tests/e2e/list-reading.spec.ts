import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { openApp, storedFronts, waitForCardCount } from './test-helpers';

/** A deck of a list site, in the form its server answers in */
const deck = {
    id: 123456, name: 'A deck', categories: [],
    cards: [
        { quantity: 1, categories: ['Commander'], card: { id: 1, uid: 'a', artist: '', collectorNumber: '263', edition: { editioncode: 'c21', editionname: '' }, oracleCard: { id: 1, name: 'Sol Ring', types: ['Artifact'] } } },
        { quantity: 2, categories: ['Sideboard'], card: { id: 2, uid: 'b', artist: '', collectorNumber: '277', edition: { editioncode: 'm20', editionname: '' }, oracleCard: { id: 2, name: 'Forest', types: ['Land'] } } },
    ],
};

const listBox = (page: Page) => page.getByLabel('Decklist', { exact: true });

async function paste(page: Page, text: string) {
    await listBox(page).fill(text);
    await page.getByRole('button', { name: 'Fetch Cards' }).click();
}

test.describe('Reading a pasted list', () => {
    test.beforeEach(async ({ page, browserName }) => {
        test.skip(browserName === 'webkit', 'WebKit is flaky in this environment');
        await openApp(page);
    });

    test('a list keeps its sections, and the box is emptied when every line was read', async ({ page }) => {
        await paste(page, 'Commander\n1 Sol Ring (C21) 263\n\nSideboard\n2 Forest');
        await waitForCardCount(page, 3);
        await expect(listBox(page)).toHaveValue('');
        const fronts = await storedFronts(page) as { name: string; category?: string; set?: string; number?: string }[];
        expect(fronts.map(({ name, category }) => [name, category])).toEqual([['Sol Ring', 'Commander'], ['Forest', 'Sideboard'], ['Forest', 'Sideboard']]);
        expect(fronts[0]).toMatchObject({ set: 'c21', number: '263' });
    });

    test('the link of a list pasted in the box is that list', async ({ page }) => {
        await page.route('**/api/archidekt/decks/123456', (route) => route.fulfill({ json: deck }));
        await paste(page, 'https://archidekt.com/decks/123456/a-deck');
        await waitForCardCount(page, 3);
        await expect(listBox(page)).toHaveValue('');
        const fronts = await storedFronts(page) as { name: string; category?: string }[];
        expect(fronts.map(({ name, category }) => [name, category])).toEqual([['Sol Ring', 'Commander'], ['Forest', 'Sideboard'], ['Forest', 'Sideboard']]);
    });

    test('a link nobody can read makes no card: the reason is under the box, and the link stays in it', async ({ page }) => {
        const link = 'https://example.org/decks/1';
        await paste(page, link);
        const reason = page.getByRole('alert').filter({ hasText: 'read from this link' });
        await expect(reason).toBeVisible();
        await expect(listBox(page)).toHaveValue(link);
        expect(await storedFronts(page)).toEqual([]);

        // It goes as soon as the text changes, and the box works as before
        await listBox(page).fill('1 Sol Ring');
        await expect(reason).toHaveCount(0);
        await page.getByRole('button', { name: 'Fetch Cards' }).click();
        await waitForCardCount(page, 1);
    });

    test('a list as the second game exports it: its headings are no cards, and each card is the printing its set and number say', async ({ page }) => {
        await page.getByRole('combobox', { name: 'Game' }).click();
        await page.getByRole('option', { name: /Pokémon/ }).click();
        await expect(page.getByPlaceholder(/1x Gengar/)).toBeVisible();

        await paste(page, "Pokémon: 2\n2 Charmander MEW 4\n1 Luxray GL 009\n\nTrainer: 1\n1 Professor's Research SVI 189\n\nTotal Cards: 4");
        await waitForCardCount(page, 4);
        await expect.poll(async () => (await storedFronts(page)).map(({ name, set, number }) => `${name} ${set} ${number}`), { timeout: 30_000 })
            .toEqual(['Charmander sv03.5 004', 'Charmander sv03.5 004', 'Luxray GL pl2 9', "Professor's Research sv01 189"]);
    });
});
