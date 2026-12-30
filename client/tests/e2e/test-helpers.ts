import { expect, type APIResponse, type Page, type Request, type Route } from '@playwright/test';
import * as path from 'path';
import * as fs from 'fs';
import { fileURLToPath } from 'url';

const fixturesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

/**
 * Wait until the app has opened its project. On a fresh profile the app creates
 * and opens "My Project" after the first render; until then the project picker
 * reads "Select Project" and imports have no project to go into.
 */
export async function waitForProject(page: Page) {
    await expect(page.getByRole('button', { name: 'My Project', exact: true })).toBeVisible();
}

/**
 * What the server answers a request the test stands in front of; undefined when the
 * connection was one the server had just closed, which is no answer: to be asked again.
 */
export async function answerTo(route: Route): Promise<APIResponse | undefined> {
    return route.fetch().catch((error: unknown) => {
        // A request still on its way when the test has ended and its page is closed is no failure of the test
        if (/ECONNRESET|has been closed|Test ended/.test(String(error))) return undefined;
        throw error;
    });
}

/** The search field of the card search window, whatever the art source */
export function searchField(page: Page) {
    return page.getByPlaceholder(/^Search (card name|MPC Autofill|my uploads)\.\.\.$/);
}

/**
 * The card search window. Windows are portalled to the end of <body>; the search
 * window is the one holding the search field, so its tiles are told apart from
 * those of the artwork window underneath.
 */
export function searchWindow(page: Page) {
    return page.locator('body > div').filter({ has: searchField(page) });
}

/**
 * Open the app and wait until it is ready to take cards.
 *
 * A development server sends the app as hundreds of files, and with many
 * pages opening at once Windows can run out of socket buffers: a file is then
 * not even asked for (ERR_NO_BUFFER_SPACE) and the page stays empty. That
 * page is loaded again, for that reason only; an app that does not start for
 * any other one fails the test.
 */
export async function openApp(page: Page, url = '/') {
    let starved = false;
    const note = (request: Request) => {
        starved ||= !!request.failure()?.errorText.includes('ERR_NO_BUFFER_SPACE');
    };
    page.on('requestfailed', note);
    await page.goto(url);
    for (let again = 0; again < 3; again++) {
        const opened = page.getByRole('button', { name: 'My Project', exact: true });
        await expect.poll(async () => starved || (await opened.isVisible()), { timeout: 30_000 }).toBe(true);
        if (!starved) break;
        await page.waitForTimeout(3000);
        starved = false;
        await page.goto(url);
    }
    page.off('requestfailed', note);
    await waitForProject(page);
}

/**
 * Load a fixture JSON file
 */
export function loadFixture(filename: string): unknown {
    const filePath = path.join(fixturesDir, filename);
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
}

/**
 * Setup API mocking for Scryfall search endpoint.
 * Intercepts /api/scryfall/search and returns mock data based on query.
 */
export async function mockScryfallSearch(page: Page) {
    await page.route('**/api/scryfall/search*', async (route) => {
        const url = new URL(route.request().url());
        const query = url.searchParams.get('q')?.toLowerCase() || '';

        let fixture = 'scryfall-forest.json';
        if (query.includes('mountain')) {
            fixture = 'scryfall-mountain.json';
        } else if (query.includes('forest')) {
            fixture = 'scryfall-forest.json';
        }

        const data = loadFixture(fixture);
        await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(data),
        });
    });
}

/**
 * Setup API mocking for Scryfall prints endpoint.
 * Intercepts /api/scryfall/prints and returns mock data.
 */
export async function mockScryfallPrints(page: Page) {
    await page.route('**/api/scryfall/prints*', async (route) => {
        const url = new URL(route.request().url());
        const name = url.searchParams.get('name')?.toLowerCase() || '';

        let fixture = 'scryfall-forest.json';
        if (name.includes('mountain')) {
            fixture = 'scryfall-mountain.json';
        }

        const data = loadFixture(fixture);
        await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(data),
        });
    });
}

/**
 * Fill decklist and click fetch cards button
 */
export async function loadCards(page: Page, cardList: string) {
    const textarea = page.getByPlaceholder('1x Sol Ring');
    await textarea.fill(cardList);
    await page.getByRole('button', { name: 'Fetch Cards' }).click();
}

/**
 * Wait for specific number of cards to be loaded
 */
export async function waitForCardCount(page: Page, count: number, timeout = 30000) {
    await expect(page.locator('[data-dnd-sortable-item]')).toHaveCount(count, { timeout });
}

/**
 * Open artwork modal by clicking on first card
 */
export async function openArtworkModal(page: Page) {
    await page.locator('[data-dnd-sortable-item]').first().click();
    await expect(page.getByText(/Select Artwork for/)).toBeVisible({ timeout: 10000 });
}

/**
 * Get all artwork cards in the modal
 */
export function getArtworkCards(page: Page) {
    return page.getByTestId('artwork-card');
}

/** A card as the app's database holds it (the fields the tests look at) */
export type StoredCard = {
    uuid: string;
    name: string;
    order: number;
    game?: string;
    source?: string;
    imageId?: string;
    set?: string;
    number?: string;
    linkedFrontId?: string;
    linkedBackId?: string;
    usesDefaultCardback?: boolean;
    projectId?: string;
    isUserUpload?: boolean;
};

/** Every front in sheet order, each with its back */
export async function storedFronts(page: Page): Promise<(StoredCard & { back?: StoredCard })[]> {
    const cards = await page.evaluate(() => new Promise<StoredCard[]>((resolve, reject) => {
        const open = indexedDB.open('DeckcutDB');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            const all = open.result.transaction('cards').objectStore('cards').getAll();
            all.onerror = () => reject(all.error);
            all.onsuccess = () => {
                open.result.close();
                resolve(all.result as StoredCard[]);
            };
        };
    }));
    return cards.filter((card) => !card.linkedFrontId).sort((a, b) => a.order - b.order)
        .map((card) => ({ ...card, back: cards.find((back) => back.linkedFrontId === card.uuid) }));
}

/**
 * Hold back the answer to one request: the first that matches, until `release`
 * is called. The others go through, or are held too with `every` (the app may
 * ask ahead for a card's list, give that up, and ask again).
 */
export async function holdAnswer(page: Page, matches: (url: URL) => boolean, every = false) {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    const state = { asked: false, answered: false, release };
    await page.route((url) => matches(url), async (route) => {
        if ((state.asked && !every) || route.request().method() === 'OPTIONS') {
            await route.fallback();
            return;
        }
        state.asked = true;
        await released;
        await route.fallback();
        state.answered = true;
    });
    return state;
}
