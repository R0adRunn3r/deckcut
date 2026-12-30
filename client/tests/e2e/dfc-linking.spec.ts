import { test, expect } from './fixtures';
import { openApp, searchField, searchWindow } from './test-helpers';
import type { Locator, Page } from '@playwright/test';

/**
 * E2E tests for DFC (Double-Faced Card) back face linking.
 * 
 * Tests the scenario where a user replaces a card with a DFC via the artwork modal.
 * The back face should be properly linked instead of using the default cardback.
 */
test.describe('DFC Back Face Linking', () => {
    // Skip WebKit - consistently flaky
    test.skip(({ browserName }) => browserName === 'webkit', 'WebKit is flaky in this environment');

    /** Add a card whose lookup fails, and click it: a failed card opens the card search directly */
    async function openSearchFromFailedCard(page: Page) {
        await openApp(page);

        // Add a typo card that we'll replace with a DFC
        const decklistInput = page.getByPlaceholder(/1x Sol Ring/);
        await decklistInput.fill('1x Seph');
        await page.getByRole('button', { name: 'Fetch Cards' }).click();

        // Wait for the card to appear (it will be in error/lookup failed state)
        const cardOverlays = page.locator('[data-dnd-sortable-item]');
        await expect(cardOverlays).toHaveCount(1, { timeout: 30_000 });
        await expect(cardOverlays.first().getByText('not found')).toBeVisible({ timeout: 30_000 });

        await cardOverlays.first().click();
        const searchInput = searchField(page);
        await expect(searchInput).toBeVisible({ timeout: 10000 });
        return { cardOverlays, searchInput };
    }

    /** Add a Forest and open the card search from its artwork window */
    async function openSearchFromCard(page: Page) {
        await openApp(page);
        await page.getByPlaceholder(/1x Sol Ring/).fill('1x Forest');
        await page.getByRole('button', { name: 'Fetch Cards' }).click();
        const cardOverlays = page.locator('[data-dnd-sortable-item]');
        await expect(cardOverlays).toHaveCount(1, { timeout: 30_000 });
        await cardOverlays.first().click();
        await expect(page.getByRole('heading', { name: 'Select Artwork for Forest' })).toBeVisible({ timeout: 10000 });
        await page.getByRole('button', { name: 'Search for a different card...' }).click();
        const searchInput = searchField(page);
        await expect(searchInput).toBeVisible({ timeout: 10000 });
        return { cardOverlays, searchInput };
    }

    /** Pick Huntmaster of the Fells in the open search, and check the card links its back face */
    async function replaceWithHuntmaster(page: Page, cardOverlays: Locator, searchInput: Locator) {
        // Search for a DFC
        await searchInput.fill('Huntmaster of the Fells');
        await page.keyboard.press('Enter');

        // Click the first search result to select the DFC
        const searchResults = searchWindow(page).getByTestId('artwork-card');
        await expect(searchResults.first()).toBeVisible({ timeout: 30000 });
        await searchResults.first().click();

        // Back in the artwork window for the new card, with the chosen artwork highlighted
        await expect(searchInput).toBeHidden({ timeout: 10000 });
        await expect(page.getByRole('heading', { name: 'Select Artwork for Huntmaster of the Fells' })).toBeVisible({ timeout: 10000 });
        await expect(page.getByTestId('artwork-card').filter({ has: page.locator('.ring-green-500') })).toBeVisible({ timeout: 30000 });

        // Close the window
        await page.keyboard.press('Escape');
        await expect(page.getByText('Select Artwork for')).toBeHidden({ timeout: 10000 });

        // Verify card still exists
        await expect(cardOverlays).toHaveCount(1);

        // Click the flip button to show the back face
        const flipButton = page.getByTestId('flip-button');
        await expect(flipButton).toHaveAttribute('title', 'Show back', { timeout: 5000 });
        await flipButton.click();

        // The flip button now offers the front again, highlighted (blue) in the flipped state
        await expect(flipButton).toHaveAttribute('title', 'Show front', { timeout: 5000 });
        await expect(flipButton).toHaveClass(/bg-blue-500/, { timeout: 5000 });

        // Open the artwork modal again: the back face is the DFC's own back
        // (Huntmaster of the Fells transforms into Ravager of the Fells), not a cardback
        await cardOverlays.first().click();
        await expect(page.getByText('Select Artwork for')).toBeVisible({ timeout: 10000 });
        await expect(page.getByRole('button', { name: 'Ravager of the Fells Tab' })).toBeVisible();

        // Close modal
        await page.keyboard.press('Escape');
    }

    test('should link DFC back face when replacing card via Scryfall search', async ({ page }) => {
        const { cardOverlays, searchInput } = await openSearchFromCard(page);
        await replaceWithHuntmaster(page, cardOverlays, searchInput);
    });

    /** Every card as the app's database holds it */
    async function storedCards(page: Page) {
        return page.evaluate(() => new Promise<{ name: string; set?: string; imageId?: string; linkedFrontId?: string }[]>((resolve, reject) => {
            const open = indexedDB.open('DeckcutDB');
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
                const all = open.result.transaction('cards').objectStore('cards').getAll();
                all.onerror = () => reject(all.error);
                all.onsuccess = () => {
                    open.result.close();
                    resolve(all.result);
                };
            };
        }));
    }

    // The artwork window's own lookup for the failed name ("Seph" guesses Atraxa, Grand Unifier) can finish after the
    // replacement: it must not overwrite the new card's front (which would leave Atraxa with Ravager's back).
    // Two ways of being late: the guess itself, or the print the window fetches to apply it (Atraxa, ONE 196).
    for (const slow of ['the guess', 'the print of the guess'] as const) {
        test(`should link DFC back face when replacing a card whose lookup failed, and ${slow} answers late`, async ({ page }) => {
            let asked = false;
            let answered = false;
            await page.route(
                (url) => url.hostname === 'api.scryfall.com' && (slow === 'the guess'
                    ? url.pathname === '/cards/search' && url.searchParams.get('q') === 'Seph'
                    : url.pathname === '/cards/one/196'),
                async (route) => {
                    asked = true;
                    await new Promise((resolve) => setTimeout(resolve, 5000));
                    await route.fallback();
                    answered = true;
                },
            );
            const { cardOverlays, searchInput } = await openSearchFromFailedCard(page);
            if (slow === 'the print of the guess') {
                // The window has its guess and is applying it (the slow print is on its way) when the other card is chosen
                await expect(page.getByRole('heading', { name: 'Select Artwork for Atraxa, Grand Unifier' })).toBeVisible({ timeout: 30000 });
                await expect.poll(() => asked, { timeout: 15000 }).toBe(true);
            }
            await replaceWithHuntmaster(page, cardOverlays, searchInput);

            // The late answer has arrived and has had time to be applied
            expect(asked).toBe(true);
            await expect.poll(() => answered, { timeout: 20000 }).toBe(true);
            await page.waitForTimeout(2000);

            // The card is still the one chosen: its name, its picture and its own back
            const stored = await storedCards(page);
            const front = stored.find((card) => !card.linkedFrontId);
            const back = stored.find((card) => !!card.linkedFrontId);
            expect(stored).toHaveLength(2);
            expect(front?.name).toContain('Huntmaster of the Fells');
            expect(front?.imageId).toContain('cards.scryfall.io');
            expect(back?.name).toBe('Ravager of the Fells');
            expect(back?.imageId).toContain('/back/');
            expect(JSON.stringify(stored)).not.toContain('Atraxa');

            // And the window says so when opened again
            await page.getByTestId('flip-button').click();
            await cardOverlays.first().click();
            await expect(page.getByRole('heading', { name: 'Select Artwork for Huntmaster of the Fells' })).toBeVisible({ timeout: 10000 });
            await expect(page.getByTestId('artwork-card').filter({ has: page.locator('.ring-green-500') })).toBeVisible({ timeout: 30000 });
        });
    }

    test('should link DFC back face when replacing card via MPC search', async ({ page }) => {
        const { cardOverlays, searchInput } = await openSearchFromCard(page);

        // Switch to MPC art source
        await searchWindow(page).getByRole('button', { name: 'MPC Autofill', exact: true }).click();
        await expect(page.getByPlaceholder('Search MPC Autofill...')).toBeVisible();

        // Search for a DFC in MPC (MPC Autofill finds nothing for a partial name such as "Jace, Vryn")
        await searchInput.fill("Jace, Vryn's Prodigy");
        await page.keyboard.press('Enter');

        // Wait for MPC search results and click the first
        const mpcResults = searchWindow(page).getByTestId('artwork-card');
        await expect(mpcResults.first()).toBeVisible({ timeout: 30000 });
        await mpcResults.first().click();

        // The search closes on an MPC choice, back to the artwork window, where the back face
        // is the DFC's own back (Jace, Telepath Unbound), not a cardback; then close the window
        await expect(searchInput).toBeHidden({ timeout: 10000 });
        // The back face comes after a card lookup, which waits its turn at the gateway when the suite runs in parallel
        await expect(page.getByRole('button', { name: 'Jace, Telepath Unbound Tab' })).toBeVisible({ timeout: 30000 });
        await page.keyboard.press('Escape');
        await expect(page.getByText('Select Artwork for')).toBeHidden({ timeout: 10000 });

        // Verify card exists
        await expect(cardOverlays).toHaveCount(1);

        // Flip the card
        const flipButton = page.getByTestId('flip-button');
        await expect(flipButton).toHaveAttribute('title', 'Show back', { timeout: 5000 });
        await flipButton.click();

        // Verify flipped state
        await expect(flipButton).toHaveAttribute('title', 'Show front', { timeout: 5000 });
        await expect(flipButton).toHaveClass(/bg-blue-500/, { timeout: 5000 });
    });
});
