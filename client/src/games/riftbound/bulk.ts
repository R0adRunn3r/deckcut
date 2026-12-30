/**
 * RiftCodex's card list as one record per printing: sorted by card name, each card's usual printing first.
 * The source lists many cards twice, once without their legend's name, and its promotion cards
 * reuse other printings' pictures; both are merged here.
 */
import type { BulkRules } from "../types";
import { RIFTBOUND } from "./description";
import { nameKey } from "../shared/names";

export interface RiftboundRecord {
    /** Unique; as printed on the card without the set's size: "OGN-202a", "OGN-299*", "VEN-SP1". */
    code: string;
    name: string;
    /** "Rebel": tells apart the cards of one champion or legend. */
    title?: string;
    set: string;
    setName: string;
    number: string;
    released?: string;
    rarity: string;
    /** One of VERSIONS, or "Artwork 2". */
    variant?: string;
    type: string;
    /** "Champion", "Signature", "Token" */
    supertype?: string;
    domain: string[];
    energy?: number;
    might?: number;
    /** Picture file name, without extension. */
    file: string;
    /** The picture is landscape. */
    lies?: true;
    /** Names of the tokens it makes. */
    makes?: string[];
    /** Codes of other printings, mostly promotion cards, with this same picture. */
    also?: string[];
}

export const TYPES = ["Legend", "Unit", "Spell", "Gear", "Battlefield", "Rune"];
export const DOMAINS = ["Fury", "Calm", "Mind", "Body", "Chaos", "Order", "Colorless"];
export const RARITIES = ["Common", "Uncommon", "Rare", "Epic", "Showcase"];
export const VERSIONS = ["Special", "Alternate art", "Overnumbered", "Signature"] as const;

const LIST = "https://api.riftcodex.com";
export const SETS_ADDRESS = `${LIST}/sets?size=100`;
export const pageAddress = (page: number) => `${LIST}/cards?size=100&sort=collector_number&page=${page}`;
/** Sanity limit, far above the real page count. */
const MOST_PAGES = 100;

interface Row {
    id: string;
    name: string;
    riftbound_id: string;
    attributes: { energy: number | null; might: number | null };
    classification: { type: string; supertype: string | null; rarity: string; domain: string[] };
    text?: { plain?: string | null };
    set: { set_id: string; label: string };
    media: { image_url: string | null };
    tags?: string[];
    orientation: string;
    metadata: { updated_on: string };
}

interface Page<T> {
    items: T[];
    total: number;
    page: number;
    pages: number;
}

function pageOf<T>(text: string): Page<T> {
    const page = JSON.parse(text) as Page<T>;
    if (!Array.isArray(page.items) || !Number.isInteger(page.pages) || page.pages < 1 || page.pages > MOST_PAGES) throw new Error("Not a page of the card list");
    return page;
}

/** "ogn-202a-298", "ogn-299*-298", "ven-r01", "ven-sp1-006": set, prefix, number, version mark, size of the set. */
const ID = /^([a-z]{2,4})-(r|sp|t)?(\d+)([a-z]|\*|-star)?(?:-(\d+))?$/i;
const FILE = /\/([0-9a-f]{40}-\d{3,4}x\d{3,4})\.png(?:\?|$)/;

/** Source files with something stamped on the card, mapped to the clean file from the publisher's card gallery. */
const CLEAN: Readonly<Record<string, string>> = {
    // "BANNED", in red over the text
    "8e49e0b83df68f37a15bf704b83475144fd9ef92-744x1039": "8fa3f1fe63392c4744152d98ff781497a4d17b74-744x1039", // SFD-020
    "8fb07f0b3c0c697e324fb016f4cf7e4288aa4594-744x1039": "08b859c0e21eba5a033f480702bcdd1045f6294b-744x1039", // SFD-122
    "2e7c7ad72889878e2dd5932d203814b185e74a87-744x1039": "2c3d543ab6c3809f45f3e410d59d376b4bee6de7-744x1039", // OGN-168
    "0c059786e89a2443221b7c0b8ca39779dcc9c755-744x1038": "198088dda16a95186a597433c3a62e8d982e666c-744x1039", // OGN-182
    "0ef4890cdc3145616fcf41290a13c63b1afe4e0d-1038x744": "649437d1dec8abcaae4fbbef64f06b8b679a8c2f-1038x744", // OGN-284
    "7d99fe84c9b815463198b5dbad694759940cac12-1038x744": "364af10bac81e6ffb8658b0dc0db551608d207ce-1038x744", // OGN-285
    "f382c2c2442959f2a8905de2be7d202458918a04-1040x744": "82a30070a1461db889539b4b4b3c678990e19b6c-1038x744", // OGN-292
    // "ORIGINS", in gold over the picture
    "70734e8833bfbbdb2736407c449f418553e3cf7c-744x1039": "c6cc55639ad87cf9c8a74d6b3e5292d0b192c9b8-744x1039", // OGN-078
    // Promotion symbol in place of the rarity
    "a576472c7bb00f475882ac814e1d8f9be233b402-744x1040": "3ea826277086945a2cdfda4e41b771075aa8b15b-744x1039", // OGN-247
    "f1842ef373434db3e8109d8959832f9d184866c3-744x1040": "8ef9c1827ccbba313d4591275e831854afffa5b1-744x1039", // OGN-249
    "fbce641f5e4d8cdf2956e8ead5884b6cd3ccd90d-744x1040": "56457c7986d3f140b7123a988149cc30a83493a7-744x1039", // OGN-255
    "68e4d3230b785738ae9d86f780f7f5607ef11807-744x1040": "33e3d5596de0f560087d40414d62b8245d1dbb0d-744x1039", // OGN-259
    "cc11261fcdbf0851525030bd9e835b718efad3bc-744x1040": "e0635cebc3dd8ee5355dbbc090ca27ebeacebad7-744x1039", // OGN-267
};

