import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { holdAnswer, openApp, searchField, searchWindow, storedFronts } from './test-helpers';

/**
 * What a choice made in the art window is written on, with real pointer and
 * keyboard and answers that arrive late: only the card and the face it was
 * made for, never over a later choice, and never moving the person.
 */

const cardOverlays = (page: Page) => page.locator('[data-dnd-sortable-item]');
const artWindow = (page: Page) => page.getByRole('dialog', { name: /Select Artwork for/ });
const tiles = (page: Page) => artWindow(page).getByTestId('artwork-card').filter({ visible: true });
const ringed = (page: Page) => tiles(page).filter({ has: page.locator('.ring-green-500') });
const titled = (page: Page, name: string) => page.getByRole('heading', { name: `Select Artwork for ${name}` });
const faceTab = (page: Page, name: string) => artWindow(page).getByRole('button', { name: `${name} Tab` });
/** The tile that shows a picture: by its address, the list may still be put in order (its sets' dates arrive after it) */
const tileOf = (page: Page, address: string) => tiles(page).filter({ has: page.locator(`image[href^="${address}"]`) });
/** The address of the picture a tile shows */
const pictureOf = (tile: ReturnType<typeof tiles>) => tile.locator('image').first().getAttribute('href');

/** The catalogue's answer for one printing: "/cards/<set>/<number>" */
const onePrinting = (url: URL) => url.hostname === 'api.scryfall.com' && /^\/cards\/[a-z0-9]+\/[^/]+$/.test(url.pathname) && !/^\/cards\/(search|named|collection|autocomplete)/.test(url.pathname);
const printingsOf = (name: string) => (url: URL) => url.hostname === 'api.scryfall.com' && url.pathname === '/cards/search'
    && (url.searchParams.get('q') ?? '').includes(name) && (url.searchParams.get('q') ?? '').includes('unique:prints');

async function importList(page: Page, list: string, count = list.split('\n').length) {
    await openApp(page);
    await page.getByPlaceholder(/1x Sol Ring/).fill(list);
    await page.getByRole('button', { name: 'Fetch Cards' }).click();
    await expect(cardOverlays(page)).toHaveCount(count, { timeout: 30_000 });
    await expect.poll(async () => (await storedFronts(page)).every((card) => !!card.imageId && !!card.back), { timeout: 30_000 }).toBe(true);
}

async function openCard(page: Page, at: number, name: string) {
    await cardOverlays(page).nth(at).click();
    await expect(titled(page, name)).toBeVisible({ timeout: 10_000 });
}

