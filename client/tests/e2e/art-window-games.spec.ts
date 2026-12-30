import * as path from 'path';
import { fileURLToPath } from 'url';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { openApp, searchField, searchWindow } from './test-helpers';

/**
 * The art window works by the game of the card it is opened for, whatever the
 * project's game: the card's own catalogue is searched, only its game's picture
 * sources are offered and asked, and a picture chosen leaves the card its game.
 */

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');

type StoredCard = {
    uuid: string;
    name: string;
    order: number;
    game?: string;
    source?: string;
    imageId?: string;
    set?: string;
    number?: string;
    ref?: string;
    isUserUpload?: boolean;
    linkedFrontId?: string;
    linkedBackId?: string;
    usesDefaultCardback?: boolean;
};

/** Every card as the app's database holds it */
async function allStoredCards(page: Page): Promise<StoredCard[]> {
    return page.evaluate(() => new Promise<StoredCard[]>((resolve, reject) => {
        const open = indexedDB.open('DeckcutDB');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            const all = open.result.transaction('cards').objectStore('cards').getAll();
            all.onerror = () => reject(all.error);
            all.onsuccess = () => {
                open.result.close();
                resolve(all.result as StoredCard[]);
            };
        };
    }));
}

/** The fronts, in sheet order */
async function fronts(page: Page): Promise<StoredCard[]> {
    return (await allStoredCards(page)).filter((card) => !card.linkedFrontId).sort((a, b) => a.order - b.order);
}

/** The back of a front, as stored */
async function backOf(page: Page, front: StoredCard): Promise<StoredCard | undefined> {
    return (await allStoredCards(page)).find((card) => card.linkedFrontId === front.uuid);
}

const cardOverlays = (page: Page) => page.locator('[data-dnd-sortable-item]');

/** Choose a game in the game control (a list that opens) */
async function chooseGame(page: Page, name: RegExp, listPlaceholder?: RegExp) {
    await page.getByLabel('Game', { exact: true }).click();
    await page.getByRole('option', { name }).click();
    if (listPlaceholder) await expect(page.getByPlaceholder(listPlaceholder)).toBeVisible();
}

/** What the page asks the catalogues and the community source from now on */
function watchRequests(page: Page) {
    const asked = { firstGame: [] as string[], secondGame: [] as string[], community: [] as string[] };
    page.on('request', (request) => {
        const url = request.url();
        if (request.method() === 'OPTIONS') return;
        if (url.startsWith('https://api.scryfall.com/')) asked.firstGame.push(url);
        if (url.startsWith('https://api.tcgdex.net/')) asked.secondGame.push(url);
        if (/\/api\/mpcfill\/(ids|details|batch-search)/.test(url)) asked.community.push(url);
    });
    return {
        asked,
        forget: () => { asked.firstGame.length = 0; asked.secondGame.length = 0; asked.community.length = 0; },
    };
}

/** A project with one card of the first game and one of the second, the project being of the second game */
async function mixedProject(page: Page) {
    await openApp(page);
    await page.getByPlaceholder(/1x Sol Ring/).fill('1 Llanowar Elves');
    await page.getByRole('button', { name: 'Fetch Cards' }).click();
    await expect(cardOverlays(page)).toHaveCount(1, { timeout: 30_000 });

    await chooseGame(page, /Pokémon/, /1x Gengar/);
    await page.getByPlaceholder(/1x Gengar/).fill('1 Gengar');
    await page.getByRole('button', { name: 'Fetch Cards' }).click();
    await expect(cardOverlays(page)).toHaveCount(2, { timeout: 30_000 });
    await expect.poll(async () => (await fronts(page)).map((card) => [card.name, card.game])).toEqual([['Llanowar Elves', 'mtg'], ['Gengar', 'pokemon']]);
}

const artWindow = (page: Page) => page.locator('body > div').filter({ has: page.getByRole('heading', { name: /Select Artwork for/ }) }).last();
/** The tiles of the window's visible tab */
const tiles = (page: Page) => artWindow(page).getByTestId('artwork-card').filter({ visible: true });

