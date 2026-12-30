/**
 * Maintainer tool: builds cards.json from the publisher's repository.
 * To use a later commit, change it here and in ../description.ts.
 *
 *   git clone --filter=blob:none --no-checkout https://github.com/AlteredEquinox/cards-nonunique.git <folder>
 *   git -C <folder> sparse-checkout set json
 *   git -C <folder> checkout b2640193e80120aa6dc8c0426ae7be09c3c6cc5d
 *   node client/src/games/altered/data/build-index.mjs <folder>
 */
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import console from "node:console";
import process from "node:process";
import { fileURLToPath } from "node:url";

const COMMIT = "b2640193e80120aa6dc8c0426ae7be09c3c6cc5d";

/** Main sets by age, then side products. The order also decides which printing of a card is the usual one. */
const SETS = [
    "CORE", "COREKS", "ALIZE", "BISE", "CYCLONE", "DUSTER", "EOLE", "FUGUE",
    "MUSUBI", "DUSTERTOP", "DUSTERCB", "EOLECB", "DUSTEROP", "TCS3", "WCQ25", "WCS25", "WCF25", "WCS26", "JUDGE",
];
const PRODUCTS = ["B", "A", "P"];
const FACTIONS = ["AX", "BR", "LY", "MU", "OR", "YZ", "NE"];
const VERSIONS = ["C", "R1", "R2", "E"];
const LANGUAGES = { fr: "fr_FR", de: "de_DE", es: "es_ES", it: "it_IT" };
/**
 * Printings that exist in English only: the repository repeats the English picture under the other languages.
 * Full-art box toppers and collector boosters, promo and championship heroes. Determined from samples of each kind.
 */
const ENGLISH_ONLY = /^ALT_(?:(?:DUSTERTOP|DUSTERCB|WCS25|WCF25)_|(?:CORE|DUSTER|EOLE)_P_|DUSTER_A_.*_C$)/;

const repository = process.argv[2];
if (!repository) throw new Error("Say where the repository is: node build-index.mjs <folder>");
const git = (...args) => execFileSync("git", ["-C", repository, ...args], { encoding: "utf-8", maxBuffer: 64 * 1024 * 1024 }).trim();
if (git("rev-parse", "HEAD") !== COMMIT) throw new Error(`The repository is not at ${COMMIT}`);

const cardFiles = fs.readdirSync(path.join(repository, "json"), { recursive: true, encoding: "utf-8" }).filter((file) => file.endsWith(".json"));
const cards = cardFiles.map((file) => JSON.parse(fs.readFileSync(path.join(repository, "json", file), "utf-8")));

/** "set/locale/file name" → the card folders that hold such a file */
const pictures = new Map();
for (const file of git("ls-tree", "-r", "--name-only", COMMIT, "assets").split("\n")) {
    const [, set, folder, lang, name] = /^assets\/([^/]+)\/CARDS\/([^/]+)\/([^/]+)\/([^/]+)\.jpg$/.exec(file) ?? [];
    if (name) pictures.set(`${set}/${lang}/${name}`, [...(pictures.get(`${set}/${lang}/${name}`) ?? []), folder]);
}

/**
 * A card's picture in a language, undefined when the repository lacks it.
 * The file name in the card data is reliable, the folder is not.
 */
function pictureOf(card, locale) {
    const [, folder, name] = /\/CARDS\/([^/]+)\/(?:.*\/)?([^/]+)\.jpg$/.exec(card.translations[locale]?.image ?? "") ?? [];
    const folders = pictures.get(`${card.cardSet.reference}/${locale}/${name}`) ?? [];
    const found = folders.includes(folder) ? folder : folders.length === 1 ? folders[0] : undefined;
    return found && { folder: found, name };
}

/** "ALT_CORE_B_AX_04_R1", "ALT_DUSTERCB_P_AX_85_C_007" */
const partsOf = (reference) => {
    const [, set, , faction, number, version, serial = ""] = reference.split("_");
    return { set, faction, number, version, serial };
};
const cleaned = (name) => (name ?? "").replace(/\u00ad/g, "").trim();
const nameIn = (card, locale) => cleaned(card.translations[locale]?.name);

const place = (list, value, what) => {
    const at = list.indexOf(value);
    if (at < 0) throw new Error(`An unknown ${what}: ${value}`);
    return at;
};
/** Sort key: a card's usual printing comes before its others */
const orderOf = (card) => {
    const { set, faction, number, version, serial } = partsOf(card.reference);
    return [
        serial ? 1 : 0, place(PRODUCTS, card.cardProduct.reference, "product"), place(SETS, set, "set"),
        place(FACTIONS, faction, "faction"), Number(number), place(VERSIONS, version, "version"), serial ? parseInt(serial, 10) || 999 : 0,
    ];
};
const inOrder = (a, b) => {
    const at = a.findIndex((value, i) => value !== b[i]);
    return at < 0 ? 0 : a[at] - b[at];
};

