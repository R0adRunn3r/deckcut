/**
 * One record per printing with a picture, grouped by card with the usual printing first, cards sorted by name.
 * The source spells the same card in several ways (apostrophes, capitals, quotes); each card gets a single name here.
 */
import type { BulkRules } from "../types";
import { CARD_LIST, LORCANA } from "./description";
import { nameKey } from "../shared/names";

export interface LorcanaRecord {
    /** "crd_…" */
    id: string;
    /** Timestamp of the picture's last change, part of its address */
    changed: string;
    /** The "normal" picture size is missing */
    onlyLarge?: true;
    name: string;
    /** "Snow Queen" in "Elsa - Snow Queen"; actions, songs and items have none */
    version?: string;
    set: string;
    setName: string;
    /** "41", "4a", "125f" */
    number: string;
    released: string;
    rarity: string;
    /** "Enchanted", "Artwork B" */
    variant?: string;
    /** One of KINDS */
    kind: string;
    type: string;
    ink?: string[];
    cost?: number;
    inkable: boolean;
    classes?: string[];
    landscape?: true;
}

interface Row {
    id: string;
    name: string;
    version?: string | null;
    layout: string;
    released_at: string;
    image_uris?: { digital?: { normal?: string; large?: string } };
    cost: number | null;
    inkwell: boolean;
    ink: string | null;
    inks: string[] | null;
    type: string[];
    classifications: string[] | null;
    rarity: string;
    collector_number: string;
    set: { code: string; name: string };
}

export const TYPES = ["Character", "Action", "Song", "Item", "Location"];
export const INKS = ["Amber", "Amethyst", "Emerald", "Ruby", "Sapphire", "Steel"];
const STANDARD = "Standard";
const PROMO = "Promo";
/** Full-art rarities, numbered past the end of their set */
const SPECIAL = ["Epic", "Enchanted", "Iconic"];
export const KINDS = [STANDARD, ...SPECIAL, PROMO];
/** Grey cards marked FOR BETA TEST ONLY */
const BETA_SET = "Coconut";
/** Booster sets have numeric codes; all others are promos */
const isBooster = (set: string) => /^\d+$/.test(set);

const LARGE = /\/large\/(crd_[0-9a-f]{32})\.avif\?(\d{9,11})$/;

const plain = (text: string) => text.replace(/[\u2018\u2019]/g, "'").replace(/["\u201c\u201d]/g, "").replace(/\s+/g, " ").trim();
export const fullName = ({ name, version }: Pick<LorcanaRecord, "name" | "version">) => (version ? `${name} - ${version}` : name);

const figures = (number: string) => parseInt(number, 10) || 0;
const byNumber = (a: LorcanaRecord, b: LorcanaRecord) => figures(a.number) - figures(b.number) || (a.number < b.number ? -1 : a.number > b.number ? 1 : 0);
/** The lowest rank is the card's usual printing */
const rankOf = ({ set, kind }: LorcanaRecord) => (set === BETA_SET ? 3 : !isBooster(set) ? 2 : kind === STANDARD ? 0 : 1);

function toRecord(row: Row): LorcanaRecord[] {
    const [, id, changed] = LARGE.exec(row.image_uris?.digital?.large ?? "") ?? [];
    if (!id || id !== row.id || !row.name || !row.set?.code || !row.collector_number) return [];
    const rarity = row.rarity.replace(/_/g, " ").replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
    const inks = row.inks?.length ? row.inks : row.ink ? [row.ink] : [];
    return [{
        id,
        changed,
        ...(row.image_uris?.digital?.normal ? {} : { onlyLarge: true as const }),
        name: plain(row.name),
        ...(row.version ? { version: plain(row.version) } : {}),
        set: row.set.code,
        setName: plain(row.set.name),
        number: row.collector_number,
        released: row.released_at,
        rarity,
        kind: SPECIAL.includes(rarity) ? rarity : isBooster(row.set.code) ? STANDARD : PROMO,
        type: row.type[row.type.length - 1],
        ...(inks.length > 0 ? { ink: inks } : {}),
        ...(row.cost !== null ? { cost: row.cost } : {}),
        inkable: row.inkwell,
        ...(row.classifications?.length ? { classes: row.classifications } : {}),
        ...(row.layout === "landscape" ? { landscape: true as const } : {}),
    }];
}

function variantOf(record: LorcanaRecord, card: readonly LorcanaRecord[]): string | undefined {
    const { set, number, kind } = record;
    if (set === BETA_SET) return "Beta test card";
    const letters = /[a-z]+$/i.exec(number)?.[0].toLowerCase();
    if (letters === "ja" || letters === "zh") return `${PROMO}, ${letters === "ja" ? "Japanese" : "Chinese"}`;
    if (kind !== STANDARD) return kind;
    if (letters === "f") return "Foil version";
    if (letters) return `Artwork ${letters.toUpperCase()}`;
    // A second standard printing in the same set, with a higher number, has a decorated frame
    return card.some((other) => other.set === set && other.kind === STANDARD && figures(other.number) < figures(number)) ? "Decorated frame" : undefined;
}

function read([text]: readonly string[]): LorcanaRecord[] {
    const { results } = JSON.parse(text) as { results: Row[] };
    if (!Array.isArray(results)) throw new Error("Not the card list");

    const cards = new Map<string, LorcanaRecord[]>();
    for (const record of results.flatMap(toRecord)) {
        const key = nameKey(fullName(record));
        const card = cards.get(key);
        if (card) card.push(record);
        else cards.set(key, [record]);
    }
    return [...cards.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([, card]) => {
        card.sort((a, b) => rankOf(a) - rankOf(b) || (a.released < b.released ? 1 : a.released > b.released ? -1 : byNumber(a, b)));
        const { name, version } = card[0];
        return card.map((record) => {
            const variant = variantOf(record, card);
            return { ...record, name, ...(version ? { version } : {}), ...(variant ? { variant } : {}) };
        });
    });
}

export const bulk: BulkRules<LorcanaRecord> = {
    game: LORCANA,
    shape: 1,
    // New cards arrive every few months; the daily changes are prices
    version: { days: 7 },
    addresses: () => [CARD_LIST],
    bytes: 4_330_000,
    read,
    isRecord: (record): record is LorcanaRecord => {
        const { id, changed, name, set, setName, number, released, rarity, kind, type } = (record ?? {}) as Partial<LorcanaRecord>;
        return [id, changed, name, set, setName, number, released, rarity].every((value) => typeof value === "string" && value.trim() !== "")
            && KINDS.includes(kind ?? "") && TYPES.includes(type ?? "");
    },
    minRecords: 3_300,
    maxBytes: 3_000_000,
};
