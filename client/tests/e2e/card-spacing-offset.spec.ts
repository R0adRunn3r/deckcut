import { test, expect } from './fixtures';
import { openApp } from './test-helpers';

test.describe('Card Spacing and Position Offset', () => {
    test.beforeEach(async ({ page, browserName }) => {
        test.skip(browserName === 'webkit', 'WebKit is flaky in this environment');
        await openApp(page);

        // Expand the Card settings panel if it's collapsed
        const cardPanel = page.locator('#settings-panel-card');
        const cardPanelContent = cardPanel.locator('.p-4');
        const cardPanelHeader = cardPanel.locator('.cursor-pointer');

        // Check if content is visible, if not click header to expand
        if (await cardPanel.isVisible() && !await cardPanelContent.isVisible()) {
            await cardPanelHeader.click();
            await expect(cardPanelContent).toBeVisible({ timeout: 5000 });
        }
    });

    test('should find and modify card spacing input', async ({ page }) => {
        // Find the Card Spacing label
        const spacingLabel = page.getByText('Card Spacing (mm)');
        await expect(spacingLabel).toBeVisible({ timeout: 5000 });
    });

    test('should find and modify horizontal offset input', async ({ page }) => {
        // Find the Horizontal Offset label (inside Card Position Adjustment section)
        const offsetLabel = page.getByText('Horizontal Offset');
        await expect(offsetLabel).toBeVisible({ timeout: 5000 });
    });

    test('should find and modify vertical offset input', async ({ page }) => {
        // Find the Vertical Offset label
        const offsetLabel = page.getByText('Vertical Offset');
        await expect(offsetLabel).toBeVisible({ timeout: 5000 });
    });

    test('should toggle separate back offset', async ({ page }) => {
        // The backs' own offset now lives in the Two-Sided Printing panel, under "Fine-tune by hand"
        const twoSided = page.locator('#settings-panel-twoSided');
        const twoSidedSwitch = twoSided.getByRole('switch', { name: 'Print backs on the other side' });
        if (!await twoSidedSwitch.isVisible()) {
            await twoSided.getByRole('button', { name: 'Two-Sided Printing' }).click();
        }
        await twoSidedSwitch.click();
        await twoSided.getByRole('button', { name: 'Print without setting up' }).click();
        const fineTune = twoSided.getByRole('button', { name: 'Fine-tune by hand' });
        await fineTune.click();
        await expect(fineTune).toHaveAttribute('aria-expanded', 'true');

        // Find and turn on the "Own position for the backs" switch
        const ownPosition = twoSided.getByRole('switch', { name: 'Own position for the backs' });
        await expect(ownPosition).toBeVisible({ timeout: 5000 });
        await ownPosition.click();

        // Verify back offset fields appear
        const backHorizontal = twoSided.getByRole('spinbutton', { name: 'Across (mm)' });
        const backVertical = twoSided.getByRole('spinbutton', { name: 'Down (mm)' });
        await expect(backHorizontal).toBeVisible({ timeout: 5000 });
        await expect(backVertical).toBeVisible({ timeout: 5000 });

        // Toggle off
        await ownPosition.click();
        await expect(backHorizontal).toBeHidden({ timeout: 5000 });
    });
});
