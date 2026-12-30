import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { withInventedGame } from './invented-game';
import { openApp, waitForProject } from './test-helpers';

/**
 * What an import has to tell when it is over: the lines left out, the names
 * corrected and the printings that were not there are read in one message,
 * which has to fit the window, a phone's too.
 */

const LEFT_OUT = [
    'Evan Rice, first at the Autumn Calling in Portland', 'Country and region of the player', 'Third place out of two hundred and twelve players', 'A deck of mine',
    'by somebody', 'played last week', 'with a friend', 'at the shop', 'round the corner', 'and lost',
];

/** Cards asked for by a printing nobody has */
const NOT_THERE = ['3x Harbor Watch (red) [HB1-991]', '1x Harbor Watch (yellow) [HB1-992]', '1x Harbor Watch (blue) [HB1-993]', '2x Old Lighthouse [HB1-994]', '1x Net Caster [HB1-995]'];

/** The page of a phone has its lists and its project each under a tab of its own. */
/** The layout of one view at a time: a phone's, and a narrow window's with a mouse */
async function openOneView(page: Page, press: 'click' | 'tap') {
    await page.goto('/');
    const tab = (name: string) => page.getByRole('button', { name, exact: true });
    await tab('Settings')[press]();
    await waitForProject(page);
    await tab('Upload')[press]();
    await expect(page.getByLabel('Decklist', { exact: true })).toBeVisible();
}

async function importLeavingOut(page: Page, lines: number, press: 'click' | 'tap') {
    await page.getByRole('combobox', { name: 'Game' })[press]();
    await page.getByRole('option', { name: /Lantern Tide/ })[press]();
    await expect(page.getByPlaceholder(/3x Harbor Watch/)).toBeVisible();
    await page.getByLabel('Decklist', { exact: true }).fill([...LEFT_OUT.slice(0, lines), '1x Old Lighthuose', ...NOT_THERE.slice(0, lines)].join('\n'));
    await page.getByRole('button', { name: 'Fetch Cards' })[press]();
}

test.describe('The message at the end of an import', () => {
    test.beforeEach(async ({ page }) => {
        const served = await (await page.request.get('/src/games/registry.ts')).text();
        test.skip(!served.includes('addInOrderForTests'), 'The invented game is served by the development server only');
    });

    for (const [where, use] of [
        ['a wide window', { viewport: { width: 1440, height: 844 } }],
        ['a narrow window', { viewport: { width: 390, height: 844 } }],
        ['a phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
    ] as const) test.describe(`in ${where}`, () => {
        test.use(use);
        for (const lines of [1, 3, 10]) {
            test(`is whole with ${lines} left out, and can be closed`, async ({ page }) => {
                const { width } = use.viewport;
                const press = where === 'a phone' ? 'tap' : 'click';
                await withInventedGame(page);
                if (where === 'a wide window') await openApp(page);
                else await openOneView(page, press);
                await importLeavingOut(page, lines, press);
                const message = page.getByRole('status').filter({ hasText: 'left out' });
                await expect(message).toContainText('“Old Lighthuose” was read as “Old Lighthouse”.');
                if (lines === 1) await expect(message).toContainText('The printing “Harbor Watch (red) [HB1-991]” was not found, so another one was used.');
                if (lines === 10) {
                    await expect(message).toContainText('and 7 more.');
                    await expect(message).toContainText('5 printings were not found, so others were used: “Harbor Watch (red) [HB1-991]”');
                    await expect(message).toContainText('and 2 more.');
                }
                // Longer than the animation of a short message takes to end
                await page.waitForTimeout(2500);
                const box = (await message.boundingBox())!;
                expect(box.x).toBeGreaterThanOrEqual(0);
                expect(box.x + box.width).toBeLessThanOrEqual(width);
                expect(box.y).toBeGreaterThanOrEqual(0);
                expect(await message.evaluate((element) => getComputedStyle(element).opacity)).toBe('1');
                expect(await message.locator('span').first().evaluate((text) => [text.scrollWidth <= text.clientWidth, text.scrollHeight <= text.clientHeight])).toEqual([true, true]);
                if (process.env.MESSAGE_SHOTS) {
                    for (const colorScheme of ['light', 'dark'] as const) {
                        await page.emulateMedia({ colorScheme });
                        await page.screenshot({ path: `${process.env.MESSAGE_SHOTS}/${where.split(' ').pop()}-${width}-${lines}-${colorScheme}.png` });
                    }
                }
                await message.getByRole('button', { name: 'Dismiss' })[press]();
                await expect(message).toHaveCount(0);
            });
        }
    });
});
