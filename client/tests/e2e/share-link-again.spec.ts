import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { holdAnswer, storedFronts } from './test-helpers';
import path from 'path';
import { fileURLToPath } from 'url';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures');

/**
 * A share link opened again and again: one project, until something is
 * changed in it here. The server's answer is made up (nothing is shared for
 * real); the import, the page and the database are the app's own.
 */
const picture = (id: string) => `https://cards.scryfall.io/png/front/${id[0]}/${id[1]}/${id}.png`;
const ELVES = picture('6a0b230b-d391-4998-a3f7-7b158a0ec2cd');
const link = {
    v: 1,
    // The second card of the sender's project was an upload, left out: the places have a gap. The first card's back
    // is of the sender's own library, and only the first copy has a category
    c: [
        ['s', 'fdn/227', 10, 'Ramp', null, 'Llanowar Elves', ELVES],
        ['s', 'fdn/227', 30, null, null, 'Llanowar Elves', ELVES],
        ['b', 'cardback_0123456789abcdef', 10, null, null, 'My back'],
    ],
    dfc: [[0, 2]],
    st: { c: 4, r: 2, sb: 'name', so: 'asc' },
    skipped: 1,
};

const projects = (page: Page) => page.evaluate(() => new Promise<{ id: string; name: string; shareId?: string }[]>((resolve, reject) => {
    const open = indexedDB.open('DeckcutDB');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
        const all = open.result.transaction('projects').objectStore('projects').getAll();
        all.onerror = () => reject(all.error);
        all.onsuccess = () => {
            open.result.close();
            resolve(all.result);
        };
    };
}));

const cards = (page: Page) => page.locator('[data-dnd-sortable-item]');
const shared = async (page: Page) => (await projects(page)).filter((project) => project.name.includes('(Shared)'));
/** What the server answers for the link; it can be changed, as its sender would */
async function serve(page: Page) {
    const sent = { data: structuredClone(link) as Omit<typeof link, 'dfc'> & { dfc: number[][] } };
    await page.route(/\/api\/share\/sharedlink/, (route) => route.fulfill({ json: sent, headers: { 'access-control-allow-origin': '*' } }));
    return sent;
}
/** Open the link as a new page does, and let the page finish what it does on its own */
async function openLink(page: Page, message: RegExp, count = 2) {
    await page.goto('/?share=sharedlink');
    await expect(page.getByText(message)).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(/\/$/, { timeout: 30_000 });
    await expect(cards(page)).toHaveCount(count, { timeout: 30_000 });
    await page.waitForTimeout(2000);
}

test('a picture of my own in a shared project is still there after the link is opened again, and after its sender has changed it', async ({ page }) => {
    const sent = await serve(page);
    await openLink(page, /Imported 2 cards from shared deck/);
    await page.locator('input#upload-images-unified').setInputFiles(path.join(fixtures, 'harbor-watch.png'));
    await expect(cards(page)).toHaveCount(3, { timeout: 30_000 });
    await expect.poll(async () => (await storedFronts(page)).filter((card) => card.isUserUpload).length).toBe(1);
    await page.waitForTimeout(1500);

    await openLink(page, /Opened existing project/, 3);
    sent.data.c = sent.data.c.slice(0, 1);
    sent.data.dfc = [];
    await openLink(page, /Imported 1 cards from shared deck/, 1);
    // Two projects: the new version, and the one with the picture, with all it had
    const [now, before] = [(await shared(page)).find((project) => project.shareId)!, (await shared(page)).find((project) => !project.shareId)!];
    const all = await storedFronts(page);
    expect(all.filter((card) => card.projectId === now.id)).toHaveLength(1);
    expect(all.filter((card) => card.projectId === before.id).map((card) => !!card.isUserUpload).sort()).toEqual([false, false, true]);
});

