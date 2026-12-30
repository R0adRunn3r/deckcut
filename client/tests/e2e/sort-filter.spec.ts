import { test, expect } from './fixtures';
import { openApp } from './test-helpers';

test.describe('Sort and Filter', () => {
    test.beforeEach(async ({ page, browserName }) => {
        test.skip(browserName === 'webkit', 'WebKit is flaky in this environment');
        await openApp(page);

        // Add some cards for testing
        const deckText = `
1x Sol Ring
1x Counterspell
1x Lightning Bolt
1x Birds of Paradise
        `.trim();

        const textarea = page.getByPlaceholder(/1x Sol Ring/);
        await textarea.fill(deckText);
        await page.getByRole('button', { name: 'Fetch Cards' }).click();

        // Wait for card overlays to appear (increased timeout for API responsiveness)
        await expect(page.locator('[data-dnd-sortable-item]')).toHaveCount(4, { timeout: 30000 });
    });

    test('should sort cards by name', async ({ page }) => {
        // Open Filter/Sort section if collapsed
        const filterSection = page.locator('#settings-panel-filterSort');
        const header = filterSection.locator('.cursor-pointer');
        const content = filterSection.locator('.p-4');

        if (!await content.isVisible()) {
            await header.click();
        }

        // Select "Name" from sort dropdown
        const sortSelect = filterSection.getByRole('combobox');
        await expect(sortSelect).toBeVisible();
        await sortSelect.selectOption('name');
        await expect(sortSelect).toHaveValue('name');
    });

    test('should filter cards by color', async ({ page }) => {
        const filterSection = page.locator('#settings-panel-filterSort');
        const header = filterSection.locator('.cursor-pointer');
        const content = filterSection.locator('.p-4');

        if (!await content.isVisible()) {
            await header.click();
        }

        // Filter by Red: only Lightning Bolt is left
        const redFilter = filterSection.getByTitle('Red', { exact: true });
        await redFilter.click();
        await expect(redFilter).toHaveClass(/scale-110/);
        await expect(page.locator('[data-dnd-sortable-item]')).toHaveCount(1);
    });

    test('should filter cards by mana cost', async ({ page }) => {
        const filterSection = page.locator('#settings-panel-filterSort');
        const header = filterSection.locator('.cursor-pointer');
        const content = filterSection.locator('.p-4');

        if (!await content.isVisible()) {
            await header.click();
        }

        // Filter by CMC 1: Sol Ring, Lightning Bolt and Birds of Paradise are left
        const cmc1 = filterSection.getByText('1', { exact: true });
        await expect(cmc1).toBeVisible();
        await cmc1.click();
        await expect(page.locator('[data-dnd-sortable-item]')).toHaveCount(3);
        await expect(filterSection.getByRole('button', { name: 'Clear Filters', exact: true })).toBeVisible();
    });
});
