import { chromium, FullConfig } from '@playwright/test';
import { createServer } from 'http';
import type { AddressInfo } from 'net';

/**
 * Gaps between two requests to the Scryfall API. Scryfall allows about 10 requests a
 * second, and only about 2 for searches and card lookups; a client that goes over is
 * refused with HTTP 429 for a while.
 */
const SCRYFALL_SPACING_MS = { lookup: 600, other: 120, tcgdex: 150 } as const;
const SCRYFALL_LOOKUP = /^https:\/\/api\.scryfall\.com\/cards\/(search|named|random|collection|autocomplete)\b/;
/** The second game's catalogue goes through the same gateway, at its own pace (it publishes no limit) */
const TCGDEX = /^https:\/\/api\.tcgdex\.net\//;

/** A request to the Scryfall API as the browser made it, and Scryfall's answer */
export type ScryfallRequest = { method: string; url: string; contentType?: string; body?: string };
export type ScryfallAnswer = { status: number; headers: Record<string, string>; body: string };

/**
 * The tests' single way out to the Scryfall API (see fixtures.ts). Every browser context
 * paces its own requests, but parallel workers share one address and together go over
 * Scryfall's limits; Scryfall's refusal then carries no CORS headers and reaches the app
 * as a failed request. This server sends the requests of all workers one at a time at
 * Scryfall's pace, waits out a refusal and tries again, and keeps each successful answer
 * for the rest of the run, as the app keeps them in its own cache, which starts empty in
 * every test. The answers are Scryfall's own.
 */
async function startScryfallGateway() {
    const nextSlotAt = { lookup: 0, other: 0, tcgdex: 0 };
    const answers = new Map<string, Promise<ScryfallAnswer>>();
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    const waitForSlot = async (url: string) => {
        const lane = TCGDEX.test(url) ? 'tcgdex' : SCRYFALL_LOOKUP.test(url) ? 'lookup' : 'other';
        const now = Date.now();
        const slot = Math.max(now, nextSlotAt[lane]);
        nextSlotAt[lane] = slot + SCRYFALL_SPACING_MS[lane];
        await sleep(slot - now);
    };

    const ask = async (request: ScryfallRequest): Promise<ScryfallAnswer> => {
        for (let attempt = 0; ; attempt++) {
            await waitForSlot(request.url);
            const response = await fetch(request.url, {
                method: request.method,
                headers: {
                    Accept: 'application/json',
                    'User-Agent': 'deckcut-e2e-tests',
                    ...(request.contentType ? { 'Content-Type': request.contentType } : {}),
                },
                body: request.body,
            });
            if (response.status === 429 && attempt < 5) {
                const retryAfter = Number(response.headers.get('retry-after'));
                const pause = (retryAfter > 0 ? retryAfter : 2) * 1000;
                // Said in the run's output: tests that wait for this answer may time out meanwhile
                console.warn(`[gateway] ${new URL(request.url).host} answered 429; every lookup waits ${pause / 1000} s (attempt ${attempt + 1})`);
                // The pause is for the host that asked for it
                if (TCGDEX.test(request.url)) {
                    nextSlotAt.tcgdex = Math.max(nextSlotAt.tcgdex, Date.now() + pause);
                } else {
                    nextSlotAt.lookup = Math.max(nextSlotAt.lookup, Date.now() + pause);
                    nextSlotAt.other = Math.max(nextSlotAt.other, Date.now() + pause);
                }
                continue;
            }
            // fetch hands over the body decoded: drop the headers about the encoded transfer
            const headers = Object.fromEntries([...response.headers]
                .filter(([name]) => !['content-encoding', 'content-length', 'transfer-encoding', 'connection'].includes(name)));
            return { status: response.status, headers, body: await response.text() };
        }
    };

    const server = createServer((req, res) => {
        let raw = '';
        req.on('data', (chunk) => (raw += chunk));
        req.on('end', async () => {
            try {
                const request = JSON.parse(raw) as ScryfallRequest;
                const key = `${request.method} ${request.url} ${request.body ?? ''}`;
                let answer = answers.get(key);
                if (!answer) {
                    answer = ask(request);
                    answers.set(key, answer);
                }
                const result = await answer;
                if (result.status !== 200) answers.delete(key);
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify(result));
            } catch (error) {
                answers.clear();
                res.statusCode = 502;
                res.end(String(error));
            }
        });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    // Read by the workers, which inherit the environment of the runner
    process.env.E2E_SCRYFALL_GATEWAY = `http://127.0.0.1:${port}/`;
    return server;
}

/**
 * Global setup that runs once before all tests.
 * Warms up the server to reduce initial connection latency, and starts the Scryfall gateway.
 * The returned function is the global teardown.
 */
async function globalSetup(config: FullConfig) {
    const baseURL = config.projects[0].use.baseURL || 'http://localhost:5173';
    const gateway = await startScryfallGateway();

    // Launch a browser to warm up the server (installed Chrome when E2E_CHROME is set)
    const browser = await chromium.launch(process.env.E2E_CHROME ? { channel: 'chrome' } : {});
    const page = await browser.newPage();

    try {
        // Navigate to the app to ensure server is ready
        await page.goto(baseURL, { timeout: 60000 });
        // Wait until the app has opened its project (the app keeps connections open, so the
        // network never goes idle)
        await page.getByRole('button', { name: 'My Project', exact: true }).waitFor({ timeout: 30000 });
        console.log('Server warmed up successfully');
    } catch (error) {
        console.log('Server warmup had issues, but continuing:', error);
    } finally {
        await browser.close();
    }

    return async () => {
        await new Promise((resolve) => gateway.close(resolve));
    };
}

export default globalSetup;
