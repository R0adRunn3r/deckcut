import type { Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { test, expect } from './fixtures';
import { openApp } from './test-helpers';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures');

type StoredCard = { name: string; order: number; game?: string; source?: string; imageId?: string; linkedFrontId?: string; isUserUpload?: boolean };

/** The cards as the app's database holds them, in sheet order (fronts only) */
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

/** The open project's stored settings */
async function storedSettings(page: Page): Promise<{ activeTcg?: string; pictureSourceByGame?: Record<string, string> }> {
    return page.evaluate(() => new Promise((resolve, reject) => {
        const open = indexedDB.open('DeckcutDB');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            const all = open.result.transaction('projects').objectStore('projects').getAll();
            all.onerror = () => reject(all.error);
            all.onsuccess = () => {
                open.result.close();
                resolve(((all.result[0] as { settings?: object } | undefined)?.settings ?? {}) as never);
            };
        };
    }));
}

const gameButton = (page: Page) => page.getByRole('combobox', { name: 'Game' });
const cardOverlays = (page: Page) => page.locator('[data-dnd-sortable-item]');
const sourceButton = (page: Page) => page.getByRole('button', { name: /^Pictures from .+\. Change source$/ });

test.describe('The game list', () => {
    test('is chosen from with the mouse: the own game first, the games with cards to search under their heading', async ({ page }) => {
        await openApp(page);
        await expect(gameButton(page)).toHaveText('Magic: The Gathering');
        await expect(gameButton(page)).toHaveAttribute('aria-expanded', 'false');

        await gameButton(page).click();
        const list = page.getByRole('listbox', { name: 'Game' });
        await expect(list).toBeVisible();
        const options = list.getByRole('option');
        await expect(options.first()).toContainText('My own game');
        await expect(options.first()).toContainText('Built from your own pictures');
        // By name, whatever games there are; the two every version has among them
        const searchable = (await list.getByRole('group', { name: 'Card search' }).getByRole('option').locator('span.block').allTextContents());
        expect(searchable).toEqual([...searchable].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })));
        expect(searchable).toEqual(expect.arrayContaining(['Magic: The Gathering', 'Pokémon']));
        await expect(list.getByRole('option', { name: /Magic: The Gathering/ })).toHaveAttribute('aria-selected', 'true');

        await list.getByRole('option', { name: /Pokémon/ }).click();
        await expect(list).toBeHidden();
        await expect(gameButton(page)).toHaveText('Pokémon');
        await expect(gameButton(page)).toBeFocused();
        // Everything below follows the game: its placeholder, its one source as a link, no tokens, no list links
        await expect(page.getByPlaceholder(/1x Gengar/)).toBeVisible();
        await expect(page.getByRole('link', { name: 'Pictures from TCGdex, opens its site' })).toBeVisible();
        await expect(page.getByRole('button', { name: /Add Associated Tokens/ })).toHaveCount(0);
        await expect.poll(async () => (await storedSettings(page)).activeTcg).toBe('pokemon');

        // A click outside closes the list and changes nothing
        await gameButton(page).click();
        await expect(list).toBeVisible();
        await page.getByRole('heading', { name: 'Add Cards' }).click();
        await expect(list).toBeHidden();
        await expect(gameButton(page)).toHaveText('Pokémon');
    });

    test('is chosen from with the keyboard, and gives the focus back to its button', async ({ page }) => {
        await openApp(page);
        await gameButton(page).focus();

        // The arrows open it on the game in use, which is the button's active option
        await page.keyboard.press('ArrowDown');
        const list = page.getByRole('listbox', { name: 'Game' });
        await expect(list).toBeVisible();
        const active = async () => page.evaluate(() => {
            const id = document.activeElement?.getAttribute('aria-activedescendant');
            return id ? document.getElementById(id)?.textContent : null;
        });
        expect(await active()).toBe('Magic: The Gathering');
        // Whatever games there are, the arrow goes to the one before
        const games = await list.getByRole('option').allTextContents();
        expect(games[0]).toBe('My own gameBuilt from your own pictures');
        const inUse = games.indexOf('Magic: The Gathering');
        await page.keyboard.press('ArrowUp');
        expect(await active()).toBe(games[inUse - 1]);

        // Escape closes it, changing nothing
        await page.keyboard.press('Escape');
        await expect(list).toBeHidden();
        await expect(gameButton(page)).toBeFocused();
        await expect(gameButton(page)).toHaveText('Magic: The Gathering');

        // The arrows and Enter choose another game; End goes to the last one, unless the list has a field to find a game in
        await page.keyboard.press('Enter');
        await expect(list).toBeVisible();
        const second = games.indexOf('Pokémon');
        for (let i = inUse; i < second; i++) await page.keyboard.press('ArrowDown');
        expect(await active()).toBe('Pokémon');
        if (await page.getByRole('combobox', { name: 'Find a game' }).count() === 0) {
            await page.keyboard.press('End');
            expect(await active()).toBe(games[games.length - 1]);
            for (let i = games.length - 1; i > second; i--) await page.keyboard.press('ArrowUp');
        }
        await page.keyboard.press('Enter');
        await expect(list).toBeHidden();
        await expect(gameButton(page)).toHaveText('Pokémon');
        await expect(gameButton(page)).toBeFocused();

        // Typing the start of a name finds it
        await page.keyboard.type('ma');
        await expect(list).toBeVisible();
        expect(await active()).toBe('Magic: The Gathering');
        await page.keyboard.press('Enter');
        await expect(gameButton(page)).toHaveText('Magic: The Gathering');
        await expect(page.getByPlaceholder(/1x Sol Ring/)).toBeVisible();
    });
});