interface Reading {
    row: Row;
    code: string;
    number: string;
    size?: string;
    file: string;
    variant?: string;
    name: string;
    title?: string;
}

/**
 * The source writes "Jinx - Rebel" or "Jinx, Rebel"; for some legends only the title, as on the card;
 * for one also its tags ("Yordle, Kennen - Heart of the Tempest"). Battlefield names can contain a comma.
 */
function nameOf({ name: written, classification: { type }, tags = [] }: Row): Pick<Reading, "name" | "title"> {
    const name = written
        .replace(/\s*\/\/.*$/, "")
        .replace(/\s*\([^()]*\)$/, "")
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/\s+/g, " ")
        .trim();
    const [, before, after] = / - /.test(name) || type === "Unit" || type === "Legend" ? /^(.+?)(?: - |, )(.+)$/.exec(name) ?? [] : [];
    if (/, .* - /.test(name)) {
        const [tagged, title] = name.split(/ - (.*)/);
        return { name: tagged.slice(tagged.lastIndexOf(", ") + 2), title };
    }
    if (before) return { name: before, title: after };
    const champion = type === "Legend" ? tags[tags.length - 1] : undefined;
    return champion ? { name: champion, title: name } : { name };
}

function toReading(row: Row): Reading[] {
    const [, set, before = "", figures, mark = "", size] = ID.exec(row.riftbound_id) ?? [];
    const named = FILE.exec(row.media?.image_url ?? "")?.[1];
    const file = named && (CLEAN[named] ?? named);
    if (!set || !file || !row.name?.trim() || !row.set?.label) return [];
    const star = mark === "*" || mark === "-star";
    const number = `${before.toUpperCase()}${figures}${star ? "*" : mark.toLowerCase()}`;
    const variant = star ? "Signature" : mark ? "Alternate art" : before.toLowerCase() === "sp" ? "Special" : size && Number(figures) > Number(size) ? "Overnumbered" : undefined;
    return [{ row, code: `${set.toUpperCase()}-${number}`, number, size, file, ...(variant ? { variant } : {}), ...nameOf(row) }];
}

/** Promotion sets. The source gives them the pictures of the regular printings. */
const PROMOTION = ["OPP", "PR", "JDG"];
const isPromotion = ({ row }: Reading) => PROMOTION.includes(row.set.set_id);

const fullName = ({ name, title }: Pick<Reading, "name" | "title">) => (title ? `${name}, ${title}` : name);
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const figuresOf = (number: string) => parseInt(number.replace(/^\D+/, ""), 10);

