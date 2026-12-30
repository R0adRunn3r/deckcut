
import { test, expect } from './fixtures';
import { openApp } from './test-helpers';

test('fetch 9 forests', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'WebKit is flaky in this environment');

    await openApp(page);

    // Find the textarea and enter the card list
    const decklistInput = page.getByPlaceholder(/1x Sol Ring/);
    await decklistInput.fill('4 Forest');

    // Click the "Fetch Cards" button
    await page.getByRole('button', { name: 'Fetch Cards' }).click();

    // Each card on the sheet is a draggable overlay above the PixiJS canvas that draws the images
    const cardOverlays = page.locator('[data-dnd-sortable-item]');

    // Expect 4 cards to be present
    // We use toHaveCount which has built-in auto-waiting/retrying
    await expect(cardOverlays).toHaveCount(4, { timeout: 30_000 });
    await expect(cardOverlays.first()).toBeVisible({ timeout: 30_000 });

    // Reload to check persistence
    await page.reload();
    await expect(cardOverlays).toHaveCount(4, { timeout: 10_000 });
});

test('a list whose source cannot be reached stays in the box, says why, and is fetched by the same button; the import is one step to undo', async ({ page }) => {
    let isDown = true;
    await page.context().route(/api\.scryfall\.com/, async (route) => {
        if (isDown) await route.abort('internetdisconnected');
        else await route.fallback();
    });
    await openApp(page);
    const box = page.getByLabel('Decklist', { exact: true });
    const button = page.getByRole('button', { name: 'Fetch Cards' });
    const cards = page.locator('[data-dnd-sortable-item]');
    const text = '2x Sol Ring\n\nSideboard\n1x Forest';
    await box.fill(text);
    await button.focus();
    await page.keyboard.press('Enter');

    const why = page.getByRole('alert').filter({ hasText: 'Could not reach Scryfall. Check your connection.' });
    await expect(why).toContainText('Your list is still in the box: press Fetch Cards to try again.', { timeout: 30_000 });
    await expect(box).toHaveValue(text);
    await expect(cards).toHaveCount(0);
    await expect(button).toBeFocused();

    isDown = false;
    await page.keyboard.press('Enter');
    await expect(cards).toHaveCount(3, { timeout: 30_000 });
    await expect(why).toHaveCount(0);
    await expect(box).toHaveValue('');
    // The button can't be pressed any more: the box has the focus
    await expect(box).toBeFocused();

    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(cards).toHaveCount(0);
    await page.keyboard.press('Control+Shift+z');
    await expect(cards).toHaveCount(3, { timeout: 30_000 });
});
