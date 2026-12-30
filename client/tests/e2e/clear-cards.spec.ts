import { test, expect } from './fixtures';
import { openApp } from './test-helpers';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test.describe('Clear Cards', () => {
    test('should clear all cards after confirmation', async ({ page, browserName }) => {
        test.skip(browserName === 'webkit', 'WebKit is flaky in this environment');

        await openApp(page);

        // 1. Populate with cards: two pictures (nothing here needs the server)
        await page.locator('input#upload-images-unified').setInputFiles([
            path.join(__dirname, '../fixtures/harbor-watch.png'),
            path.join(__dirname, '../fixtures/rising-tide-bleed.jpg'),
        ]);

        // Wait for cards to appear
        await expect(page.locator('[data-dnd-sortable-item]')).toHaveCount(2, { timeout: 10000 });

        // 2. Click "Clear Cards"
        await page.getByRole('button', { name: 'Clear Cards' }).click();

        // 3. Expect Confirmation Modal
        const modal = page.locator('text=Are you sure you want to clear all cards?');
        await expect(modal).toBeVisible();

        // The question has the keyboard, keeps it, and gives it back when it is taken back
        const question = page.getByRole('dialog', { name: 'Confirm Clear Cards' });
        await expect(question).toBeFocused();
        const [yes, no] = [question.getByRole('button', { name: "Yes, I'm sure" }), question.getByRole('button', { name: 'No, cancel' })];
        for (const [key, at] of [['Tab', yes], ['Tab', no], ['Tab', yes], ['Shift+Tab', no], ['Shift+Tab', yes]] as const) {
            await page.keyboard.press(key);
            await expect(at).toBeFocused();
        }
        await page.keyboard.press('Escape');
        await expect(question).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Clear Cards' })).toBeFocused();
        await expect(page.locator('[data-dnd-sortable-item]')).toHaveCount(2);
        await page.keyboard.press('Enter');

        // 4. Click "Yes, I'm sure"
        await page.getByRole('button', { name: "Yes, I'm sure" }).click();

        // 5. Verify cards are gone
        await expect(page.locator('[data-dnd-sortable-item]')).toHaveCount(0);

        // Verify modal is gone
        await expect(modal).not.toBeVisible();
    });

    test('should not show modal if no cards present', async ({ page, browserName }) => {
        test.skip(browserName === 'webkit', 'WebKit is flaky in this environment');

        await openApp(page);

        // Ensure no cards initially
        await expect(page.locator('[data-dnd-sortable-item]')).toHaveCount(0);

        // Verify "Clear Cards" button is disabled
        const clearButton = page.getByRole('button', { name: 'Clear Cards' });
        await expect(clearButton).toBeDisabled();

        // Modal should NOT appear (redundant but safe)
        await expect(page.locator('text=Are you sure you want to clear all cards?')).not.toBeVisible();
    });
});
