/**
 * TCGdex client.
 * - Names go through the GraphQL endpoint, 20 per request; each name's answer is cached for a day.
 * - If GraphQL fails, the REST endpoint is asked name by name; its short answers need one more request for details.
 * - In an outage, cached answers are used even when expired, and everything else fails at once.
 *
 * TCGdex's exact name filter is case-sensitive, so the loose one (substring) is used and callers match names.
 */
import { CatalogueError, DAY_MS, createPacedClient, isAbortError } from "../shared/pacedClient";

export const TCGDEX_API = "https://api.tcgdex.net/v2";
export const TCGDEX_GRAPHQL = `${TCGDEX_API}/graphql`;

export const NAMES_PER_REQUEST = 20;
export const REQUEST_SPACING_MS = 150;
/** Upper bound for all requests of one group of names, retries and waits included. */
export const GROUP_PATIENCE_MS = 20_000;

const CARD_TTL_MS = 7 * DAY_MS;
const ABBREVIATION_TTL_MS = 7 * DAY_MS;

/** App language code to TCGdex language code. */
const LANGUAGE_CODES: Readonly<Record<string, string>> = {
    en: "en", fr: "fr", es: "es", it: "it", pt: "pt", de: "de", nl: "nl", pl: "pl", ru: "ru",
    ja: "ja", ko: "ko", zhs: "zh-cn", zht: "zh-tw", id: "id", th: "th",
};

export const TCGDEX_LANGUAGES: readonly { code: string; label: string }[] = [
    { code: "en", label: "English" },
    { code: "fr", label: "French" },
    { code: "es", label: "Spanish" },
    { code: "it", label: "Italian" },
    { code: "pt", label: "Portuguese" },
    { code: "de", label: "German" },
    { code: "nl", label: "Dutch" },
    { code: "pl", label: "Polish" },
    { code: "ru", label: "Russian" },
    { code: "ja", label: "Japanese" },
    { code: "ko", label: "Korean" },
    { code: "zhs", label: "Simplified Chinese" },
    { code: "zht", label: "Traditional Chinese" },
    { code: "id", label: "Indonesian" },
    { code: "th", label: "Thai" },
];

/** Accepts an app code or a TCGdex code (stored cards carry the latter); falls back to English. */
export function tcgdexLanguage(code: string | undefined): string {
    const wanted = (code ?? "en").toLowerCase();
    return LANGUAGE_CODES[wanted] ?? Object.values(LANGUAGE_CODES).find((own) => own === wanted) ?? "en";
}

export interface TcgdexCard {
    id: string;
    localId: string;
    name: string;
    /** Picture URL without size and format; absent when TCGdex has none. */
    image?: string | null;
    rarity?: string | null;
    category?: string | null;
    types?: string[] | null;
    set?: { id: string; name: string } | null;
    /** Set on answers of the REST list endpoint, which has only id, name and picture. */
    short?: boolean;
}

export interface TcgdexSet {
    id: string;
    name: string;
    releaseDate?: string | null;
    serie?: { id: string } | null;
    cardCount?: { total?: number | null } | null;
}

export type NamedCards = { cards: TcgdexCard[] } | { error: CatalogueError };

/** Failures shared by all the lookups of one list, so that a failing endpoint is not asked again. */
export interface AskSession {
    /** TCGdex is unusable: only cached answers from here on. */
    outage?: CatalogueError;
    /** GraphQL failed where REST answered: go straight to REST. */
    combinedBroken?: boolean;
    detailsUnavailable?: boolean;
    abbreviationsUnavailable?: boolean;
}

const client = createPacedClient({
    name: "TCGdex",
    minSpacingMs: REQUEST_SPACING_MS,
    keyPrefixes: [`GET ${TCGDEX_API}/`, `POST ${TCGDEX_API}/`, "tcgdex "],
});

const CARD_FIELDS = "id localId name image rarity category types set { id name }";

interface GraphQlAnswer<T> {
    data?: T | null;
    errors?: { message?: string }[];
}

