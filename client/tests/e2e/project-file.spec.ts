import { test, expect } from './fixtures';
import { openApp } from './test-helpers';
import type { Page } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';
import { PDFDocument, PDFDict, PDFName, PDFRawStream } from 'pdf-lib';
import fs from 'fs';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures');

async function picturesDrawn(page: Page, cards: number) {
    await expect(page.locator('[data-dnd-sortable-item]')).toHaveCount(cards, { timeout: 30000 });
    await expect(page.locator('[data-dnd-sortable-item] .animate-spin')).toHaveCount(0, { timeout: 60000 });
}

/** The size of the first page and the bytes of each picture drawn on it */
async function exportedSheet(page: Page) {
    const exportButton = page.locator('button').filter({ hasText: 'Export to PDF' }).first();
    await expect(exportButton).toBeEnabled();
    const download = page.waitForEvent('download', { timeout: 60000 });
    await exportButton.click();
    const pdf = await PDFDocument.load(fs.readFileSync((await (await download).path())!));

    const first = pdf.getPages()[0];
    const pictures: string[] = [];
    const xObjects = first.node.normalizedEntries().Resources?.get(PDFName.of('XObject'));
    if (xObjects instanceof PDFDict) {
        for (const key of xObjects.keys()) {
            const xObject = xObjects.lookup(key);
            if (xObject instanceof PDFRawStream && xObject.dict.lookup(PDFName.of('Subtype')) === PDFName.of('Image')) {
                pictures.push(Buffer.from(xObject.contents).toString('base64'));
            }
        }
    }
    return { pages: pdf.getPageCount(), size: first.getSize(), pictures: pictures.sort() };
}

test.describe('project file', () => {
    test('a project saved to a file opens in a fresh browser with the same sheet', async ({ page, browser, browserName }) => {
        test.skip(browserName === 'webkit', 'WebKit is flaky with downloads in this environment');
        test.setTimeout(180000);

        await openApp(page);
        await page.locator('input#upload-images-unified').setInputFiles([
            path.join(fixtures, 'harbor-watch.png'),
            path.join(fixtures, 'rising-tide-bleed.jpg'),
        ]);
        await picturesDrawn(page, 2);
        const columns = page.getByLabel('Columns', { exact: true });
        await columns.fill('4');
        await columns.blur();
        const sheet = await exportedSheet(page);
        expect(sheet.pictures).toHaveLength(2);

        const saving = page.waitForEvent('download');
        await page.getByRole('button', { name: 'Save to File' }).click();
        const saved = await saving;
        expect(saved.suggestedFilename()).toBe('My Project.deckcut');
        await expect(page.getByText('Saved "My Project.deckcut" (2 cards, 2 pictures')).toBeVisible();
        const file = path.join(test.info().outputDir, 'My Project.deckcut');
        await saved.saveAs(file);

        // A browser that has never seen the project
        const context = await browser.newContext({ acceptDownloads: true });
        await context.addInitScript(() => {
            const w = window as unknown as Record<string, unknown>;
            delete w.showSaveFilePicker;
            delete w.showDirectoryPicker;
            delete w.showOpenFilePicker;
        });
        const other = await context.newPage();
        await openApp(other);
        await expect(other.locator('[data-dnd-sortable-item]')).toHaveCount(0);

        await other.getByTestId('project-file-input').setInputFiles(file);
        await expect(other.getByText('Opened "My Project (2)" as a new project (2 cards, 2 pictures)')).toBeVisible();
        await expect(other.getByRole('button', { name: 'My Project (2)', exact: true })).toBeVisible();
        await picturesDrawn(other, 2);
        await expect(other.getByLabel('Columns', { exact: true })).toHaveValue('4');

        expect(await exportedSheet(other)).toEqual(sheet);
        await context.close();
    });

    test('a file that is not a project file is refused', async ({ page }) => {
        await openApp(page);
        await page.getByTestId('project-file-input').setInputFiles({
            name: 'holiday.deckcut',
            mimeType: 'application/octet-stream',
            buffer: fs.readFileSync(path.join(fixtures, 'harbor-watch.png')),
        });
        await expect(page.getByText('This is not a Deckcut project file, or it is damaged.')).toBeVisible();
        await expect(page.getByRole('button', { name: 'My Project', exact: true })).toBeVisible();
    });
});
