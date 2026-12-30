/**
 * Maintainer tool, not part of the app. Writes pictures.json: the file and width of each printing's
 * picture in the publisher's public folder. Run it when a set comes out; until then the app leaves its cards out.
 *
 *   curl -o <listing.html> "https://drive.google.com/embeddedfolderview?id=17IrJkRGmIU9fDSTU2JQEU9JlFzb5liLJ"
 *   node client/src/games/sorcery/data/build-pictures.mjs <listing.html>
 *
 * Files of one set and product share one width, except cards that exist in a single finish.
 * So a large group is sampled (plus those cards); a small one, or one whose sample differs, is read in full.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { Buffer } from "node:buffer";
import console from "node:console";
import process from "node:process";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const LARGE_GROUP = 100;
const ASKED_OF_A_LARGE_GROUP = 10;
const BETWEEN_REQUESTS_MS = 700;

/** Printing id in the card list → file name in the folder, where they differ. */
const NAMED_OTHERWISE = { "004-foot_soldier-bt-s": "004-foot_soldiers-bt-s" };

const listing = process.argv[2];
if (!listing) throw new Error("Say where the folder's listing is: node build-pictures.mjs <listing.html>");

/** "001-abundance-b-s" → file id */
const files = new Map();
for (const [, id, name] of fs.readFileSync(listing, "utf-8").matchAll(/\/file\/d\/([\w-]+)\/[^]*?flip-entry-title">([^<]*)\.png</g)) {
    if (!/^\d{3}-[a-z0-9_]+-[a-z]{1,3}-[a-z]{1,2}(?:-r)?$/.test(name)) throw new Error(`Not a printing's name: ${name}`);
    if (files.has(name)) throw new Error(`Two files of one name: ${name}`);
    files.set(name, id);
}
for (const [printing, name] of Object.entries(NAMED_OTHERWISE)) {
    if (files.has(printing)) throw new Error(`The folder has ${printing} now: it is not named otherwise any more`);
    for (const back of ["", "-r"]) if (files.has(name + back)) files.set(printing + back, files.get(name + back));
}

async function widthOf(name) {
    await wait(BETWEEN_REQUESTS_MS);
    const response = await globalThis.fetch(`https://lh3.googleusercontent.com/d/${files.get(name)}=s0`, { headers: { Range: "bytes=0-31" } });
    const start = Buffer.from(await response.arrayBuffer());
    if (!response.ok || start.toString("latin1", 1, 4) !== "PNG") throw new Error(`${name}: ${response.status}, not a picture`);
    return start.readUInt32BE(16);
}

/** "001-b" (set and product) → file names */
const groups = new Map();
for (const name of files.keys()) {
    const [, set, product] = /^(\d{3})-.*?-([a-z]+)-[a-z]+(?:-r)?$/.exec(name);
    const group = `${set}-${product}`;
    groups.set(group, [...(groups.get(group) ?? []), name]);
}

const isAlone = (name) => !files.has(name.endsWith("-f") ? name.replace(/f$/, "s") : name.replace(/s$/, "f"));

const widths = new Map();
for (const [group, names] of groups) {
    const alone = names.length > LARGE_GROUP ? names.filter(isAlone) : [];
    // Preconstructed decks have every card in one finish: there "alone" means nothing
    const others = alone.length < names.length / 2 ? names.filter((name) => !alone.includes(name)) : names;
    const step = names.length > LARGE_GROUP ? Math.floor(others.length / ASKED_OF_A_LARGE_GROUP) : 1;
    const asked = others.filter((_, at) => at % step === 0);
    if (others !== names) for (const name of alone) widths.set(name, await widthOf(name));
    for (const name of asked) widths.set(name, await widthOf(name));
    const seen = [...new Set(asked.map((name) => widths.get(name)))];
    console.log(`${group}: ${names.length} files, ${asked.length} asked, ${seen.join(", ")} pixels wide`);
    for (const name of names) if (!widths.has(name)) widths.set(name, seen.length === 1 ? seen[0] : await widthOf(name));
}

const lines = [...files].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, id]) => `"${name}":["${id}",${widths.get(name)}]`);
fs.writeFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "pictures.json"), `{\n${lines.join(",\n")}\n}\n`);
