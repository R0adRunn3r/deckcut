import { test, expect } from './fixtures';
import { openApp } from './test-helpers';
import type { Page } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';
import { PDFDocument, PDFName, PDFDict, PDFStream } from 'pdf-lib';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** Add two pictures, export them to PDF and return the downloaded document (nothing here needs the server) */
async function exportTwoCards(page: Page) {
    // 1. Upload the pictures of two cards (openApp has waited for the app to be ready)
    await page.locator('input#upload-images-unified').setInputFiles([
        path.join(__dirname, '../fixtures/harbor-watch.png'),
        path.join(__dirname, '../fixtures/rising-tide-bleed.jpg'),
    ]);

    // 2. Wait for cards to render (DOM elements)
    await expect(page.locator('[data-dnd-sortable-item]')).toHaveCount(2, { timeout: 20000 });

    // 3. Wait for both pictures to be drawn: a card shows a loading spinner until then, and
    // the export prints a placeholder for a card whose picture has not arrived yet
    await expect(page.locator('[data-dnd-sortable-item] .animate-spin')).toHaveCount(0, { timeout: 60000 });

    // 4. Find export button
    const exportBtn = page.locator('button').filter({ hasText: 'Export to PDF' }).first();
    await expect(exportBtn).toBeVisible({ timeout: 10000 });
    await expect(exportBtn).toBeEnabled({ timeout: 5000 });

    // 5. Setup download listener BEFORE clicking, then click export button
    const downloadPromise = page.waitForEvent('download', { timeout: 60000 });
    await exportBtn.click();

    // 6. Wait for download
    const download = await downloadPromise;

    // 7. Verify filename
    expect(download.suggestedFilename()).toMatch(/^deckcut_.*\.pdf$/);

    // 8. Load the PDF
    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();
    return PDFDocument.load(fs.readFileSync(downloadPath!));
}

/** The image XObjects drawn on a page */
function pageImages(pdfDoc: PDFDocument, index: number): PDFStream[] {
    const { Resources } = pdfDoc.getPages()[index].node.normalizedEntries();
    const images: PDFStream[] = [];
    const xObjects = Resources?.get(PDFName.of('XObject'));
    if (xObjects instanceof PDFDict) {
        for (const key of xObjects.keys()) {
            const xObject = xObjects.lookup(key);
            if (xObject instanceof PDFStream && xObject.dict.lookup(PDFName.of('Subtype')) === PDFName.of('Image')) {
                images.push(xObject);
            }
        }
    }
    return images;
}

test.describe('pdf export', () => {
    test.describe.configure({ mode: 'serial' });

    test.beforeEach(async ({ page }) => {
        await openApp(page);
    });

    test('export to PDF with validation', async ({ page, browserName }) => {
        // Skip WebKit (flaky)
        test.skip(browserName === 'webkit', 'WebKit is flaky in this environment');

        test.setTimeout(90000);

        const pdfDoc = await exportTwoCards(page);

        // Assertions - 2 cards on 1 page
        expect(pdfDoc.getPageCount()).toBe(1);

        const firstPage = pdfDoc.getPages()[0];
        const { width, height } = firstPage.getSize();

        // Default is Letter (612x792) or A4 (595.28x841.89)
        const isLetter = Math.abs(width - 612) < 1 && Math.abs(height - 792) < 1;
        const isA4 = Math.abs(width - 595.28) < 1 && Math.abs(height - 841.89) < 1;
        expect(isLetter || isA4).toBeTruthy();

        // One embedded picture per card, at print resolution
        const images = pageImages(pdfDoc, 0);
        expect(images).toHaveLength(2);
        for (const image of images) {
            const w = Number(image.dict.lookup(PDFName.of('Width'))?.toString());
            const h = Number(image.dict.lookup(PDFName.of('Height'))?.toString());
            console.log(`  Dimensions: ${w}x${h}`);
            expect(w).toBeGreaterThan(2000);
            expect(h).toBeGreaterThan(3000);
        }
    });

    // No reference pictures yet: they have to be made on Linux, where CI runs.
    test.fixme('exported picture matches the reference', async ({ page }) => {
        test.setTimeout(90000);

        const pdfDoc = await exportTwoCards(page);
        const [image] = pageImages(pdfDoc, 0);

        // Visual Comparison
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const rawBytes = (image as any).contents;
        expect(rawBytes).toBeTruthy();

        expect(Buffer.from(rawBytes)).toMatchSnapshot('pdf-export-page-1.jpg', {
            maxDiffPixelRatio: 0.01
        });
    });
});