test.describe('My own game', () => {
    test('from the pictures to the PDF: no card search anywhere, the pictures become the cards', async ({ page }) => {
        test.setTimeout(120_000);
        await openApp(page);
        await gameButton(page).click();
        await page.getByRole('option', { name: /My own game/ }).click();

        // No list box and no card search; uploading is the primary action
        await expect(page.getByText(/Your own game has no card search/)).toBeVisible();
        await expect(page.getByLabel('Decklist', { exact: true })).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Fetch Cards' })).toHaveCount(0);
        await expect(page.getByRole('button', { name: /Advanced Search/ })).toHaveCount(0);
        await expect(page.getByText('Pictures:')).toHaveCount(0);
        await expect(page.getByText('Usual for this game')).toHaveCount(0);
        await expect(page.getByText('Upload your pictures on the left, or drop them here, to get started')).toBeVisible();

        // Nothing searches for cards from here on (the shared card backs may still be listed)
        const catalogueRequests: string[] = [];
        page.on('request', (request) => {
            if (/api\.scryfall\.com|api\.tcgdex\.net|\/api\/scryfall|\/api\/mpcfill\/(batch-search|ids|details)/.test(request.url())) catalogueRequests.push(request.url());
        });

        await page.locator('input#upload-images-unified').setInputFiles([path.join(fixtures, 'harbor-watch.png'), path.join(fixtures, 'rising-tide-bleed.jpg')]);
        await expect(cardOverlays(page)).toHaveCount(2, { timeout: 30_000 });
        await expect.poll(async () => (await storedCards(page)).map((card) => card.game)).toEqual(['own-game', 'own-game']);

        // The art window of such a card offers the person's own pictures, and no search
        await cardOverlays(page).first().click();
        await expect(page.getByText('Select Artwork for').first()).toBeVisible({ timeout: 10_000 });
        await expect(page.getByRole('button', { name: 'Search for a different card...' })).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(page.getByText('Select Artwork for')).toHaveCount(0);

        // Both pictures drawn, then the PDF (Playwright keeps the download in its own folder)
        await expect(page.locator('[data-dnd-sortable-item] .animate-spin')).toHaveCount(0, { timeout: 60_000 });
        const exportButton = page.locator('button').filter({ hasText: 'Export to PDF' }).first();
        await expect(exportButton).toBeEnabled({ timeout: 10_000 });
        const download = page.waitForEvent('download', { timeout: 60_000 });
        await exportButton.click();
        const file = await (await download).path();
        const pdf = await PDFDocument.load(fs.readFileSync(file!));
        expect(pdf.getPageCount()).toBe(1);

        expect(catalogueRequests).toEqual([]);
    });
});

