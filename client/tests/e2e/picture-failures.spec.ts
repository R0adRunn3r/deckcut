import { test, expect } from './fixtures';
import { openApp } from './test-helpers';

/**
 * Pictures whose server refuses them: each card says so and offers to try
 * again, one line counts them all, and what can be loaded later is.
 */
test.describe('Pictures that cannot be loaded', () => {
    test('are said on their cards and in one line, and come when they are asked for again', async ({ page }) => {
        let refuses = true;
        await page.context().route(/cards\.scryfall\.io/, async (route) => {
            if (refuses) await route.fulfill({ status: 403, headers: { 'Access-Control-Allow-Origin': '*' }, body: 'no' });
            else await route.fallback();
        });
        await openApp(page);
        await page.getByLabel('Decklist', { exact: true }).fill('2x Sol Ring\n1x Forest');
        await page.getByRole('button', { name: 'Fetch Cards' }).click();

        const cards = page.locator('[data-dnd-sortable-item]');
        const failed = cards.filter({ hasText: 'The picture could not be loaded' });
        await expect(failed).toHaveCount(3, { timeout: 60000 });
        await expect(cards.locator('.animate-spin')).toHaveCount(0);
        const line = page.getByRole('status').filter({ hasText: 'could not be loaded' });
        await expect(line).toHaveText('The pictures of 3 cards could not be loaded. Try again');

        // Refused again: it says so again
        await failed.first().getByRole('button', { name: 'Try again' }).click();
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(failed).toHaveCount(1);
        await expect(failed).toHaveCount(3, { timeout: 30000 });

        // One picture, on both its cards
        refuses = false;
        await failed.filter({ hasText: 'Sol Ring' }).first().getByRole('button', { name: 'Try again' }).click();
        await expect(failed).toHaveCount(1, { timeout: 30000 });
        await expect(line).toHaveText('The picture of one card could not be loaded. Try again');

        await line.getByRole('button', { name: 'Try again' }).click();
        await expect(failed).toHaveCount(0, { timeout: 30000 });
        await expect(cards.locator('.animate-spin')).toHaveCount(0, { timeout: 30000 });
        await expect(line).toHaveCount(0);
    });
});