test.describe('Choices in the art window', () => {
    test('a pick that lands after the window moved on is the first card\'s, and the window stays where the person went', async ({ page }) => {
        await importList(page, '1 Llanowar Elves\n1 Lightning Bolt\n1 Counterspell');
        await openCard(page, 0, 'Llanowar Elves');
        await expect(ringed(page)).toHaveCount(1, { timeout: 30_000 });
        const [elves, bolt] = await storedFronts(page);
        const slow = await holdAnswer(page, onePrinting);

        await tiles(page).nth(1).click();
        await expect.poll(() => slow.asked).toBe(true);
        await page.keyboard.press('Control+ArrowRight');
        await expect(titled(page, 'Lightning Bolt')).toBeVisible();
        await expect(ringed(page)).toHaveCount(1, { timeout: 30_000 });

        slow.release();
        await expect.poll(async () => (await storedFronts(page))[0].imageId, { timeout: 30_000 }).not.toBe(elves.imageId);
        await page.waitForTimeout(500);
        await expect(titled(page, 'Lightning Bolt')).toBeVisible();
        expect((await storedFronts(page))[1]).toMatchObject({ name: 'Lightning Bolt', imageId: bolt.imageId, set: bolt.set });

        // The cards are still the three of the project, in their order
        await page.keyboard.press('Control+ArrowRight');
        await expect(titled(page, 'Counterspell')).toBeVisible();
        await page.keyboard.press('Control+ArrowRight');
        await expect(titled(page, 'Llanowar Elves')).toBeVisible();
        await expect(ringed(page)).toHaveCount(1, { timeout: 30_000 });
    });

    test('with two cards selected, a slow pick from one does not replace a later pick from the other', async ({ page }) => {
        await importList(page, '1 Llanowar Elves\n1 Lightning Bolt');
        await cardOverlays(page).nth(0).click({ modifiers: ['Control'] });
        await cardOverlays(page).nth(1).click({ modifiers: ['Control'] });
        await cardOverlays(page).nth(0).click();
        await expect(titled(page, 'Llanowar Elves')).toBeVisible({ timeout: 10_000 });
        // (a selected card opens on its settings)
        await artWindow(page).getByRole('button', { name: 'Artwork Tab' }).click();
        await expect(ringed(page)).toHaveCount(1, { timeout: 30_000 });
        const slow = await holdAnswer(page, onePrinting);
        await tiles(page).nth(1).click();
        await expect.poll(() => slow.asked).toBe(true);

        await page.keyboard.press('Control+ArrowRight');
        await expect(titled(page, 'Lightning Bolt')).toBeVisible();
        await expect(ringed(page)).toHaveCount(1, { timeout: 30_000 });
        await tiles(page).nth(1).click();
        await expect.poll(async () => (await storedFronts(page)).map((card) => card.name), { timeout: 30_000 }).toEqual(['Lightning Bolt', 'Lightning Bolt']);
        const chosen = (await storedFronts(page)).map((card) => `${card.set}/${card.number}`);
        expect(chosen[0]).toBe(chosen[1]);

        slow.release();
        await expect.poll(() => slow.answered, { timeout: 20_000 }).toBe(true);
        await page.waitForTimeout(1000);
        const after = await storedFronts(page);
        expect(after.map((card) => card.name)).toEqual(['Lightning Bolt', 'Lightning Bolt']);
        expect(after.map((card) => `${card.set}/${card.number}`)).toEqual(chosen);
    });

    test('a second face picked on the Back tab stands against the back of a front picked before it', async ({ page }) => {
        await importList(page, '1 Delver of Secrets');
        await openCard(page, 0, 'Delver of Secrets');
        await expect(ringed(page)).toHaveCount(1, { timeout: 30_000 });
        const before = (await storedFronts(page))[0];
        const slow = await holdAnswer(page, onePrinting);
        await tiles(page).nth(1).click();
        await expect.poll(() => slow.asked).toBe(true);

        await faceTab(page, 'Insectile Aberration').click();
        await expect.poll(async () => pictureOf(tiles(page).nth(2)), { timeout: 30_000 }).toContain('/back/');
        const wanted = (await pictureOf(tiles(page).nth(2)))!.split('?')[0];
        await tileOf(page, wanted).click();
        await expect.poll(async () => (await storedFronts(page))[0].back?.imageId, { timeout: 30_000 }).toBe(wanted);

        slow.release();
        await expect.poll(async () => (await storedFronts(page))[0].imageId, { timeout: 30_000 }).not.toBe(before.imageId);
        await page.waitForTimeout(1000);
        const after = (await storedFronts(page))[0];
        expect(after.imageId).toContain('/front/');
        expect(after.back).toMatchObject({ name: 'Insectile Aberration', imageId: wanted });
        // The person is still on the back they went to
        expect(await pictureOf(ringed(page).first())).not.toContain('/front/');
    });

    test('the Back tab of a two-faced card with a card back on it still offers its second face, and the card backs', async ({ page }) => {
        await importList(page, '1 Delver of Secrets');
        await openCard(page, 0, 'Delver of Secrets');
        await faceTab(page, 'Insectile Aberration').click();
        await artWindow(page).getByRole('button', { name: 'Use Cardback' }).click();
        await expect(page.getByRole('heading', { name: 'Choose Cardback' })).toBeVisible();
        await page.getByTestId('cardback-tile-cardback_builtin_deckcut').click();
        await expect.poll(async () => (await storedFronts(page))[0].back?.imageId).toBe('cardback_builtin_deckcut');
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toHaveCount(0);

        await openCard(page, 0, /* the card was turned to its back */ 'Insectile Aberration');
        await expect.poll(async () => pictureOf(tiles(page).first()), { timeout: 30_000 }).toContain('/back/');
        await expect(artWindow(page).getByText('No cards found.')).toHaveCount(0);
        await expect(artWindow(page).getByRole('button', { name: 'Use Cardback' })).toHaveCount(1);
        await expect(artWindow(page).getByRole('button', { name: 'Use Cardback' })).toBeVisible();
        await expect(ringed(page)).toHaveCount(0);
        await tiles(page).nth(1).click();
        await expect.poll(async () => (await storedFronts(page))[0].back, { timeout: 30_000 }).toMatchObject({ name: 'Insectile Aberration', source: 'scryfall', usesDefaultCardback: false });
        const card = (await storedFronts(page))[0];
        expect(card.back?.imageId).toContain('/back/');
        expect(card.imageId).toContain('/front/');
        await expect(ringed(page)).toHaveCount(1);
    });

    test('the back chosen for one card is made the default from there, and every card that uses the default changes', async ({ page }) => {
        await importList(page, '1 Llanowar Elves\n1 Lightning Bolt\n1 Counterspell');
        await openCard(page, 0, 'Llanowar Elves');
        await artWindow(page).getByRole('button', { name: / Tab$/ }).filter({ visible: true }).nth(1).click();
        await page.getByTestId('cardback-tile-cardback_builtin_blank').click();
        await expect.poll(async () => (await storedFronts(page)).map((card) => card.back?.imageId)).toEqual(['cardback_builtin_blank', 'cardback_builtin_deckcut', 'cardback_builtin_deckcut']);
        await artWindow(page).getByRole('button', { name: 'Set as default cardback' }).click();
        await expect(page.getByText('Default cardback set. 2 cards changed')).toBeVisible();
        await expect(artWindow(page).getByText('This is the default cardback of the project')).toBeVisible();
        expect((await storedFronts(page)).map((card) => [card.back?.imageId, card.back?.usesDefaultCardback])).toEqual(Array(3).fill(['cardback_builtin_blank', true]));
    });

    test('the window stays on the face the person went to when the printings arrive', async ({ page }) => {
        await importList(page, '1 Delver of Secrets');
        const slow = await holdAnswer(page, printingsOf('Delver of Secrets'));
        await openCard(page, 0, 'Delver of Secrets');
        await expect.poll(() => slow.asked, { timeout: 10_000 }).toBe(true);
        await faceTab(page, 'Insectile Aberration').click();
        slow.release();
        await expect.poll(async () => (await tiles(page).count()) > 1, { timeout: 30_000 }).toBe(true);
        await page.waitForTimeout(500);
        await expect.poll(async () => pictureOf(tiles(page).nth(1))).toContain('/back/');

        // So the next picture chosen is the back's
        const before = (await storedFronts(page))[0];
        await tiles(page).nth(1).click();
        await expect.poll(async () => (await storedFronts(page))[0].back?.imageId, { timeout: 30_000 }).not.toBe(before.back?.imageId);
        expect((await storedFronts(page))[0].imageId).toBe(before.imageId);
    });

    test('a card chosen for one whose lookup failed stands when the person looks at the next card and comes back', async ({ page }) => {
        await openApp(page);
        await page.getByPlaceholder(/1x Sol Ring/).fill('1 Seph\n1 Lightning Bolt');
        await page.getByRole('button', { name: 'Fetch Cards' }).click();
        await expect(cardOverlays(page)).toHaveCount(2, { timeout: 30_000 });
        // The catalogue cannot be reached for the window's own guess the first time the card is opened
        let refused = 0;
        let reachable = false;
        await page.route((url) => url.hostname === 'api.scryfall.com' && url.pathname === '/cards/search' && url.searchParams.get('q') === 'Seph', async (route) => {
            if (reachable) return route.fallback();
            refused++;
            return route.abort('failed');
        });
        const failed = cardOverlays(page).filter({ hasText: 'not found' });
        await expect(failed).toHaveCount(1, { timeout: 30_000 });
        await failed.click();
        // It opens on the search, ready to type in
        await expect(searchField(page)).toBeFocused({ timeout: 10_000 });
        await expect(searchField(page)).toBeVisible({ timeout: 10_000 });
        const slow = await holdAnswer(page, onePrinting);
        await searchField(page).fill('Counterspell');
        const found = searchWindow(page).getByTestId('artwork-card');
        await expect(found.first()).toBeVisible({ timeout: 30_000 });
        await found.first().click();
        await expect.poll(() => slow.asked, { timeout: 10_000 }).toBe(true);
        // The guess has been given up
        let before = -1;
        await expect.poll(() => { const same = refused > 0 && refused === before; before = refused; return same; }, { intervals: [5000], timeout: 40_000 }).toBe(true);
        reachable = true;

        await page.getByRole('button', { name: 'Next card' }).filter({ visible: true }).first().click();
        await expect(titled(page, 'Lightning Bolt')).toBeVisible({ timeout: 10_000 });
        await page.getByRole('button', { name: 'Previous card' }).filter({ visible: true }).first().click();
        await expect(titled(page, 'Seph')).toBeVisible({ timeout: 10_000 });
        // Long enough for a guess to be made now and applied: the card chosen is still on its way
        await page.waitForTimeout(4000);
        expect((await storedFronts(page)).map((card) => card.name)).toEqual(['Seph', 'Lightning Bolt']);
        slow.release();
        await expect.poll(async () => (await storedFronts(page)).map((card) => card.name), { timeout: 30_000 }).toContain('Counterspell');
        await page.waitForTimeout(1500);
        expect((await storedFronts(page)).map((card) => card.name).sort()).toEqual(['Counterspell', 'Lightning Bolt']);
    });

    test('with the keyboard on a tile, the next card\'s own picture takes it once its list is there', async ({ page }) => {
        await importList(page, '1 Llanowar Elves\n1 Lightning Bolt');
        const slow = await holdAnswer(page, printingsOf('Lightning Bolt'), true);
        await openCard(page, 0, 'Llanowar Elves');
        await expect(ringed(page)).toHaveCount(1, { timeout: 30_000 });
        await tiles(page).nth(1).focus();
        await page.keyboard.press('Control+ArrowRight');
        await expect(titled(page, 'Lightning Bolt')).toBeVisible();
        await expect(artWindow(page)).toBeFocused();
        slow.release();
        await expect(ringed(page)).toHaveCount(1, { timeout: 30_000 });
        await expect(ringed(page)).toBeFocused();
    });

    test('"apply to all" on the Back tab puts the picture behind every copy, whatever their backs were', async ({ page }) => {
        await importList(page, '3 Delver of Secrets\n1 Lightning Bolt', 4);
        await openCard(page, 1, 'Delver of Secrets');
        await faceTab(page, 'Insectile Aberration').click();
        await artWindow(page).getByRole('button', { name: 'Use Cardback' }).click();
        await page.getByTestId('cardback-tile-cardback_builtin_deckcut').click();
        await expect.poll(async () => (await storedFronts(page))[1].back?.imageId).toBe('cardback_builtin_deckcut');
        await artWindow(page).getByRole('button', { name: 'Back to the artwork' }).filter({ visible: true }).click();

        await artWindow(page).getByText('Apply to all cards named "Delver of Secrets"').click();
        await expect.poll(async () => pictureOf(tiles(page).nth(2)), { timeout: 30_000 }).toContain('/back/');
        const wanted = (await pictureOf(tiles(page).nth(2)))!.split('?')[0];
        await tileOf(page, wanted).click();
        await expect(page.getByText('Art applied to 3 cards')).toBeVisible({ timeout: 30_000 });
        const cards = await storedFronts(page);
        expect(cards.slice(0, 3).map((card) => card.back?.imageId)).toEqual([wanted, wanted, wanted]);
        expect(cards[3].back?.imageId).not.toBe(wanted);
    });

    test.describe('in the community source\'s tab', () => {
        const ID = { 'llanowar elves': 'e'.repeat(33), 'lightning bolt': 'b'.repeat(33) } as Record<string, string>;
        /** The community source's answers, made up; one name's can be held back */
        async function community(page: Page, held: string) {
            let release!: () => void;
            const released = new Promise<void>((resolve) => { release = resolve; });
            const state = { asked: false, release };
            const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
            await page.route(/\/api\/mpcfill\/(ids|details)/, async (route) => {
                const request = route.request();
                if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
                const body = request.postDataJSON() as { query?: string; cardIdentifiers?: string[] };
                if (request.url().includes('/ids')) {
                    const name = (body.query ?? '').toLowerCase();
                    if (name === held) {
                        state.asked = true;
                        await released;
                    }
                    return route.fulfill({ json: { identifiers: ID[name] ? [ID[name]] : [] }, headers: cors });
                }
                const name = (id: string) => (id === ID['llanowar elves'] ? 'Llanowar Elves' : 'Lightning Bolt');
                const results = Object.fromEntries((body.cardIdentifiers ?? []).map((identifier) => [identifier, {
                    identifier, name: name(identifier), dpi: 1200, tags: [], sourceName: 'Someone', source: 'Someone', extension: 'png', size: 1, smallThumbnailUrl: '', mediumThumbnailUrl: '',
                }]));
                return route.fulfill({ json: { results }, headers: cors });
            });
            return state;
        }
        const showCommunity = (page: Page) => artWindow(page).getByRole('button', { name: 'MPC Autofill', exact: true }).filter({ visible: true }).click();

        test('none of the card before\'s pictures are under the next card\'s name while its own are on their way', async ({ page }) => {
            await importList(page, '1 Llanowar Elves\n1 Lightning Bolt');
            const slow = await community(page, 'lightning bolt');
            await openCard(page, 0, 'Llanowar Elves');
            await showCommunity(page);
            await expect(tiles(page)).toHaveCount(1, { timeout: 10_000 });
            await expect(tiles(page).first()).toHaveAttribute('aria-label', /^Llanowar Elves/);

            await page.keyboard.press('Control+ArrowRight');
            await expect(titled(page, 'Lightning Bolt')).toBeVisible();
            await showCommunity(page);
            await expect(tiles(page)).toHaveCount(0);
            await expect.poll(() => slow.asked, { timeout: 10_000 }).toBe(true);
            await expect(tiles(page)).toHaveCount(0);
            slow.release();
            await expect(tiles(page).first()).toHaveAttribute('aria-label', /^Lightning Bolt/, { timeout: 10_000 });
            await expect(tiles(page)).toHaveCount(1);
        });

        test('a late answer for the card before does not replace the list of the card on screen', async ({ page }) => {
            await importList(page, '1 Llanowar Elves\n1 Lightning Bolt');
            const slow = await community(page, 'llanowar elves');
            await openCard(page, 0, 'Llanowar Elves');
            await showCommunity(page);
            await expect.poll(() => slow.asked, { timeout: 10_000 }).toBe(true);
            await page.keyboard.press('Control+ArrowRight');
            await expect(titled(page, 'Lightning Bolt')).toBeVisible();
            await showCommunity(page);
            await expect(tiles(page).first()).toHaveAttribute('aria-label', /^Lightning Bolt/, { timeout: 10_000 });
            slow.release();
            await page.waitForTimeout(1500);
            await expect(tiles(page)).toHaveCount(1);
            await expect(tiles(page).first()).toHaveAttribute('aria-label', /^Lightning Bolt/);
        });
    });

    test('with the keyboard: into the window, through the tiles, out of the search alone, and back to the card', async ({ page }) => {
        await importList(page, '1 Llanowar Elves');
        const uuid = (await storedFronts(page))[0].uuid;
        await openCard(page, 0, 'Llanowar Elves');
        await expect(artWindow(page)).toBeFocused();
        await expect(ringed(page)).toHaveCount(1, { timeout: 30_000 });

        // One stop of the Tab key for the whole grid: the tile the card has. The arrows go on from there
        await ringed(page).focus();
        await page.keyboard.press('ArrowRight');
        await expect(tiles(page).nth(1)).toBeFocused();
        // And it shows which tile that is
        await expect(tiles(page).nth(1)).toHaveCSS('outline-style', 'solid');
        await page.keyboard.press('ArrowDown');
        const focused = await page.evaluate(() => Array.from(document.querySelectorAll('[data-testid=artwork-card]')).indexOf(document.activeElement!));
        expect(focused).toBeGreaterThan(2);
        await page.keyboard.press('Home');
        await page.keyboard.press('ArrowRight');
        const before = (await storedFronts(page))[0].imageId;
        await page.keyboard.press('Enter');
        await expect.poll(async () => (await storedFronts(page))[0].imageId, { timeout: 30_000 }).not.toBe(before);
        await expect(tiles(page).nth(1)).toHaveAttribute('aria-pressed', 'true');

        // Tab goes round inside the window, both ways, and never to the page behind it
        const inWindow = () => page.evaluate(() => {
            const at = document.activeElement!;
            return at.closest('[role=dialog]') ? 'window' : at.hasAttribute('data-window-part') ? 'beside' : at.outerHTML.slice(0, 80);
        });
        const visited = new Set<string>();
        for (let i = 0; i < 40; i++) {
            await page.keyboard.press(i < 25 ? 'Tab' : 'Shift+Tab');
            expect(['window', 'beside']).toContain(await inWindow());
            visited.add(await page.evaluate(() => document.activeElement!.getAttribute('aria-label') ?? document.activeElement!.textContent!));
        }
        expect(visited).toContain('Close');
        expect(visited).toContain('Search for a different card...');

        // The search over the window: the first Escape closes the search, the second the window
        await artWindow(page).getByRole('button', { name: 'Search for a different card...' }).click();
        await expect(searchField(page)).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(searchField(page)).toHaveCount(0);
        await expect(titled(page, 'Llanowar Elves')).toBeVisible();
        await expect(artWindow(page).getByRole('button', { name: 'Search for a different card...' })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(page.locator(`[data-dnd-sortable-item="${uuid}"]`)).toBeFocused();
    });
});