function read([first, setList, ...others]: readonly string[]): RiftboundRecord[] {
    const pages = [first, ...others].map((text) => pageOf<Row>(text));
    // A card added while the pages are read shifts the others: one is then on two pages, or on none
    const rows = new Map(pages.flatMap(({ items }) => items).map((row) => [row.id, row]));
    if (pages.some(({ page }, i) => page !== i + 1) || rows.size < Math.max(...pages.map(({ total }) => total))) throw new Error("Not the whole card list");
    const released = new Map(pageOf<{ set_id: string; published_on?: string | null }>(setList).items.map((set) => [set.set_id, set.published_on?.slice(0, 10)]));

    // One printing per picture: regular before promotion, then the most recently updated
    const byFile = new Map<string, Reading[]>();
    for (const reading of [...rows.values()].flatMap(toReading)) {
        const same = byFile.get(reading.file);
        if (same) same.push(reading);
        else byFile.set(reading.file, [reading]);
    }
    const printings = new Map<string, Reading & { also: string[] }>();
    for (const same of byFile.values()) {
        same.sort((a, b) => Number(isPromotion(a)) - Number(isPromotion(b)) || compare(b.row.metadata.updated_on, a.row.metadata.updated_on));
        const [shown] = same;
        const also = [...new Set(same.map(({ code }) => code))].filter((code) => code !== shown.code);
        // Promotion cards of several sets share a number: only the set's size makes it unique
        const code = isPromotion(shown) && shown.size ? `${shown.code}/${shown.size}` : shown.code;
        const known = printings.get(code);
        if (!known || known.row.metadata.updated_on < shown.row.metadata.updated_on) printings.set(code, { ...shown, code, also });
    }

    // The source has both "Rek'sai" and "Rek'Sai": the spelling with more capitals wins
    const spelling = new Map<string, string>();
    const capitals = (text: string) => text.replace(/[^A-Z]/g, "").length;
    for (const { name } of printings.values()) {
        const known = spelling.get(nameKey(name));
        if (!known || capitals(name) > capitals(known)) spelling.set(nameKey(name), name);
    }

    const cards = new Map<string, (Reading & { also: string[] })[]>();
    for (const printing of printings.values()) {
        const key = nameKey(fullName(printing));
        const card = cards.get(key);
        if (card) card.push(printing);
        else cards.set(key, [printing]);
    }

    const tokens = [...printings.values()].filter(({ row }) => row.classification.supertype === "Token").map(({ name }) => name);
    /** Matches rules text such as "Play two Recruit unit tokens." */
    const makes = [...new Set(tokens)].map((name) => ({ name, said: new RegExp(`\\b${name.replace(/\W/g, "\\$&")}s?\\b(?: [a-z]+)* tokens?\\b`) }));

    const when = ({ row }: Reading) => released.get(row.set.set_id) ?? "9999";
    const rankOf = ({ variant }: Reading) => (variant ? 1 + VERSIONS.indexOf(variant as (typeof VERSIONS)[number]) : 0);
    return [...cards.entries()].sort(([a], [b]) => compare(a, b)).flatMap(([, card]) => {
        // The usual printing: the plain one of its earliest set
        card.sort((a, b) => rankOf(a) - rankOf(b) || compare(when(a), when(b)) || compare(a.row.set.set_id, b.row.set.set_id) || figuresOf(a.number) - figuresOf(b.number));
        const { name, title } = card[0];
        const plain = card.filter(({ variant }) => !variant);
        return card.map((printing): RiftboundRecord => {
            const { row, code, number, file, also } = printing;
            const { type, supertype, rarity, domain } = row.classification;
            // Some tokens have several plain printings in one set
            const artwork = plain.filter((other) => other.row.set.set_id === row.set.set_id).indexOf(printing);
            const variant = printing.variant ?? (artwork > 0 ? `Artwork ${artwork + 1}` : undefined);
            const tokensMade = supertype === "Token" ? [] : makes.filter(({ said }) => said.test(row.text?.plain ?? "")).map((token) => token.name);
            const date = released.get(row.set.set_id);
            return {
                code,
                name: spelling.get(nameKey(name)) ?? name,
                ...(title ? { title } : {}),
                set: code.slice(0, code.indexOf("-")),
                setName: row.set.label,
                number,
                ...(date ? { released: date } : {}),
                rarity,
                ...(variant ? { variant } : {}),
                type,
                // In the source every rune is "Basic" and some legends are "Champion"
                ...(supertype && type !== "Rune" && type !== "Legend" ? { supertype } : {}),
                domain,
                ...(typeof row.attributes.energy === "number" ? { energy: row.attributes.energy } : {}),
                ...(typeof row.attributes.might === "number" ? { might: row.attributes.might } : {}),
                file,
                ...(row.orientation === "landscape" ? { lies: true as const } : {}),
                ...(tokensMade.length > 0 ? { makes: tokensMade } : {}),
                ...(also.length > 0 ? { also } : {}),
            };
        });
    });
}

export const bulk: BulkRules<RiftboundRecord> = {
    game: RIFTBOUND,
    shape: 1,
    // New sets come every few months
    version: { days: 7 },
    addresses: () => [pageAddress(1), SETS_ADDRESS],
    more: (first) => Array.from({ length: pageOf(first).pages - 1 }, (_, i) => pageAddress(i + 2)),
    bytes: 1_800_000,
    read,
    isRecord: (record): record is RiftboundRecord => {
        const { code, name, set, setName, number, rarity, type, file, domain } = (record ?? {}) as Partial<RiftboundRecord>;
        return [code, name, set, setName, number, rarity, file].every((value) => typeof value === "string" && value.trim() !== "")
            && TYPES.includes(type ?? "") && Array.isArray(domain);
    },
    minRecords: 1_100,
    maxBytes: 2_000_000,
};