function checkGraphQl(answer: GraphQlAnswer<unknown>): void {
    if (answer?.errors?.length) {
        throw new CatalogueError("server", `TCGdex: ${answer.errors[0]?.message ?? "the query failed"}`);
    }
    if (!answer || typeof answer !== "object" || !("data" in answer)) {
        throw new CatalogueError("server", "TCGdex sent an answer that could not be read");
    }
}

function nameKey(name: string, lang: string): string {
    return `tcgdex cards ${lang} ${name.trim().toLowerCase()}`;
}

function namesQuery(count: number, lang: string): string {
    const variables = Array.from({ length: count }, (_, i) => `$f${i}: CardsFilters`).join(", ");
    const fields = Array.from({ length: count }, (_, i) => `c${i}: cards(filters: $f${i}) @locale(lang: "${lang}") { ${CARD_FIELDS} }`).join(" ");
    return `query(${variables}) { ${fields} }`;
}

/** At least 1 ms, so that a passed deadline fails at once. */
const patienceLeft = (deadline: number) => Math.max(1, deadline - Date.now());

async function askCombined(names: readonly string[], lang: string, deadline: number, signal?: AbortSignal): Promise<TcgdexCard[][]> {
    const variables: Record<string, { name: string }> = {};
    names.forEach((name, i) => { variables[`f${i}`] = { name }; });
    const answer = await client.post<GraphQlAnswer<Record<string, (TcgdexCard | null)[] | null>>>(
        TCGDEX_GRAPHQL,
        { query: namesQuery(names.length, lang), variables },
        { signal, ttlMs: 0, check: checkGraphQl, patienceMs: patienceLeft(deadline) },
    );
    return names.map((_, i) => (answer.data?.[`c${i}`] ?? []).filter((card): card is TcgdexCard => !!card));
}

async function askPlain(name: string, lang: string, deadline: number, signal?: AbortSignal): Promise<TcgdexCard[]> {
    const url = `${TCGDEX_API}/${lang}/cards?name=${encodeURIComponent(name)}`;
    const cards = await client.get<TcgdexCard[]>(url, { signal, notFoundValue: [], patienceMs: patienceLeft(deadline) });
    return (Array.isArray(cards) ? cards : []).map((card) => ({ ...card, short: true }));
}

/**
 * Every card whose name contains each given name, keyed by the name as given. `lang` is a TCGdex code.
 * Catalogue failures are reported per name; an abort throws. Updates `session` on failures.
 */
export async function cardsNamed(names: readonly string[], lang: string, signal?: AbortSignal, session: AskSession = {}): Promise<Map<string, NamedCards>> {
    const result = new Map<string, NamedCards>();
    const missing: { name: string; kept?: TcgdexCard[] }[] = [];

    for (const name of new Set(names)) {
        const kept = await client.peek<TcgdexCard[]>(nameKey(name, lang));
        if (kept?.fresh) result.set(name, { cards: kept.data });
        else missing.push({ name, kept: kept?.data });
    }

    const withoutAsking = (item: { name: string; kept?: TcgdexCard[] }, error: CatalogueError) => {
        result.set(item.name, item.kept ? { cards: item.kept } : { error });
    };

    for (let start = 0; start < missing.length; start += NAMES_PER_REQUEST) {
        const group = missing.slice(start, start + NAMES_PER_REQUEST);
        if (session.outage) {
            for (const item of group) withoutAsking(item, session.outage);
            continue;
        }
        const deadline = Date.now() + GROUP_PATIENCE_MS;
        let combinedFailure: CatalogueError | undefined;
        if (!session.combinedBroken) {
            try {
                const answers = await askCombined(group.map((item) => item.name), lang, deadline, signal);
                for (let i = 0; i < group.length; i++) {
                    await client.keep(nameKey(group[i].name, lang), answers[i], DAY_MS);
                    result.set(group[i].name, { cards: answers[i] });
                }
                continue;
            } catch (error) {
                if (isAbortError(error)) throw error;
                if (!(error instanceof CatalogueError)) throw error;
                if (error.kind === "network" && typeof navigator !== "undefined" && navigator.onLine === false) {
                    // Device offline: the plain endpoint would fail the same way
                    session.outage = error;
                    for (const item of group) withoutAsking(item, error);
                    continue;
                }
                combinedFailure = error;
            }
        }

        for (const item of group) {
            if (!session.outage && Date.now() >= deadline) {
                session.outage = combinedFailure ?? new CatalogueError("network", "TCGdex did not answer in time");
            }
            if (session.outage) {
                withoutAsking(item, session.outage);
                continue;
            }
            try {
                result.set(item.name, { cards: await askPlain(item.name, lang, deadline, signal) });
                session.combinedBroken = true;
            } catch (error) {
                if (isAbortError(error)) throw error;
                const failed = error instanceof CatalogueError ? error : new CatalogueError("network", String(error));
                if (failed.isOutage) session.outage = failed;
                withoutAsking(item, failed);
            }
        }
    }

    return result;
}

