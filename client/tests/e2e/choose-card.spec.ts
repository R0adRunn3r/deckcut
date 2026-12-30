import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { withInventedGame } from './invented-game';
import { openApp, storedFronts, waitForCardCount } from './test-helpers';

/**
 * Choosing among several cards of one name, from the list to the sheet, in a
 * game where names are shared: nothing is picked for the person, one choice is
 * for every card that waits for it, and one undo takes it back.
 */

type Front = { name: string; imageId?: string; awaitsChoice?: true; category?: string; ref?: string };
const fronts = async (page: Page) => (await storedFronts(page)) as unknown as Front[];
const names = async (page: Page) => (await fronts(page)).map((card) => card.name);

const toChoose = (page: Page) => page.getByRole('button', { name: 'Click to choose', exact: true });
const pictureWindow = (page: Page) => page.getByRole('dialog', { name: /^Select Artwork for/ });
const tile = (page: Page, name: string) => pictureWindow(page).getByRole('button', { name: new RegExp(`^${name.replace(/[()]/g, '\\$&')},`) });
const forTheOthers = (page: Page) => pictureWindow(page).getByRole('checkbox', { name: /^Also for the other/ });

async function pasteList(page: Page, text: string) {
    await page.getByRole('combobox', { name: 'Game' }).click();
    await page.getByRole('option', { name: /Lantern Tide/ }).click();
    // The list box is the new game's
    await expect(page.getByPlaceholder(/3x Harbor Watch/)).toBeVisible();
    await page.getByLabel('Decklist', { exact: true }).fill(text);
    await page.getByRole('button', { name: 'Fetch Cards' }).click();
}