test('a link whose sender has changed it brings an untouched project up to date, and a page loaded again in the middle goes on', async ({ page }) => {
    const sent = await serve(page);
    const atCatalogue = (url: URL) => url.hostname === 'api.scryfall.com' && url.pathname.startsWith('/cards');
    // The page is loaded again while the catalogue has not answered
    await page.route(atCatalogue, () => { /* never answered */ });
    await page.goto('/?share=sharedlink');
    await expect(page.getByRole('button', { name: 'Llanowar Elves (Shared)' }).first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(1500);
    await page.unroute(atCatalogue);
    await openLink(page, /Added what was missing from/);
    expect(await shared(page)).toHaveLength(1);

    // The catalogue cannot be reached when the new version is opened: the project stays as it was
    sent.data.c = [...sent.data.c.slice(0, 2), ['s', 'fdn/192', 50, null, null, 'Lightning Bolt', '']] as typeof sent.data.c;
    sent.data.dfc = [];
    const before = (await storedFronts(page)).map((card) => card.uuid);
    await page.route((url) => atCatalogue(url), (route) => route.abort('failed'));
    await openLink(page, /could not be fetched. The project is as it was./);
    expect((await storedFronts(page)).map((card) => card.uuid)).toEqual(before);
    expect(await shared(page)).toHaveLength(1);

    await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('a share link opened again opens the project it made, until that project is changed', async ({ page }) => {
    await serve(page);
    const open = (message: RegExp) => openLink(page, message);

    await open(/Imported 2 cards from shared deck/);
    expect(await shared(page)).toHaveLength(1);
    const made = (await storedFronts(page)) as { category?: string; order: number }[];
    expect(made.map((card) => card.category)).toEqual(['Ramp', undefined]);

    await open(/Opened existing project/);
    await open(/Opened existing project/);
    expect(await shared(page)).toHaveLength(1);

    // One card less: a change of this copy
    await cards(page).first().click({ button: 'right' });
    await page.getByRole('button', { name: 'Delete' }).click();
    await expect(cards(page)).toHaveCount(1);
    await open(/Imported 2 cards from shared deck/);
    expect(await shared(page)).toHaveLength(2);
    expect((await shared(page)).filter((project) => project.shareId === 'sharedlink')).toHaveLength(1);
});

test('the same link in two windows: every card once, nobody is left in a project that is gone', async ({ page, context }) => {
    const window2 = await context.newPage();
    const [sent, sent2] = [await serve(page), await serve(window2)];
    const atCatalogue = (url: URL) => url.hostname === 'api.scryfall.com' && url.pathname.startsWith('/cards');
    const burst = ['s', 'fdn/192', 50, null, null, 'Burst Lightning', ''];
    for (const { data } of [sent, sent2]) Object.assign(data, { c: [...data.c.slice(0, 2), burst], dfc: [] });
    const open = (window: Page) => window.goto('/?share=sharedlink');
    const names = async () => (await storedFronts(page)).map((card) => card.name).sort();

    // The second window opens it while the first is waiting for the cards
    const held = [await holdAnswer(page, atCatalogue, true), await holdAnswer(window2, atCatalogue, true)];
    await open(page);
    await expect.poll(() => held[0].asked, { timeout: 30_000 }).toBe(true);
    await open(window2);
    await expect.poll(() => held[1].asked, { timeout: 30_000 }).toBe(true);
    // (a message is there for four seconds: both windows are watched at once, from before it can come)
    const told = [page, window2].map((window) => expect(window.getByText(/Imported 3 cards from shared deck|Added what was missing from|Opened existing project/).first()).toBeVisible({ timeout: 30_000 }));
    for (const { release } of held) release();
    await Promise.all(told);
    for (const window of [page, window2]) await expect(cards(window)).toHaveCount(3, { timeout: 30_000 });
    expect(await names()).toEqual(['Burst Lightning', 'Llanowar Elves', 'Llanowar Elves']);
    expect(await shared(page)).toHaveLength(1);
    await page.waitForTimeout(1500);

    // The sender changes it, and the first window opens it again: the second one, still on the project that is replaced, goes along
    sent.data.c = sent.data.c.slice(1);
    await Promise.all([
        expect(window2.getByText('"Llanowar Elves (Shared)" was updated in another window. The new version is open now.')).toBeVisible({ timeout: 60_000 }),
        openLink(page, /Updated "Llanowar Elves \(Shared\)" from share/, 2),
    ]);
    await expect(cards(window2)).toHaveCount(2, { timeout: 30_000 });
    expect(await shared(page)).toHaveLength(1);

    // Deleted in the first window: the second opens another one, and a card added there is in it
    await page.getByRole('button', { name: 'Llanowar Elves (Shared)' }).first().click();
    const row = page.locator('div.group', { hasText: 'Llanowar Elves (Shared)' });
    await row.hover();
    await row.getByTitle('Delete Project').click();
    await page.getByRole('button', { name: "Yes, I'm sure" }).click();
    await expect(window2.getByText('"Llanowar Elves (Shared)" was deleted in another window. "My Project" is open now.')).toBeVisible({ timeout: 10_000 });
    await expect(cards(window2)).toHaveCount(0);
    await window2.locator('input#upload-images-unified').setInputFiles(path.join(fixtures, 'harbor-watch.png'));
    await expect(cards(window2)).toHaveCount(1, { timeout: 30_000 });
    const [left] = await projects(page);
    expect((await storedFronts(page)).map((card) => card.projectId)).toEqual([left.id]);
    expect(await projects(page)).toHaveLength(1);
});
