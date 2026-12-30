/**
 * Whether a project made from a share link has been changed since its import. Two comparisons:
 * - `lastSyncedHash`: only what a link can hold of a project
 * - `lastSyncedContent`: everything stored, uploads and all settings included. During an import,
 *   `linkImport` does the same for each card. Only a project unchanged by this test may be replaced or deleted.
 * Both describe what the import produced, which can differ from the link's content (`lastSyncedLink`):
 * the sender's uploads and own card backs, for example, are not in the link.
 */
import { db, type Project } from "@/db";
import { PROJECT_SETTINGS_DEFAULTS } from "@/store/settings";
import type { CardOption } from "../../../shared/types";
import { calculateStateHash, hashOfState, type SettingsInput, type ShareData } from "./shareHelper";

/** Comparable with calculateStateHash. */
export function linkHash(data: ShareData): Promise<string> {
    return hashOfState({ c: data.c, dfc: data.dfc ?? [], st: data.st ?? {} });
}

/**
 * Card fields that change without the user: those the app fills in later, and `order`, which
 * rebalancing rewrites (the sequence of the cards is compared instead).
 */
const NOT_COMPARED: ReadonlySet<string> = new Set<keyof CardOption>(["token_parts", "needs_token", "needsEnrichment", "enrichmentRetryCount", "enrichmentNextRetryAt", "order"]);

/** Fields for which false equals undefined: preparing a picture sets hasBuiltInBleed to false */
const NO_IS_NOTHING: ReadonlySet<string> = new Set<keyof CardOption>(["isFlipped", "hasBuiltInBleed"]);

