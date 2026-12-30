/**
 * Altered's card list, shipped with the app (made by data/build-index.mjs): the game is out of publication.
 * Runs in a worker: import only types and this game's description.
 */
import type { BulkRules } from "../types";
import { ALTERED, COMMIT } from "./description";

/** Common, rare, rare in another faction, exalted. Printing ids end with it. */
export type Version = "C" | "R1" | "R2" | "E";
export type Language = "fr" | "de" | "es" | "it";
type Names = Partial<Record<Language, string>>;

export interface AlteredPrint {
    /** "ALT_CORE_B_AX_04_R1"; "ALT_DUSTERCB_P_BR_65_C_007" for a numbered copy */
    id: string;
    /** As printed, without the language: "BTG-010-R". Absent on the first promos. */
    no?: string;
    /** "A" alternate art, "P" promo, "S" one of a numbered series; absent for standard printings */
    kind?: "A" | "P" | "S";
    /** Picture folder, when it cannot be derived from the id */
    dir?: string;
    /** Picture file names, for the languages that have one */
    pics: { en: string } & Names;
    /** Translations that differ from the card's usual ones */
    names?: Names;
}

/** A card in one version. Name and version together are unique. */
export interface AlteredCard {
    name: string;
    v: Version;
    /** Only translations that differ from the English name */
    names?: Names;
    faction: string;
    type: string;
    sub?: string[];
    /** Hand cost; absent for heroes and tokens */
    cost?: number;
    token?: true;
    /** Names of the tokens it creates */
    makes?: string[];
    /** The usual printing first */
    prints: AlteredPrint[];
}

export interface AlteredSet {
    set: string;
    title: string;
}

export type AlteredRecord = AlteredCard | AlteredSet;

export const isSet = (record: AlteredRecord): record is AlteredSet => "set" in record;

const VERSIONS: readonly unknown[] = ["C", "R1", "R2", "E"] satisfies Version[];
const isText = (value: unknown): value is string => typeof value === "string" && value !== "";
const isPrint = (print: Partial<AlteredPrint> | null) => isText(print?.id) && isText(print.pics?.en);

export const bulk: BulkRules<AlteredRecord> = {
    game: ALTERED,
    shape: 1,
    version: { fixed: COMMIT },
    addresses: () => [new URL("./data/cards.json", import.meta.url).href],
    bytes: 1_234_000,
    read: ([text]) => {
        const { commit, sets, cards } = JSON.parse(text) as { commit: string; sets: AlteredSet[]; cards: AlteredCard[] };
        // Picture addresses are pinned to COMMIT, so the list must be from the same one
        if (commit !== COMMIT || !Array.isArray(sets) || !Array.isArray(cards)) throw new Error("Not this version's card list");
        return [...sets, ...cards];
    },
    isRecord: (record): record is AlteredRecord => {
        const { set, title, name, v, faction, type, prints } = (record ?? {}) as Partial<AlteredSet & AlteredCard>;
        if (set !== undefined) return isText(set) && isText(title);
        return [name, faction, type].every(isText) && VERSIONS.includes(v) && Array.isArray(prints) && prints.length > 0 && prints.every(isPrint);
    },
    minRecords: 2_200,
    maxBytes: 3 * 1024 * 1024,
};
