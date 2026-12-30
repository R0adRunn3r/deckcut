import type { BulkRules } from "../types";
import { YUGIOH } from "./description";

const DATA = "https://db.ygoprodeck.com/api/v7";

export interface YugiohRecord {
    /** The passcode of each artwork, the usual one first. */
    ids: number[];
    name: string;
    /** "effect", "xyz_pendulum", "spell" */
    frame: string;
    /** "Zombie / Tuner / Effect", "Quick-Play Spell" */
    type: string;
    /** The monster's type, or the kind of Spell or Trap. */
    race?: string;
    attribute?: string;
    /** Level, Rank or Link, depending on the frame. */
    stars?: number;
    atk?: number;
    def?: number;
    archetype?: string;
    /** Its code in each set: "RA01-EN008" */
    codes?: string[];
    /** The earliest set it was in. */
    set?: [code: string, name: string, released?: string];
    makes?: string[];
}

interface SourceCard {
    name: string;
    typeline?: string[];
    humanReadableCardType: string;
    frameType: string;
    desc?: string;
    pend_desc?: string;
    race?: string;
    attribute?: string | null;
    level?: number | null;
    linkval?: number;
    atk?: number | null;
    def?: number | null;
    archetype?: string;
    card_sets?: { set_name: string; set_code: string }[];
    card_images: { id: number }[];
}

interface SourceSet {
    set_name: string;
    tcg_date?: string;
}

const LAST = "9999";
/** Matches card text: Special Summon 4 "Sheep Tokens" */
const TOKEN = /"([^"]+ Token)s?"/g;

function filled(record: YugiohRecord): YugiohRecord {
    return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined)) as unknown as YugiohRecord;
}

/** The source omits the type line of cards it knows little about yet. */
function typeOf({ frameType, typeline, race, humanReadableCardType }: SourceCard): string {
    if (frameType === "token") return race ? `${race} / Token` : "Token";
    if (frameType === "skill") return "Skill Card";
    return typeline?.filter(Boolean).join(" / ") || humanReadableCardType;
}

/** The source writes "?" as -1, and gives Link monsters a Level of 0. */
const known = (value: number | null | undefined) => (typeof value === "number" && value >= 0 ? value : undefined);

function firstSet(card: SourceCard, dates: ReadonlyMap<string, string>): YugiohRecord["set"] {
    let first: { code: string; name: string; date: string } | undefined;
    for (const { set_name: name, set_code: code } of card.card_sets ?? []) {
        const date = dates.get(name) ?? LAST;
        if (!first || date < first.date) first = { code: code.split("-")[0], name, date };
    }
    return first && [first.code, first.name, ...(first.date === LAST ? [] as const : [first.date] as const)];
}

function toRecord(card: SourceCard, dates: ReadonlyMap<string, string>, tokens: ReadonlySet<string>): YugiohRecord {
    const isLink = card.frameType === "link";
    const isMonster = !!card.typeline || card.frameType === "token";
    const codes = [...new Set((card.card_sets ?? []).map((set) => set.set_code))].filter((code) => /^[A-Z0-9]+(-[A-Z0-9]+)?$/.test(code));
    const makes = card.frameType === "token" ? [] : [...new Set([...`${card.pend_desc ?? ""}\n${card.desc ?? ""}`.matchAll(TOKEN)].map((match) => match[1]))].filter((name) => tokens.has(name));
    return filled({
        ids: card.card_images.map(({ id }) => id),
        name: card.name,
        frame: card.frameType,
        type: typeOf(card),
        // For Skill Cards the source puts a truncated character name in `race`
        race: card.frameType === "skill" ? undefined : card.race || undefined,
        attribute: card.attribute || undefined,
        stars: isLink ? known(card.linkval) : isMonster ? known(card.level) : undefined,
        atk: known(card.atk),
        def: isLink ? undefined : known(card.def),
        archetype: card.archetype || undefined,
        codes: codes.length > 0 ? codes : undefined,
        set: firstSet(card, dates),
        makes: makes.length > 0 ? makes : undefined,
    });
}

const isText = (value: unknown) => typeof value === "string" && value.length > 0;

export const bulk: BulkRules<YugiohRecord> = {
    game: YUGIOH,
    shape: 1,
    version: {
        ask: async (fetchText) => {
            const version = (JSON.parse(await fetchText(`${DATA}/checkDBVer.php`)) as { database_version?: string }[])[0]?.database_version;
            if (!version) throw new Error("No version of the card data");
            return version;
        },
    },
    addresses: () => [`${DATA}/cardinfo.php`, `${DATA}/cardsets.php`],
    bytes: 21_800_000,
    read: ([cardsText, setsText]) => {
        const { data } = JSON.parse(cardsText) as { data: SourceCard[] };
        const sets = JSON.parse(setsText) as SourceSet[];
        if (!Array.isArray(data) || !Array.isArray(sets) || sets.length === 0) throw new Error("Not the card data");
        const dates = new Map(sets.flatMap(({ set_name, tcg_date }) => (tcg_date ? [[set_name, tcg_date]] : [])));
        const tokens = new Set(data.filter((card) => card.frameType === "token").map((card) => card.name));
        return data.filter((card) => card.card_images.length > 0).map((card) => toRecord(card, dates, tokens));
    },
    isRecord: (record): record is YugiohRecord => {
        const { ids, name, frame, type, codes, set } = (record ?? {}) as Partial<YugiohRecord>;
        return isText(name) && isText(frame) && isText(type)
            && Array.isArray(ids) && ids.length > 0 && ids.every((id) => Number.isInteger(id) && id > 0)
            && (codes === undefined || (Array.isArray(codes) && codes.every(isText)))
            && (set === undefined || (Array.isArray(set) && isText(set[0]) && isText(set[1])));
    },
    minRecords: 14_000,
    maxBytes: 8_000_000,
};