test.describe('The picture source', () => {
    test('is chosen beside the heading, and a list is fetched from each', async ({ page }) => {
        test.setTimeout(150_000);
        await openApp(page);
        await expect(sourceButton(page)).toHaveAccessibleName('Pictures from Scryfall. Change source');

        // The catalogue first
        await page.getByPlaceholder(/1x Sol Ring/).fill('1 Forest');
        await page.getByRole('button', { name: 'Fetch Cards' }).click();
        await expect(cardOverlays(page)).toHaveCount(1, { timeout: 30_000 });
        await expect.poll(async () => (await storedCards(page))[0]?.source, { timeout: 30_000 }).toBe('scryfall');

        // Then the community source, chosen in the menu
        await sourceButton(page).click();
        const menu = page.getByRole('group', { name: 'Where the pictures come from' });
        await expect(menu).toBeVisible();
        await expect(menu.getByRole('radio', { name: 'Scryfall' })).toBeChecked();
        await expect(menu.getByRole('link', { name: 'mpcfill.com' })).toHaveAttribute('href', 'https://mpcfill.com');
        await menu.getByText('MPC Autofill', { exact: true }).click();
        await expect(menu).toBeHidden();
        await expect(sourceButton(page)).toHaveAccessibleName('Pictures from MPC Autofill. Change source');
        await expect(sourceButton(page)).toBeFocused();
        await expect.poll(async () => (await storedSettings(page)).pictureSourceByGame?.mtg).toBe('mpc');

        await page.getByPlaceholder(/1x Sol Ring/).fill('1 Island');
        await page.getByRole('button', { name: 'Fetch Cards' }).click();
        await expect(cardOverlays(page)).toHaveCount(2, { timeout: 60_000 });
        await expect.poll(async () => (await storedCards(page))[1]?.source, { timeout: 60_000 }).toBe('mpc');

        // And back with the keyboard: arrows choose, Escape closes
        await sourceButton(page).press('Enter');
        await expect(menu).toBeVisible();
        await expect(menu.getByRole('radio', { name: 'MPC Autofill' })).toBeFocused();
        await page.keyboard.press('ArrowUp');
        await expect(menu.getByRole('radio', { name: 'Scryfall' })).toBeChecked();
        await page.keyboard.press('Escape');
        await expect(menu).toBeHidden();
        await expect(sourceButton(page)).toHaveAccessibleName('Pictures from Scryfall. Change source');
    });

    test('a project opened again keeps its game, and the source it chose for each game', async ({ page }) => {
        await openApp(page);
        await sourceButton(page).click();
        await page.getByRole('group', { name: 'Where the pictures come from' }).getByText('MPC Autofill', { exact: true }).click();
        await gameButton(page).click();
        await page.getByRole('option', { name: /Pokémon/ }).click();
        await expect.poll(async () => await storedSettings(page)).toMatchObject({ activeTcg: 'pokemon', pictureSourceByGame: { mtg: 'mpc' } });

        await page.reload();
        await expect(gameButton(page)).toHaveText('Pokémon', { timeout: 30_000 });
        await expect(page.getByRole('link', { name: 'Pictures from TCGdex, opens its site' })).toBeVisible();

        // Back to the first game: its source is the one it chose
        await gameButton(page).click();
        await page.getByRole('option', { name: /Magic: The Gathering/ }).click();
        await expect(sourceButton(page)).toHaveAccessibleName('Pictures from MPC Autofill. Change source');
    });
});