test.describe('Choosing among cards', () => {
    test.beforeEach(async ({ page }) => {
        const served = await (await page.request.get('/src/games/registry.ts')).text();
        test.skip(!served.includes('addInOrderForTests'), 'The invented game is served by the development server only');
    });

    test('four copies of a name that four cards have wait; one click makes them all the card that is chosen, and one undo takes it back', async ({ page }) => {
        const { asked } = await withInventedGame(page);
        await openApp(page);
        await pasteList(page, 'Crew\n4x Captain Nell\n\nPlaces\n1x Night Market');
        await waitForCardCount(page, 5);
        await expect.poll(() => names(page)).toEqual(['Captain Nell', 'Captain Nell', 'Captain Nell', 'Captain Nell', 'Night Market']);
        await expect(toChoose(page)).toHaveCount(4);
        await expect(page.getByText('4 cards have this name')).toHaveCount(4);
        const waiting = await fronts(page);

        await toChoose(page).nth(1).click();
        await expect(pictureWindow(page)).toBeVisible();
        await expect(pictureWindow(page).getByText('4 cards have this name. Choose one.')).toBeVisible();
        await expect(pictureWindow(page).getByTestId('artwork-card')).toHaveCount(4);
        // The window itself has them: no search is opened over it
        await expect(page.getByPlaceholder(/^Search card name/)).toHaveCount(0);
        await expect(forTheOthers(page)).toBeChecked();
        await expect(pictureWindow(page).getByText('Also for the other 3 cards waiting for “Captain Nell”')).toBeVisible();
        // Every picture was asked of the relay, none of its own host
        expect(asked.filter((address) => address.includes('/cards/')).length).toBeGreaterThan(0);

        await tile(page, 'Captain Nell (HB2-005)').click();
        await expect.poll(() => names(page)).toEqual([...Array(4).fill('Captain Nell (HB2-005)'), 'Night Market']);
        expect((await fronts(page)).map((card) => [card.category, card.awaitsChoice])).toEqual([...Array(4).fill(['Crew', undefined]), ['Places', undefined]]);
        await expect(pictureWindow(page).getByText('Apply to all cards named "Captain Nell (HB2-005)"')).toBeVisible();
        await expect(pictureWindow(page).getByTestId('artwork-card')).toHaveCount(1);
        await page.keyboard.press('Escape');
        await expect(pictureWindow(page)).toHaveCount(0);
        await expect(toChoose(page)).toHaveCount(0);

        await page.keyboard.press('Control+z');
        await expect(toChoose(page)).toHaveCount(4);
        const undone = await fronts(page);
        expect(undone.map(({ name, awaitsChoice, category, imageId }) => ({ name, awaitsChoice, category, imageId })))
            .toEqual(waiting.map(({ name, awaitsChoice, category, imageId }) => ({ name, awaitsChoice, category, imageId })));

        // Redone, the pictures are drawn again; then the whole import can be taken back too
        await page.keyboard.press('Control+Shift+z');
        await expect(toChoose(page)).toHaveCount(0);
        await expect(page.locator('[data-dnd-sortable-item] .animate-spin')).toHaveCount(0);
        await page.keyboard.press('Control+z');
        await expect(toChoose(page)).toHaveCount(4);
    });

    test('by the keyboard alone, and for one card only', async ({ page }) => {
        await withInventedGame(page);
        await openApp(page);
        await pasteList(page, '2x Harbor Watch');
        await expect(toChoose(page)).toHaveCount(2);

        await toChoose(page).first().focus();
        await page.keyboard.press('Enter');
        await expect(pictureWindow(page).getByTestId('artwork-card')).toHaveCount(3);
        await forTheOthers(page).focus();
        await page.keyboard.press('Space');
        await expect(forTheOthers(page)).not.toBeChecked();
        // The grid is one stop of the Tab key, its tiles are walked with the arrows
        await pictureWindow(page).getByTestId('artwork-card').first().focus();
        await page.keyboard.press('ArrowRight');
        const chosen = await page.evaluate(() => document.activeElement?.getAttribute('aria-label')?.split(',')[0]);
        expect(chosen).toMatch(/^Harbor Watch \((red|yellow|blue)\)$/);
        await page.keyboard.press('Enter');
        await expect.poll(() => names(page)).toEqual([chosen, 'Harbor Watch']);
        await expect(pictureWindow(page).getByTestId('artwork-card')).toHaveCount(1);
        expect(await pictureWindow(page).evaluate((window) => window.contains(document.activeElement))).toBe(true);
        await page.keyboard.press('Escape');
        await expect(toChoose(page)).toHaveCount(1);
    });

    test('the Tab key goes to cards below the fold: the page scrolls to them, and their buttons stay on them', async ({ page }) => {
        await withInventedGame(page);
        await openApp(page);
        await pasteList(page, '18x Captain Nell');
        await expect(page.getByRole('status').filter({ hasText: '18 cards are waiting for your choice.' })).toBeVisible();

        /** Where the page is, how far the layer of buttons is from where it belongs, and whether the focused button can be seen */
        const look = () => page.evaluate(() => {
            const layer = document.querySelector('[data-dnd-sortable-item]')!.parentElement!.parentElement!;
            const inner = layer.firstElementChild as HTMLElement;
            const scroller = layer.closest<HTMLElement>('.overflow-y-auto')!;
            const { top, bottom } = document.activeElement!.getBoundingClientRect();
            return {
                scrolled: scroller.scrollTop,
                apart: layer.scrollTop + Math.abs(new DOMMatrix(getComputedStyle(inner).transform).m42 + scroller.scrollTop),
                name: document.activeElement!.textContent,
                inSight: top >= 0 && bottom <= scroller.clientHeight,
            };
        });
        await toChoose(page).first().focus();
        let furthest = 0;
        for (let i = 0; i < 24; i++) {
            await page.keyboard.press('Tab');
            await expect.poll(async () => (await look()).apart).toBe(0);
            const { scrolled, name, inSight } = await look();
            if (name === 'Click to choose') expect(inSight).toBe(true);
            furthest = Math.max(furthest, scrolled);
        }
        expect(furthest).toBeGreaterThan(300);
    });

    test('an import says that it waits for the card list, and goes on when it is there', async ({ page }) => {
        const invented = await withInventedGame(page);
        const letGo = invented.holdCardList();
        await openApp(page);
        await pasteList(page, '1x Old Lighthouse');
        // Under the heading, and over the page
        await expect(page.getByText('Loading the card list…')).toHaveCount(2);
        expect(await fronts(page)).toEqual([]);
        const buttonTop = async () => (await page.getByRole('button', { name: 'Fetch Cards' }).boundingBox())!.y;
        const waitingTop = await buttonTop();
        letGo();
        await waitForCardCount(page, 1);
        await expect(page.getByText('Loading the card list…')).toHaveCount(0);
        // Nothing moves away from under the pointer when the words go
        expect(await buttonTop()).toBeCloseTo(waitingTop, 1);
        expect(await names(page)).toEqual(['Old Lighthouse']);
    });
});
