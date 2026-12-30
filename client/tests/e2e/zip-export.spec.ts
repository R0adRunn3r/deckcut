import { test, expect } from './fixtures';
import { openApp } from './test-helpers';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test.describe('ZIP Export', () => {
    test('should download a ZIP file with correct filename', async ({ page, browserName }) => {
        test.skip(browserName === 'webkit', 'WebKit is flaky with downloads');
        await openApp(page);

        // Two pictures, so two cards (nothing here needs the server)
        await page.locator('input#upload-images-unified').setInputFiles([
            path.join(__dirname, '../fixtures/harbor-watch.png'),
            path.join(__dirname, '../fixtures/rising-tide-bleed.jpg'),
        ]);

        // Wait for cards to appear
        await expect(page.locator('[data-dnd-sortable-item]')).toHaveCount(2, { timeout: 30000 });

        // Setup download listener
        const downloadPromise = page.waitForEvent('download');

        // Click Export Card Images button
        const exportButton = page.locator('button:has-text("Export Card Images")').first();
        await expect(exportButton).toBeVisible({ timeout: 5000 });
        await exportButton.click();

        const download = await downloadPromise;

        // Verify filename
        expect(download.suggestedFilename()).toMatch(/^card_images_.*\.zip$/);
    });
});