export async function cardDetail(id: string, lang: string, signal?: AbortSignal, session: AskSession = {}): Promise<TcgdexCard> {
    const url = `${TCGDEX_API}/${lang}/cards/${encodeURIComponent(id)}`;
    const onlyKept = !!session.outage || !!session.detailsUnavailable;
    try {
        return await client.get<TcgdexCard>(url, { signal, ttlMs: CARD_TTL_MS, onlyKept, patienceMs: GROUP_PATIENCE_MS });
    } catch (error) {
        if (!onlyKept && error instanceof CatalogueError && error.isOutage) session.detailsUnavailable = true;
        throw error;
    }
}

/** Ids of the sets with an official abbreviation ("SVI" is sv01). GraphQL has no abbreviations, so each takes its own request. */
export async function setsAbbreviated(abbreviation: string, signal?: AbortSignal, session: AskSession = {}): Promise<string[]> {
    // The filter is case-sensitive and abbreviations are in capitals
    const url = `${TCGDEX_API}/en/sets?abbreviation.official=eq:${encodeURIComponent(abbreviation.toUpperCase())}`;
    const onlyKept = !!session.outage || !!session.abbreviationsUnavailable;
    try {
        const sets = await client.get<Pick<TcgdexSet, "id">[]>(url, { signal, ttlMs: ABBREVIATION_TTL_MS, notFoundValue: [], onlyKept, patienceMs: GROUP_PATIENCE_MS });
        return Array.isArray(sets) ? sets.map((set) => set.id) : [];
    } catch (error) {
        if (!onlyKept && error instanceof CatalogueError && error.isOutage) session.abbreviationsUnavailable = true;
        throw error;
    }
}

/** Every set. The REST fallback has no release date or series. */
export async function allSets(lang: string, signal?: AbortSignal, session: AskSession = {}): Promise<TcgdexSet[]> {
    const onlyKept = !!session.outage;
    const deadline = Date.now() + GROUP_PATIENCE_MS;
    try {
        const answer = await client.post<GraphQlAnswer<{ sets?: (TcgdexSet | null)[] | null }>>(
            TCGDEX_GRAPHQL,
            { query: `{ sets @locale(lang: "${lang}") { id name releaseDate serie { id } cardCount { total } } }` },
            { signal, check: checkGraphQl, onlyKept, patienceMs: patienceLeft(deadline) },
        );
        return (answer.data?.sets ?? []).filter((set): set is TcgdexSet => !!set);
    } catch (error) {
        if (isAbortError(error) || !(error instanceof CatalogueError)) throw error;
        const sets = await client.get<TcgdexSet[]>(`${TCGDEX_API}/${lang}/sets`, { signal, notFoundValue: [], onlyKept, patienceMs: patienceLeft(deadline) });
        return Array.isArray(sets) ? sets : [];
    }
}

export function resetTcgdexForTests(): void {
    client.resetForTests();
}
