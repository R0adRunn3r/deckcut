/**
 * Maintainer tool, not part of the app. Writes pictures.json, the publisher's large pictures.
 * Run it when a set comes out; until then its cards have small pictures.
 *
 *   node client/src/games/swu/data/build-index.mjs <folder>
 *
 * The publisher's database sends no CORS headers, so a browser on another site cannot read it;
 * it gives 100 printings (about 10 MB) per page.
 * Pages are read one at a time with a pause, about 15 minutes in all, and cached in the folder:
 * the same folder resumes, an empty one starts over.
 */
/* global fetch, AbortSignal */
import * as fs from "node:fs";
import * as path from "node:path";
import console from "node:console";
import process from "node:process";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const DATABASE = "https://back.starwarsunlimited.com/api/card-database/cards";
const PARTS = ["leaders", "bases", "other"];
const PAUSE_MS = 2500;
const TRIES = 4;

const folder = process.argv[2];
if (!folder) throw new Error("Say where to keep the pages: node build-index.mjs <folder>");
fs.mkdirSync(folder, { recursive: true });

const dayOf = (date) => (date ? date.slice(0, 10) : undefined);

/**
 * "0001a_SWH09_RBRLX_Asajj Ventress_EN@286": file name without extension, and the height that is part of
 * its small copy's name. The height is omitted when it is 559, as for nearly all files.
 */
function fileOf(picture) {
    const name = picture.filename.replace(/\.png$/, "");
    const height = /-400x(\d+)\.webp$/.exec(picture.sizes?.w400?.filename ?? "")?.[1] ?? "0";
    if (name === picture.filename || /[@#]/.test(name)) throw new Error(`Not a file this list can name: ${picture.filename}`);
    return height === "559" ? name : `${name}@${height}`;
}

const reduced = (printing) => ({
    uid: printing.legacyUid,
    set: printing.set?.code,
    date: dayOf(printing.set?.releaseDate),
    files: [printing.cardImage, printing.reverse?.cardImage].filter(Boolean).map(fileOf),
});

async function ask(page) {
    const address = `${DATABASE}?locale=en&page=${page}&limit=100&${encodeURIComponent("filters[printingType]")}=all`;
    for (let attempt = 1; ; attempt++) {
        try {
            const answer = await fetch(address, { headers: { "User-Agent": "Deckcut (+https://deckcut.app)" }, signal: AbortSignal.timeout(90_000) });
            if (!answer.ok) throw new Error(`It answered ${answer.status}`);
            return await answer.json();
        } catch (error) {
            if (attempt === TRIES) throw error;
            console.log(`Page ${page}: ${error}. Again in ${20 * attempt} seconds.`);
            await pause(20_000 * attempt);
        }
    }
}

const printings = [];
for (let page = 1, last = 1; page <= last; page++) {
    const kept = path.join(folder, `${page}.json`);
    if (!fs.existsSync(kept)) {
        const answer = await ask(page);
        const pages = Math.max(...PARTS.map((part) => answer[part].totalPages));
        fs.writeFileSync(kept, JSON.stringify({ pages, printings: PARTS.flatMap((part) => answer[part].docs.map(reduced)) }));
        console.log(`Page ${page} of ${pages}`);
        await pause(PAUSE_MS);
    }
    const read = JSON.parse(fs.readFileSync(kept, "utf-8"));
    last = Math.max(last, read.pages);
    printings.push(...read.printings);
}

// A set's weekly events are "SORWP" here and "SORP" in the card list the app reads
const dates = Object.fromEntries(printings.filter(({ set, date }) => set && date).map(({ set, date }) => [set.replace(/^([A-Z]{3})WP$/, "$1P"), date]).sort());
const pictures = Object.fromEntries(printings.filter(({ uid, files }) => uid && files.length > 0)
    .map(({ uid, files }) => [uid, files.length > 1 ? files : files[0]])
    .sort(([a], [b]) => (a < b ? -1 : 1)));

const lines = (members) => Object.entries(members).map(([key, value]) => `${JSON.stringify(key)}:${JSON.stringify(value)}`).join(",\n");
const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "pictures.json");
fs.writeFileSync(file, `{"dates":{\n${lines(dates)}\n},"pictures":{\n${lines(pictures)}\n}}\n`);
console.log(`${Object.keys(pictures).length} printings, ${Object.keys(dates).length} sets with a date; ${fs.statSync(file).size} bytes`);
