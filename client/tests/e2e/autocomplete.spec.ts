import { test, expect } from './fixtures';
import { openApp, searchWindow } from './test-helpers';

test('Advanced Search autocomplete shows results', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'WebKit is flaky in this environment');

    await openApp(page);

    // Open Advanced Search modal
    await page.getByRole('button', { name: 'Advanced Search' }).click();

    // Find the search input in the modal
    const input = page.getByPlaceholder('Search card name...');
    await expect(input).toBeVisible({ timeout: 5000 });

    // Type to trigger autocomplete
    await input.fill('Forest');

    // Results appear in the search window as you type
    await expect(searchWindow(page).getByTestId('artwork-card').first()).toBeVisible({ timeout: 30000 });
});
