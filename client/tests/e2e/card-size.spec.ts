import { test, expect } from './fixtures';
import { openApp } from './test-helpers';
import type { Page } from '@playwright/test';
import path from 'path';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** Columns and rows of the first sheet in the preview, read from where the cards are drawn. */
async function previewGrid(page: Page): Promise<{ columns: number; rows: number }> {
    return page.evaluate(() => {
        const boxes = [...document.querySelectorAll('[data-dnd-sortable-item]')]
            .filter((e) => e.getClientRects().length > 0)
            .map((e) => e.getBoundingClientRect());
        const first = boxes[0];
        const near = (a: number, b: number) => Math.abs(a - b) < 2;
        const columns = boxes.filter((b) => near(b.y, first.y)).length;
        // Down the first column until the gap to the next sheet
        const ys = boxes.filter((b) => near(b.x, first.x)).map((b) => b.y).sort((a, b) => a - b);
        let rows = 1;
        while (rows < ys.length && ys[rows] - ys[rows - 1] < first.height * 1.5) rows++;
        return { columns, rows };
    });
}

test.describe('Card size', () => {
    test('choosing a size changes the preview grid, and one undo puts size and grid back', async ({ page, browserName }) => {
        test.skip(browserName === 'webkit', 'WebKit is flaky in this environment');
        await openApp(page);

        const picture = readFileSync(path.join(__dirname, '../fixtures/harbor-watch.png'));
        await page.locator('input#upload-images-unified').setInputFiles(
            Array.from({ length: 9 }, (_, i) => ({ name: `card-${i + 1}.png`, mimeType: 'image/png', buffer: picture })),
        );
        await expect(page.locator('[data-dnd-sortable-item]')).toHaveCount(9, { timeout: 60000 });

        const size = page.getByLabel('Card size', { exact: true });
        await expect(size).toHaveValue('standard');
        await expect(page.getByText('Usual for this game')).toBeVisible();
        await expect.poll(() => previewGrid(page)).toEqual({ columns: 3, rows: 3 });

        // Tarot cards: two by two on Letter
        await size.selectOption({ label: 'Tarot (70 × 120 mm)' });
        await expect.poll(() => previewGrid(page)).toEqual({ columns: 2, rows: 2 });
        await expect(page.getByLabel('Columns')).toHaveValue('2');
        await expect(page.getByLabel('Rows')).toHaveValue('2');
        await expect(page.getByText('Set to 2 × 2, the most that fit at this size.')).toBeVisible();
        await expect(page.getByText(/This game's cards are usually 63 × 88 mm\./)).toBeVisible();

        // One step back: the size and the grid together
        const undo = page.getByRole('button', { name: 'Undo', exact: true });
        await expect(undo).toBeEnabled();
        await undo.click();
        await expect(size).toHaveValue('standard');
        await expect(page.getByLabel('Columns')).toHaveValue('3');
        await expect(page.getByLabel('Rows')).toHaveValue('3');
        await expect.poll(() => previewGrid(page)).toEqual({ columns: 3, rows: 3 });
        await expect(page.getByText('Set to 2 × 2, the most that fit at this size.')).toBeHidden();

        // And forward again in one step
        await page.getByRole('button', { name: 'Redo', exact: true }).click();
        await expect(size).toHaveValue('tarot');
        await expect.poll(() => previewGrid(page)).toEqual({ columns: 2, rows: 2 });
    });

    test('a custom size that does not fit is kept in its field and leaves the preview alone', async ({ page, browserName }) => {
        test.skip(browserName === 'webkit', 'WebKit is flaky in this environment');
        await openApp(page);

        const picture = readFileSync(path.join(__dirname, '../fixtures/harbor-watch.png'));
        await page.locator('input#upload-images-unified').setInputFiles(
            Array.from({ length: 9 }, (_, i) => ({ name: `card-${i + 1}.png`, mimeType: 'image/png', buffer: picture })),
        );
        await expect(page.locator('[data-dnd-sortable-item]')).toHaveCount(9, { timeout: 60000 });

        await page.getByLabel('Card size', { exact: true }).selectOption('custom');
        const height = page.getByLabel(/^Height/);
        await height.fill('300');
        await height.press('Tab');
        await expect(page.getByText(/^Too tall for Letter: at most 277\.4 mm with this bleed\./)).toBeVisible();
        await expect(height).toHaveValue('300');
        await expect(height).toHaveAttribute('aria-invalid', 'true');
        await expect.poll(() => previewGrid(page)).toEqual({ columns: 3, rows: 3 });

        await height.fill('120');
        await height.press('Enter');
        await expect(page.getByText(/^Too tall/)).toBeHidden();
        await expect.poll(() => previewGrid(page)).toEqual({ columns: 3, rows: 2 });
        await expect(page.getByLabel('Rows')).toHaveValue('2');
    });
});
