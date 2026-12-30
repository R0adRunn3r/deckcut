import * as fs from 'fs';
import * as path from 'path';
import { deflateSync, crc32 } from 'zlib';
import { fileURLToPath } from 'url';
import type { Page } from '@playwright/test';
import { answerTo } from './test-helpers';

/**
 * The invented game of the unit tests (src/games/invented) among the games of
 * the app under test: a game whose card list is one download, whose pictures
 * come through a relay, and where several cards share a name. No game of the
 * app is like that yet, and this one is no part of it: the development server
 * serves its files beside the app's own, and three of the app's modules get one
 * line more on their way to the page. A built app has no such files.
 */

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'games', 'invented', 'fixtures');

/** What each module is served with after its own code */
const ADDED: readonly [module: RegExp, code: string][] = [
    [/\/src\/games\/descriptions\.ts(\?|$)/, `
        import { inventedIdentity } from "/src/games/invented/description.testutil.ts";
        addIdentityForTests(inventedIdentity);`],
    [/\/src\/games\/registry\.ts(\?|$)/, `
        import { inventedBulkModule } from "/src/games/invented/catalogue.testutil.ts";
        addInOrderForTests(MODULES, inventedBulkModule);`],
    [/\/src\/games\/shared\/bulk\.worker\.ts(\?|$)/, `
        import { inventedBulk } from "/src/games/invented/records.testutil.ts";
        found.push(inventedBulk);`],
];

/** A picture of one colour, as a PNG file. */
function picture(width: number, height: number, [r, g, b]: readonly [number, number, number]): Buffer {
    const chunk = (type: string, data: Buffer) => {
        const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
        const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
        length.writeUInt32BE(data.length);
        sum.writeUInt32BE(crc32(body));
        return Buffer.concat([length, body, sum]);
    };
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header.set([8, 2, 0, 0, 0], 8);
    const row = Buffer.concat([Buffer.from([0]), ...Array.from({ length: width }, () => Buffer.from([r, g, b]))]);
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))), chunk('IEND', Buffer.alloc(0)),
    ]);
}

/** The cards whose pictures were saved lying on their side */
const SIDEWAYS = /\/(HB1-010|HB1-020|HB1-020-A|HB2-003)\.webp/;

export interface InventedGame {
    /** The addresses asked of the relay, as the game's sources give them */
    asked: string[];
    /** Hold back the card list from now on; returns how to let it go */
    holdCardList(): () => void;
}

/** Called before the app is opened. */
export async function withInventedGame(page: Page): Promise<InventedGame> {
    for (const [module, code] of ADDED) {
        await page.route(module, async (route) => {
            try {
                const response = await answerTo(route) ?? await answerTo(route);
                if (!response) return;
                await route.fulfill({ response, body: `${await response.text()}\n${code}\n` });
            } catch (error) {
                // The test has ended while the answer was on its way: its page is closed and the answer thrown away
                if (!/has been closed|Test ended|has been disposed/.test(String(error))) throw error;
            }
        });
    }
    const asked: string[] = [];
    let held = Promise.resolve();
    await page.route(/\/api\/relay\?url=/, async (route) => {
        const address = new URL(route.request().url()).searchParams.get('url')!;
        asked.push(address);
        const { hostname, pathname, searchParams } = new URL(address);
        if (hostname === 'data.lantern-tide.example') {
            await held;
            const file = pathname === '/version.json' ? 'version.json' : `cards.page-${searchParams.get('page')}.json`;
            await route.fulfill({ contentType: 'application/json', body: fs.readFileSync(path.join(fixtures, file), 'utf-8') });
            return;
        }
        // Another colour for each card
        const tint = [...pathname].reduce((sum, sign) => (sum * 31 + sign.charCodeAt(0)) % 0xffffff, 7);
        const [width, height] = SIDEWAYS.test(pathname) ? [430, 295] : [295, 430];
        await route.fulfill({ contentType: 'image/png', body: picture(width, height, [64 + (tint & 127), 64 + ((tint >> 8) & 127), 64 + ((tint >> 16) & 127)]) });
    });
    return {
        asked,
        holdCardList() {
            let letGo = () => { };
            held = new Promise((resolve) => { letGo = resolve; });
            return letGo;
        },
    };
}
