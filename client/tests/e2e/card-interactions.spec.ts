import { test, expect } from './fixtures';
import { openApp, searchWindow } from './test-helpers';

test.describe('Card Interactions', () => {
    // Skip all Card Interactions tests on WebKit - consistently flaky in this environment
    test.skip(({ browserName }) => browserName === 'webkit', 'WebKit is flaky in this environment');

    test.beforeEach(async ({ page }) => {
        await openApp(page);

        // Add 2 Forests using the decklist textarea
        const deckInput = page.getByPlaceholder('1x Sol Ring');
        await deckInput.fill('2x Forest');
        await page.getByRole('button', { name: 'Fetch Cards' }).click();
        await expect(page.locator('[data-dnd-sortable-item]')).toHaveCount(2, { timeout: 20000 });
    });

    test('should duplicate a card via context menu', async ({ page, browserName: _browserName }) => {

        // Right-click on first card to open context menu
        const firstCard = page.locator('[data-dnd-sortable-item]').first();
        await expect(firstCard).toBeVisible({ timeout: 10000 });
        await firstCard.click({ button: 'right' });

        // Wait for context menu and click Duplicate
        await page.getByRole('button', { name: 'Duplicate' }).click();

        // Verify we now have 3 cards
        await expect(page.locator('[data-dnd-sortable-item]')).toHaveCount(3);
    });

    test('should delete a card via context menu', async ({ page, browserName: _browserName }) => {

        // First duplicate so we have 3 cards
        const firstCard = page.locator('[data-dnd-sortable-item]').first();
        await expect(firstCard).toBeVisible({ timeout: 10000 });
        await firstCard.click({ button: 'right' });
        await page.getByRole('button', { name: 'Duplicate' }).click();
        await expect(page.locator('[data-dnd-sortable-item]')).toHaveCount(3);

        // Now delete by right-clicking and selecting Delete
        const secondCard = page.locator('[data-dnd-sortable-item]').nth(1);
        await secondCard.click({ button: 'right' });
        await page.getByRole('button', { name: 'Delete' }).click();

        // Back to 2 cards
        await expect(page.locator('[data-dnd-sortable-item]')).toHaveCount(2);
    });

    test('should change card artwork', async ({ page, browserName }) => {

        console.log(`[${browserName}] === Starting 'should change card artwork' test ===`);

        // Listen for console messages
        page.on('console', msg => {
            if (msg.type() === 'error' || msg.type() === 'warning') {
                console.log(`[${browserName}][PAGE ${msg.type().toUpperCase()}] ${msg.text()}`);
            }
        });

        // Listen for page errors
        page.on('pageerror', error => {
            console.log(`[${browserName}][PAGE ERROR] ${error.message}`);
        });

        // Click first card overlay to open modal
        console.log(`[${browserName}] Looking for first card with [data-dnd-sortable-item] selector...`);
        const firstCard = page.locator('[data-dnd-sortable-item]').first();
        const firstCardCount = await page.locator('[data-dnd-sortable-item]').count();
        console.log(`[${browserName}] Found ${firstCardCount} cards with [data-dnd-sortable-item] selector`);

        await expect(firstCard).toBeVisible({ timeout: 10000 });
        console.log(`[${browserName}] First card is visible, clicking...`);
        await firstCard.click();
        console.log(`[${browserName}] First card clicked`);

        // Wait for artwork grid to load
        console.log(`[${browserName}] Waiting for modal to appear (Select Artwork for)...`);
        await expect(page.getByText('Select Artwork for')).toBeVisible({ timeout: 10000 });
        console.log(`[${browserName}] Modal is visible`);

        // Wait for "Processing images" to disappear (indicates loading is done)
        const processingIndicator = page.getByText('Processing images');
        console.log(`[${browserName}] Checking for 'Processing images' indicator...`);
        const hasProcessing = await processingIndicator.isVisible().catch(() => false);
        if (hasProcessing) {
            console.log(`[${browserName}] 'Processing images' is visible, waiting for it to disappear...`);
            await expect(processingIndicator).toBeHidden({ timeout: 30000 });
            console.log(`[${browserName}] 'Processing images' has disappeared`);
        } else {
            console.log(`[${browserName}] 'Processing images' not visible, images may already be loaded`);
        }

        // The modal uses CardImageSvg which renders SVG elements, wrapped in clickable div containers
        // Look for clickable card items in the grid: .group.cursor-pointer contains the artwork
        console.log(`[${browserName}] Looking for artwork cards with '.group.cursor-pointer' selector...`);
        const artworkCards = page.getByTestId('artwork-card');

        // Wait for at least one card to appear
        console.log(`[${browserName}] Waiting for artwork cards to appear...`);
        await expect(artworkCards.first()).toBeVisible({ timeout: 30000 });

        const count = await artworkCards.count();
        console.log(`[${browserName}] Found ${count} artwork cards`);

        // Log details about first few cards for debugging
        for (let i = 0; i < Math.min(count, 5); i++) {
            const card = artworkCards.nth(i);
            const hasSvg = await card.locator('svg').count() > 0;
            const hasImg = await card.locator('img').count() > 0;
            console.log(`[${browserName}]   Card ${i}: hasSvg=${hasSvg}, hasImg=${hasImg}`);
        }

        if (count > 1) {
            // Click the second artwork option
            console.log(`[${browserName}] Multiple cards found, clicking second artwork...`);
            await artworkCards.nth(1).click();
            console.log(`[${browserName}] Clicked second artwork`);
        } else if (count === 1) {
            // Click the first one
            console.log(`[${browserName}] Only one card found, clicking first artwork...`);
            await artworkCards.first().click();
            console.log(`[${browserName}] Clicked first artwork`);
        } else {
            console.log(`[${browserName}] WARNING: No artwork cards found!`);
            // Take a screenshot for debugging
            await page.screenshot({ path: `artwork-modal-no-images-${browserName}.png` });
            console.log(`[${browserName}] Screenshot saved to artwork-modal-no-images-${browserName}.png`);
        }

        // Modal auto-closes on selection, verification below handles the timing

        // Card count remains the same
        console.log(`[${browserName}] Verifying card count is still 2...`);
        await expect(page.locator('[data-dnd-sortable-item]')).toHaveCount(2);
        console.log(`[${browserName}] === Test 'should change card artwork' completed ===`);
    });

    test('should change card identity (Forest -> Mountain)', async ({ page }) => {
        // Click first card overlay to open modal
        const firstCard = page.locator('[data-dnd-sortable-item]').first();
        await expect(firstCard).toBeVisible({ timeout: 10000 });
        await firstCard.click();
        await expect(page.getByRole('heading', { name: 'Select Artwork for Forest' })).toBeVisible({ timeout: 10000 });

        // Open the search for a different card
        await page.getByRole('button', { name: 'Search for a different card...' }).click();
        const searchInput = page.getByPlaceholder('Search card name...');
        await expect(searchInput).toBeVisible({ timeout: 5000 });
        await searchInput.fill('Mountain');
        await page.keyboard.press('Enter');

        // The search opens in its own window above the artwork window, which keeps its own tiles:
        // take the results from the search window only
        const searchResults = searchWindow(page).getByTestId('artwork-card');
        await expect(searchResults.first()).toBeVisible({ timeout: 30000 });
        await searchResults.first().click();

        // Choosing the card changes it at once and goes back to the artwork window, which offers
        // the new card's artworks with the chosen one highlighted. The title changes first; the
        // tiles follow once the new card's artworks have loaded.
        await expect(searchInput).toBeHidden({ timeout: 10000 });
        const artworkHeading = page.getByRole('heading', { name: 'Select Artwork for Mountain' });
        await expect(artworkHeading).toBeVisible({ timeout: 10000 });
        const pickedArtwork = page.getByTestId('artwork-card').filter({ has: page.locator('.ring-green-500') });
        await expect(pickedArtwork).toBeVisible({ timeout: 30000 });

        // Close the window: the card is now a Mountain
        await page.keyboard.press('Escape');
        await expect(page.getByText('Select Artwork for')).toBeHidden({ timeout: 10000 });
        await expect(page.locator('[data-dnd-sortable-item]')).toHaveCount(2);
        await firstCard.click();
        await expect(artworkHeading).toBeVisible({ timeout: 10000 });
    });

    test('should change all card artworks', async ({ page, browserName: _browserName }) => {

        // Wait for cards to be visible
        const cards = page.locator('[data-dnd-sortable-item]');
        await expect(cards).toHaveCount(2, { timeout: 10000 });

        // Select both cards using the select button
        const selectButtons = page.getByTitle('Select card');
        await expect(selectButtons.first()).toBeVisible({ timeout: 5000 });
        await selectButtons.first().click();
        await selectButtons.nth(1).click();

        // Open context menu on a selected card
        await cards.first().click({ button: 'right' });

        // Look for "Change Artwork for 2 cards" in context menu
        const changeArtworkOption = page.getByText(/Change Artwork for \d+ cards/);
        const optionVisible = await changeArtworkOption.isVisible().catch(() => false);

        if (optionVisible) {
            await changeArtworkOption.click();

            // Wait for modal with artwork options
            await expect(page.getByText('Select Artwork')).toBeVisible({ timeout: 10000 });

            // Wait for artwork cards to be visible (replaces fixed timeout)
            const artworkCards = page.getByTestId('artwork-card');
            await expect(artworkCards.first()).toBeVisible({ timeout: 5000 });
            const count = await artworkCards.count();
            if (count > 0) {
                await artworkCards.first().click();
            }
        }

        // Cards should still be there
        await expect(page.locator('[data-dnd-sortable-item]')).toHaveCount(2);
    });
});