const tokens = new Map(cards.filter((card) => card.cardType.reference.startsWith("TOKEN")).map((card) => [nameIn(card, "en_US").toUpperCase(), nameIn(card, "en_US")]));
/** Card texts name the tokens they create in brackets: "[Brassbug 2/2/2]", "[MANA_MOTH]" */
function tokensOf(card) {
    const text = `${card.elements.MAIN_EFFECT ?? ""} ${card.elements.ECHO_EFFECT ?? ""}`.replace(/#/g, "");
    const named = [...text.matchAll(/\[([^[\]]+?)(?: \d+\/\d+\/\d+)?\]/g)].map(([, name]) => tokens.get(name.replace(/_/g, " ").toUpperCase()));
    return [...new Set(named)].filter((name) => name && name !== nameIn(card, "en_US"));
}

/** Drops empty members */
const given = (members) => Object.fromEntries(Object.entries(members).filter(([, value]) => value !== undefined && value !== "" && !(typeof value === "object" && Object.keys(value).length === 0)));
const different = (names, from) => Object.fromEntries(Object.entries(names).filter(([lang, name]) => name && name !== from(lang)));

const made = new Map();
const left = [];
const withOrder = cards.map((card) => ({ card, english: pictureOf(card, "en_US") }))
    .filter(({ card, english }) => english || (left.push(card.reference), false))
    .map((one) => ({ ...one, order: orderOf(one.card) }))
    .sort((a, b) => inOrder(a.order, b.order));

for (const { card, english } of withOrder) {
    const { version, serial } = partsOf(card.reference);
    const name = nameIn(card, "en_US");
    const names = Object.fromEntries(Object.entries(LANGUAGES).map(([lang, locale]) => [lang, nameIn(card, locale)]));
    const key = `${name}/${version}`;
    if (!made.has(key)) {
        const isPlayed = !/^(?:HERO|TOKEN)/.test(card.cardType.reference);
        const cost = (card.elements.MAIN_COST ?? "").replace(/#/g, "");
        made.set(key, given({
            name,
            v: version,
            names: different(names, () => name),
            faction: card.mainFaction.name,
            type: card.cardType.name,
            sub: card.cardSubTypes.map((type) => type.name),
            cost: isPlayed && cost !== "" ? Number(cost) : undefined,
            token: card.cardType.reference.startsWith("TOKEN") || undefined,
            makes: tokensOf(card),
            prints: [],
        }));
        made.get(key).prints = [];
    }
    const record = made.get(key);
    if (record.faction !== card.mainFaction.name) throw new Error(`${key} is of two factions`);
    // "BTG-010-C-EN"
    const number = (card.collectorNumberFormatted ?? "").replace(/-EN$/, "");
    const languages = ENGLISH_ONLY.test(card.reference) ? [] : Object.entries(LANGUAGES);
    const files = languages.flatMap(([lang, locale]) => {
        const picture = pictureOf(card, locale);
        return picture?.folder === english.folder ? [[lang, picture.name]] : [];
    });
    const folder = card.reference.split("_").slice(0, 5).join("_");
    record.prints.push(given({
        id: card.reference,
        no: number,
        kind: serial ? "S" : card.cardProduct.reference === "B" ? undefined : card.cardProduct.reference,
        dir: english.folder === folder ? undefined : english.folder,
        pics: { en: english.name, ...Object.fromEntries(files) },
        names: languages.length > 0 && record.prints.length > 0 ? different(names, (lang) => record.names?.[lang] ?? record.name) : undefined,
    }));
}

const titles = new Map(cards.map((card) => [card.cardSet.reference, card.cardSet.name]));
const sets = SETS.map((set) => ({ set, title: titles.get(set) }));
if (titles.size !== SETS.length || sets.some(({ title }) => !title)) throw new Error("The sets are not the ones listed here");

const lines = (records) => records.map((record) => JSON.stringify(record)).join(",\n");
const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "cards.json");
fs.writeFileSync(file, `{"commit":"${COMMIT}","sets":[\n${lines(sets)}\n],"cards":[\n${lines([...made.values()])}\n]}\n`);
console.log(`${made.size} cards, ${withOrder.length} printings, ${sets.length} sets; ${fs.statSync(file).size} bytes`);
console.log(`Without a picture, and left out: ${left.sort().join(", ")}`);
