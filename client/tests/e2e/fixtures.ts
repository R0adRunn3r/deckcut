import { test as base, expect } from '@playwright/test';
import type { ScryfallAnswer, ScryfallRequest } from './global-setup';
import { answerTo } from './test-helpers';

/**
 * Extended test fixture for E2E tests.
 * 
 * Note: Test isolation is handled by Playwright's storage isolation (storageState: undefined).
 * Each test gets its own browser context with fresh storage.
 *
 * Requests to the Scryfall API, and to the second game's catalogue, are answered through the
 * gateway started in global-setup.ts, which keeps the parallel workers together within the
 * catalogues' rate limits. The community source is asked again when it is away for a moment
 * (a 502, 503 or 504 from its side of the server), as nothing here tests its health.
 */
export const test = base.extend({
    context: async ({ context }, use) => {
        // No native file or folder pickers: Chrome would open a system dialog (or wait for one
        // forever when headless). Without them the app downloads its files, as in browsers that
        // lack these pickers, and Playwright keeps the downloads in its own temporary folder.
        await context.addInitScript(() => {
            const w = window as unknown as Record<string, unknown>;
            delete w.showSaveFilePicker;
            delete w.showDirectoryPicker;
            delete w.showOpenFilePicker;
        });
        await context.route(/\/api\/mpcfill\//, async (route) => {
            let response = await answerTo(route);
            // (up to 20 seconds in all: the tests wait 30 for its pictures)
            for (let again = 0; again < 6 && (!response || [502, 503, 504].includes(response.status())); again++) {
                await new Promise((resolve) => setTimeout(resolve, 1000 + again * 900));
                response = await answerTo(route);
            }
            await (response ? route.fulfill({ response }) : route.abort('failed'));
        });
        const gateway = process.env.E2E_SCRYFALL_GATEWAY;
        if (gateway) {
            await context.route(/^https:\/\/api\.(scryfall\.com|tcgdex\.net)\//, async (route) => {
                const request = route.request();
                if (request.method() === 'OPTIONS') {
                    await route.continue();
                    return;
                }
                const forwarded: ScryfallRequest = {
                    method: request.method(),
                    url: request.url(),
                    contentType: request.headers()['content-type'],
                    body: request.postData() ?? undefined,
                };
                const response = await fetch(gateway, { method: 'POST', body: JSON.stringify(forwarded) });
                if (!response.ok) {
                    await route.abort('failed');
                    return;
                }
                await route.fulfill((await response.json()) as ScryfallAnswer);
            });
        }
        // eslint-disable-next-line react-hooks/rules-of-hooks -- Playwright's `use` is not a React hook
        await use(context);
        // A request still waiting for its answer when the test ends has nobody left to answer
        await context.unrouteAll({ behavior: 'ignoreErrors' });
    },
});

export { expect };
