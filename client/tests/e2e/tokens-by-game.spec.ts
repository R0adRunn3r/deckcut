import * as path from 'path';
import { fileURLToPath } from 'url';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { openApp } from './test-helpers';

/**
 * Tokens belong to a card's own game: only a game that has tokens is asked
 * about them, only about its own cards, and the control that adds them is
 * there for the project's game and for the games of its cards.
 */

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');

type StoredCard = { name: string; order: number; game?: string; source?: string; isToken?: boolean; lookupError?: string; linkedFrontId?: string };

/** The fronts the app's database holds, in sheet order */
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
const tokensButton = (page: Page) => page.getByRole('button', { name: 'Add Associated Tokens' });

/** Choose a game in the game control (a list that opens) */
async function chooseGame(page: Page, name: RegExp, listPlaceholder?: RegExp) {
    await page.getByLabel('Game', { exact: true }).click();
    await page.getByRole('option', { name }).click();
    if (listPlaceholder) await expect(page.getByPlaceholder(listPlaceholder)).toBeVisible();
}

/** Every request to a catalogue from now on */
function watchCatalogues(page: Page): string[] {
    const asked: string[] = [];
    page.on('request', (request) => {
        const url = request.url();
        if (request.method() !== 'OPTIONS' && /^https:\/\/api\.(scryfall\.com|tcgdex\.net)\//.test(url)) asked.push(url);
    });
    return asked;
}

test.describe('Tokens and the game of the cards', () => {
    test('an own-game picture named like a real card: no catalogue is asked, no tokens are offered, no card is added', async ({ page }) => {
        await openApp(page);
        await chooseGame(page, /My own game/);
        const asked = watchCatalogues(page);

        // A picture whose file name is the name of a card that makes tokens in another game
        await page.locator('input#upload-images-unified').setInputFiles({
            name: 'Krenko, Mob Boss.png',
            mimeType: 'image/png',
            buffer: (await import('fs')).readFileSync(path.join(fixtures, 'harbor-watch.png')),
        });
        await expect(cardOverlays(page)).toHaveCount(1, { timeout: 30_000 });
        await expect.poll(async () => (await storedCards(page))[0]).toMatchObject({ game: 'own-game', source: 'upload-library' });

        await expect(tokensButton(page)).toHaveCount(0);
        // Time for anything that would look the name up in the background
        await page.waitForTimeout(4000);
        expect(asked).toEqual([]);
        const cards = await storedCards(page);
        expect(cards).toHaveLength(1);
        expect(cards[0].lookupError).toBeUndefined();
    });

    test('a second-game project offers no tokens for its own cards', async ({ page }) => {
        await openApp(page);
        await chooseGame(page, /Pokémon/, /1x Gengar/);
        await page.getByPlaceholder(/1x Gengar/).fill('1 Gengar');
        await page.getByRole('button', { name: 'Fetch Cards' }).click();
        await expect(cardOverlays(page)).toHaveCount(1, { timeout: 30_000 });
        await expect.poll(async () => (await storedCards(page))[0]).toMatchObject({ name: 'Gengar', game: 'pokemon' });
        await expect(tokensButton(page)).toHaveCount(0);
    });

    test('a first-game card keeps its tokens in a project of another game, and they are cards of its game', async ({ page }) => {
        await openApp(page);
        await page.getByPlaceholder(/1x Sol Ring/).fill('1 Krenko, Mob Boss');
        await page.getByRole('button', { name: 'Fetch Cards' }).click();
        await expect(cardOverlays(page)).toHaveCount(1, { timeout: 30_000 });
        await expect(tokensButton(page)).toBeEnabled({ timeout: 30_000 });

        // The project becomes one of a game without tokens: the control stays, for this card
        await chooseGame(page, /Pokémon/, /1x Gengar/);
        await expect(tokensButton(page)).toBeEnabled({ timeout: 10_000 });
        const secondGameAsked: string[] = [];
        page.on('request', (request) => {
            if (request.url().startsWith('https://api.tcgdex.net/') && request.method() !== 'OPTIONS') secondGameAsked.push(request.url());
        });

        // The button adds tokens only while the setting that allows token imports is on
        await page.getByRole('checkbox', { name: 'Auto-Import Associated Tokens' }).check();
        await tokensButton(page).click();
        await expect(cardOverlays(page)).toHaveCount(2, { timeout: 30_000 });
        await expect.poll(async () => (await storedCards(page)).map((card) => [card.name, card.game, card.source, !!card.lookupError]), { timeout: 30_000 }).toEqual([
            ['Krenko, Mob Boss', 'mtg', 'scryfall', false],
            ['Goblin', 'mtg', 'scryfall', false],
        ]);
        // The token was not looked for in the project's game
        expect(secondGameAsked).toEqual([]);
    });
});