test.describe('The art window and the card\'s own game', () => {
    test('a card of the first game in a project of the second: its own catalogue and sources, and a pick leaves it its game', async ({ page }) => {
        await mixedProject(page);
        const before = (await fronts(page))[0];
        const requests = watchRequests(page);

        await cardOverlays(page).first().click();
        await expect(page.getByRole('heading', { name: 'Select Artwork for Llanowar Elves' })).toBeVisible({ timeout: 10_000 });

        // The places to look are the first game's own, by their names
        await expect(artWindow(page).getByRole('button', { name: 'Scryfall', exact: true }).filter({ visible: true })).toHaveCount(1);
        await expect(artWindow(page).getByRole('button', { name: 'MPC Autofill', exact: true }).filter({ visible: true })).toHaveCount(1);
        await expect(artWindow(page).getByRole('button', { name: 'TCGdex', exact: true })).toHaveCount(0);

        // Its printings are the first game's, and one of them is the card's own (ringed)
        await expect(tiles(page).first()).toBeVisible({ timeout: 30_000 });
        await expect(tiles(page).filter({ has: page.locator('.ring-green-500') })).toHaveCount(1);
        expect(await tiles(page).count()).toBeGreaterThan(1);

        // Another printing is chosen: the card keeps its game and takes that printing's set and number
        await tiles(page).nth(1).click();
        await expect.poll(async () => (await fronts(page))[0].imageId, { timeout: 30_000 }).not.toBe(before.imageId);
        const picked = (await fronts(page))[0];
        expect(picked).toMatchObject({ name: 'Llanowar Elves', game: 'mtg', source: 'scryfall' });
        expect(picked.imageId).toMatch(/^https:\/\/cards\.scryfall\.io\//);
        expect(picked.set).toBeTruthy();
        expect(picked.number).toBeTruthy();
        expect(`${picked.set}/${picked.number}`).not.toBe(`${before.set}/${before.number}`);
        // The picture is the printing's: its address holds... the catalogue says so when asked for that set and number
        const print = await page.evaluate(async ({ set, number }) => {
            const response = await fetch(`https://api.scryfall.com/cards/${set}/${number}`);
            const body = await response.json() as { name: string; image_uris?: { png: string } };
            return { name: body.name, picture: body.image_uris?.png.split('?')[0] };
        }, { set: picked.set!, number: picked.number! });
        expect(print).toEqual({ name: 'Llanowar Elves', picture: picked.imageId });
        // Its back is still the project's card back
        expect(await backOf(page, picked)).toMatchObject({ usesDefaultCardback: true });

        // "Search for a different card" searches the card's own catalogue
        requests.forget();
        await page.getByRole('button', { name: 'Search for a different card...' }).click();
        await searchField(page).fill('Lightning Bolt');
        await page.keyboard.press('Enter');
        const results = searchWindow(page).getByTestId('artwork-card');
        await expect(results.first()).toBeVisible({ timeout: 30_000 });
        await results.first().click();
        await expect(searchField(page)).toBeHidden({ timeout: 10_000 });
        await expect(page.getByRole('heading', { name: 'Select Artwork for Lightning Bolt' })).toBeVisible({ timeout: 10_000 });
        await expect.poll(async () => (await fronts(page))[0].name, { timeout: 30_000 }).toBe('Lightning Bolt');

        const replaced = (await fronts(page))[0];
        expect(replaced).toMatchObject({ name: 'Lightning Bolt', game: 'mtg', source: 'scryfall' });
        expect(replaced.imageId).toMatch(/^https:\/\/cards\.scryfall\.io\//);
        expect(replaced.set).toBeTruthy();
        expect(replaced.number).toBeTruthy();
        expect(await backOf(page, replaced)).toMatchObject({ usesDefaultCardback: true });
        // The other card and the project are what they were
        expect((await fronts(page))[1]).toMatchObject({ name: 'Gengar', game: 'pokemon', source: 'tcgdex' });

        // Nothing of all this was asked of the project's (second) game
        expect(requests.asked.firstGame.length).toBeGreaterThan(0);
        expect(requests.asked.secondGame).toEqual([]);
    });

    test('a card of the second game in a project of the first: its own catalogue, no other game\'s source, and a pick writes its set and number', async ({ page }) => {
        await mixedProject(page);
        // The project becomes one of the first game: the card stays what it is
        await chooseGame(page, /Magic/, /1x Sol Ring/);
        await expect.poll(async () => (await fronts(page)).map((card) => card.game)).toEqual(['mtg', 'pokemon']);
        const before = (await fronts(page))[1];
        expect(before).toMatchObject({ name: 'Gengar', game: 'pokemon', source: 'tcgdex' });
        const requests = watchRequests(page);

        await cardOverlays(page).nth(1).click();
        await expect(page.getByRole('heading', { name: 'Select Artwork for Gengar' })).toBeVisible({ timeout: 10_000 });

        // One place to look, the second game's; nothing of the first game is offered
        await expect(artWindow(page).getByRole('button', { name: 'TCGdex', exact: true }).filter({ visible: true })).toHaveCount(1);
        await expect(artWindow(page).getByRole('button', { name: 'Scryfall', exact: true })).toHaveCount(0);
        await expect(artWindow(page).getByRole('button', { name: 'MPC Autofill', exact: true })).toHaveCount(0);

        await expect(tiles(page).first()).toBeVisible({ timeout: 30_000 });
        await expect(tiles(page).filter({ has: page.locator('.ring-green-500') })).toHaveCount(1);
        expect(await tiles(page).count()).toBeGreaterThan(1);

        // Another picture is chosen: the card is still the second game's, with the picture's own set, number and reference
        await tiles(page).nth(1).click();
        await expect.poll(async () => (await fronts(page))[1].imageId, { timeout: 30_000 }).not.toBe(before.imageId);
        const picked = (await fronts(page))[1];
        expect(picked).toMatchObject({ game: 'pokemon', source: 'tcgdex' });
        expect(picked.imageId).toMatch(/^https:\/\/assets\.tcgdex\.net\/.+\/high\.webp$/);
        expect(picked.ref).toBe(`${picked.set}-${picked.number}`);
        expect(picked.ref).not.toBe(`${before.set}-${before.number}`);
        // The picture's address is the one the catalogue gives for that reference
        const print = await page.evaluate(async (ref) => {
            const response = await fetch(`https://api.tcgdex.net/v2/en/cards/${ref}`);
            const body = await response.json() as { name: string; image?: string };
            return { name: body.name, picture: `${body.image}/high.webp` };
        }, picked.ref!);
        expect(print).toEqual({ name: picked.name, picture: picked.imageId });
        expect(await backOf(page, picked)).toMatchObject({ usesDefaultCardback: true });

        // "Search for a different card" searches the second game's catalogue, by the card's game
        await page.getByRole('button', { name: 'Search for a different card...' }).click();
        await searchField(page).fill('Mewtwo');
        await page.keyboard.press('Enter');
        const results = searchWindow(page).getByTestId('artwork-card');
        await expect(results.first()).toBeVisible({ timeout: 30_000 });
        // The search's own hint and controls are the second game's
        await expect(searchWindow(page).getByRole('button', { name: 'Fuzzy' })).toBeVisible();
        await results.first().click();
        await expect(searchField(page)).toBeHidden({ timeout: 10_000 });
        await expect.poll(async () => (await fronts(page))[1].name, { timeout: 30_000 }).toContain('Mewtwo');

        const replaced = (await fronts(page))[1];
        expect(replaced).toMatchObject({ game: 'pokemon', source: 'tcgdex' });
        expect(replaced.imageId).toMatch(/^https:\/\/assets\.tcgdex\.net\/.+\/high\.webp$/);
        expect(replaced.ref).toBe(`${replaced.set}-${replaced.number}`);
        expect(await backOf(page, replaced)).toMatchObject({ usesDefaultCardback: true });
        expect((await fronts(page))[0]).toMatchObject({ name: 'Llanowar Elves', game: 'mtg', source: 'scryfall' });

        // The first game's catalogue and its community source were asked nothing for this card
        expect(requests.asked.secondGame.length).toBeGreaterThan(0);
        // (the card next to it is of the first game: its own list is made ready, by its own name)
        expect(requests.asked.firstGame.filter((url) => !new URL(url).searchParams.get('q')?.includes('Llanowar Elves'))).toEqual([]);
        expect(requests.asked.community).toEqual([]);
    });

    test('the empty search of the second game names no other game\'s catalogue', async ({ page }) => {
        await mixedProject(page);
        await cardOverlays(page).nth(1).click();
        await expect(page.getByRole('heading', { name: 'Select Artwork for Gengar' })).toBeVisible({ timeout: 10_000 });
        await page.getByRole('button', { name: 'Search for a different card...' }).click();
        await expect(searchField(page)).toBeVisible({ timeout: 10_000 });
        await expect(searchWindow(page).getByText('Search for a card to preview.')).toBeVisible();
        await expect(searchWindow(page).getByText(/Scryfall/)).toHaveCount(0);
    });

    test('moving to another card never shows the card before\'s pictures under the new card\'s name', async ({ page }) => {
        await openApp(page);
        await page.getByPlaceholder(/1x Sol Ring/).fill('1 Llanowar Elves\n1 Lightning Bolt');
        await page.getByRole('button', { name: 'Fetch Cards' }).click();
        await expect(cardOverlays(page)).toHaveCount(2, { timeout: 30_000 });
        await expect.poll(async () => (await fronts(page)).every((card) => !!card.imageId), { timeout: 30_000 }).toBe(true);
        const [elves, bolt] = await fronts(page);

        // The second card's printings take their time, as on a slow connection
        let asked = false;
        let answered = false;
        await page.route(
            (url) => url.hostname === 'api.scryfall.com' && url.pathname === '/cards/search'
                && /Lightning Bolt/.test(url.searchParams.get('q') ?? '') && /unique:prints/.test(url.searchParams.get('q') ?? ''),
            async (route) => {
                asked = true;
                await new Promise((resolve) => setTimeout(resolve, 4000));
                await route.fallback();
                answered = true;
            },
        );

        await cardOverlays(page).first().click();
        await expect(page.getByRole('heading', { name: 'Select Artwork for Llanowar Elves' })).toBeVisible({ timeout: 10_000 });
        await expect(tiles(page).filter({ has: page.locator('.ring-green-500') })).toHaveCount(1, { timeout: 30_000 });
        const picturesOfFirst = await tiles(page).count();
        expect(picturesOfFirst).toBeGreaterThan(1);

        // On to the next card with the keyboard
        await page.keyboard.press('Control+ArrowRight');
        await expect(page.getByRole('heading', { name: 'Select Artwork for Lightning Bolt' })).toBeVisible({ timeout: 10_000 });
        await expect.poll(() => asked, { timeout: 10_000 }).toBe(true);
        // While its printings are on their way the window is the new card's alone: none of the first card's pictures
        expect(answered).toBe(false);
        await expect(tiles(page)).toHaveCount(0);
        await page.waitForTimeout(1000);
        expect(answered).toBe(false);
        await expect(tiles(page)).toHaveCount(0);
        expect((await fronts(page)).map((card) => [card.name, card.imageId])).toEqual([[elves.name, elves.imageId], [bolt.name, bolt.imageId]]);

        // Then its own, with the one it has ringed
        await expect.poll(() => answered, { timeout: 20_000 }).toBe(true);
        await expect(tiles(page).filter({ has: page.locator('.ring-green-500') })).toHaveCount(1, { timeout: 30_000 });

        // Back to the first: its pictures are still known, and shown at once
        await page.keyboard.press('Control+ArrowLeft');
        await expect(page.getByRole('heading', { name: 'Select Artwork for Llanowar Elves' })).toBeVisible({ timeout: 10_000 });
        await expect(tiles(page)).toHaveCount(picturesOfFirst, { timeout: 2000 });
    });

    test('a card of the own game: the person\'s pictures only, no catalogue and no source asked, in its own project and in another game\'s', async ({ page }) => {
        await openApp(page);
        await chooseGame(page, /My own game/);
        await page.locator('input#upload-images-unified').setInputFiles([path.join(fixtures, 'harbor-watch.png'), path.join(fixtures, 'rising-tide-bleed.jpg')]);
        await expect(cardOverlays(page)).toHaveCount(2, { timeout: 30_000 });
        await expect.poll(async () => (await fronts(page)).map((card) => [card.game, card.isUserUpload])).toEqual([['own-game', true], ['own-game', true]]);

        for (const projectGame of ['My own game', 'Magic: The Gathering'] as const) {
            if (projectGame !== 'My own game') {
                await chooseGame(page, /Magic/, /1x Sol Ring/);
                await expect.poll(async () => (await fronts(page)).map((card) => card.game)).toEqual(['own-game', 'own-game']);
            }
            // The page finishes what it does to new cards on its own before the window opens: an uploaded
            // picture's bleed is read from the picture when it is first prepared and kept on the card
            // (that can come seconds after the card), then a pass a second after the cards appear
            await expect.poll(
                async () => (await fronts(page)).every((card) => (card as { hasBuiltInBleed?: boolean }).hasBuiltInBleed !== undefined),
                { timeout: 60_000 },
            ).toBe(true);
            let stored = '';
            await expect.poll(async () => {
                const now = JSON.stringify(await allStoredCards(page));
                const same = now === stored;
                stored = now;
                return same;
            }, { intervals: [2000], timeout: 20_000 }).toBe(true);
            const requests = watchRequests(page);

            await cardOverlays(page).first().click();
            await expect(page.getByRole('heading', { name: /Select Artwork for/ })).toBeVisible({ timeout: 10_000 });
            // The person's own pictures of that name; nothing to search and no source to choose
            await expect(artWindow(page).getByTestId('upload-library-item').filter({ visible: true })).toHaveCount(1, { timeout: 30_000 });
            await expect(artWindow(page).getByRole('button', { name: 'Search for a different card...' })).toHaveCount(0);
            for (const source of ['Scryfall', 'MPC Autofill', 'TCGdex']) {
                await expect(artWindow(page).getByRole('button', { name: source, exact: true })).toHaveCount(0);
            }
            // The back: the card backs (the library's own, as for every card); still no catalogue and no source searched
            await artWindow(page).getByRole('button', { name: / Tab$/ }).filter({ visible: true }).nth(1).click();
            await expect(artWindow(page).getByText('Deckcut').first()).toBeVisible({ timeout: 10_000 });
            await page.waitForTimeout(1500);

            expect(requests.asked, `in a project of ${projectGame}`).toEqual({ firstGame: [], secondGame: [], community: [] });
            // Opening the window has written nothing on the cards
            expect(JSON.stringify(await allStoredCards(page))).toBe(stored);

            // Its picture chosen again: the card is still an upload of the own game, and nothing was asked
            await artWindow(page).getByRole('button', { name: / Tab$/ }).filter({ visible: true }).first().click();
            await artWindow(page).getByTestId('upload-library-item').filter({ visible: true }).first().click();
            await page.waitForTimeout(1000);
            expect((await fronts(page))[0]).toMatchObject({ game: 'own-game', isUserUpload: true, source: 'upload-library' });
            expect(requests.asked).toEqual({ firstGame: [], secondGame: [], community: [] });

            await page.keyboard.press('Escape');
            await expect(page.getByText('Select Artwork for')).toBeHidden({ timeout: 10_000 });
        }
    });
});