/** Stable JSON: sorted keys, no undefined values. */
function textOf(value: unknown): string {
    return JSON.stringify(value, (_key, part: unknown) => (
        part && typeof part === "object" && !Array.isArray(part)
            ? Object.fromEntries(Object.entries(part).filter(([, inner]) => inner !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
            : part
    ));
}

/** Only the fields the user can change; empty for a missing card. */
function textOfCard(card: CardOption | undefined): string {
    return card ? textOf(Object.fromEntries(Object.entries(card).filter(([field, value]) => !NOT_COMPARED.has(field) && (value || !NO_IS_NOTHING.has(field))))) : "";
}

/** Without default values, because a project stores all its settings only once it has been opened, and without the zoom. */
function textOfSettings(settings: unknown): string {
    const defaults: Record<string, unknown> = PROJECT_SETTINGS_DEFAULTS;
    return textOf(Object.fromEntries(Object.entries(settings ?? {}).filter(([name, value]) => name !== "zoom" && textOf(value) !== textOf(defaults[name]))));
}

const LANES = [0x9e3779b1, 0x85ebca77, 0xc2b2ae3d, 0x27d4eb2f] as const;

/** Synchronous 128-bit hash, because an IndexedDB transaction cannot wait for crypto.subtle. Not cryptographic. */
export function fingerprint(text: string): string {
    const lanes = LANES.map((factor, lane) => factor ^ (text.length + lane));
    for (let i = 0; i < text.length; i++) {
        const unit = text.charCodeAt(i);
        for (let lane = 0; lane < lanes.length; lane++) {
            const mixed = Math.imul(lanes[lane] ^ unit, LANES[lane]);
            lanes[lane] = mixed ^ (mixed >>> (13 + lane));
        }
    }
    return lanes.map((lane) => (lane >>> 0).toString(16).padStart(8, "0")).join("");
}

/** Fingerprints of a card's two sides, to detect changes. */
export const sidesOf = (front: CardOption, back: CardOption | undefined) => ({ front: fingerprint(textOfCard(front)), back: fingerprint(textOfCard(back)) });

export const hashOfSettings = (settings: unknown): string => fingerprint(textOfSettings(settings));

/** The settings that differ from `before`. */
export function changesTo<T extends object>(settings: T, before: object): Partial<T> {
    return Object.fromEntries(Object.entries(settings).filter(([name, value]) => textOf(value) !== textOf(before[name as keyof typeof before]))) as Partial<T>;
}

const cardsOf = (projectId: string) => db.cards.where("projectId").equals(projectId).toArray();

/** Fronts with their backs, in page order; `strays` are backs that no front links to. */
function inOrder(cards: readonly CardOption[]) {
    const byId = new Map(cards.map((card) => [card.uuid, card]));
    const pairs = cards
        .filter((card) => !card.linkedFrontId)
        .sort((a, b) => a.order - b.order || (a.uuid < b.uuid ? -1 : 1))
        .map((front) => ({ front, back: front.linkedBackId ? byId.get(front.linkedBackId) : undefined }));
    const paired = new Set(pairs.flatMap(({ front, back }) => (back ? [front.uuid, back.uuid] : [front.uuid])));
    return { pairs, strays: cards.filter((card) => !paired.has(card.uuid)) };
}

/** Everything stored of a project, as comparable text. */
export async function contentOf(project: Pick<Project, "id" | "settings">): Promise<string> {
    const { pairs, strays } = inOrder(await cardsOf(project.id));
    return [...pairs.flatMap(({ front, back }) => [textOfCard(front), textOfCard(back)]), ...strays.map(textOfCard).sort(), textOfSettings(project.settings)].join("\n");
}

/** Hash of what a link can hold of the project. */
async function carriedHash(project: Pick<Project, "id" | "settings">): Promise<string> {
    return calculateStateHash(await cardsOf(project.id), project.settings as SettingsInput);
}

/** The sync fields for a project whose current state is what its import produced. */
export async function producedState(project: Project, link: string): Promise<Pick<Project, "lastSyncedHash" | "lastSyncedLink" | "lastSyncedContent">> {
    return { lastSyncedHash: await carriedHash(project), lastSyncedLink: link, lastSyncedContent: fingerprint(await contentOf(project)) };
}

/**
 * Whether the stored cards, backs, order and settings are exactly what the link's import wrote.
 * The app must not replace or delete a project by itself when this is false. Call it inside the
 * transaction (over cards and projects) that acts on the answer.
 */
export async function isUntouched(project: Project): Promise<boolean> {
    const { linkImport } = project;
    if (!linkImport) return !!project.lastSyncedContent && project.lastSyncedContent === fingerprint(await contentOf(project));

    if (!(linkImport.settings ?? [hashOfSettings(linkImport.madeWith)]).includes(hashOfSettings(project.settings))) return false;
    const { pairs, strays } = inOrder(await cardsOf(project.id));
    if (strays.length > 0 || pairs.length !== Object.keys(linkImport.cards).length) return false;
    const asWritten = pairs.every(({ front, back }) => {
        const written = linkImport.cards[front.uuid];
        const now = sidesOf(front, back);
        return written && written.front === now.front && written.back === now.back;
    });
    const place = new Map(pairs.map(({ front }) => [front.uuid, front.order]));
    const places = linkImport.order.flatMap((entry) => place.get(linkImport.done[entry] || linkImport.waiting[entry]) ?? []);
    return asWritten && places.every((at, i) => i === 0 || places[i - 1] <= at);
}

/**
 * What to do with the project a link made earlier, when the link is opened again:
 * - "open": link and project still match: open the project
 * - "complete": the import is unfinished: add what is missing
 * - "refresh": the link has changed and the project has not: replace it with the new version
 * - "copy": the project was changed here: keep it and make another one
 */
export async function standingOf(project: Project, link: string): Promise<"open" | "complete" | "refresh" | "copy"> {
    if (project.linkImport?.link === link) return "complete";
    if (!project.linkImport) {
        const carried = await carriedHash(project);
        if (carried === link) return "open";
        if (!project.lastSyncedHash || project.lastSyncedHash !== carried) return "copy";
        if (project.lastSyncedLink === link) return "open";
    }
    return await isUntouched(project) ? "refresh" : "copy";
}
