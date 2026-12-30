import type { CardInfo } from "./streamCards";
import { batchSearchMpcAutofill, type MpcAutofillCard, getMpcAutofillImageUrl } from "./mpcAutofillApi";
import { parseMpcCardName } from "./mpcUtils";
import { useUserPreferencesStore } from "../store";
import { debugLog } from "./debug";
import { normalizeDfcName } from "../../../shared/cardNameUtils";

export interface MpcMatchResult {
    info: CardInfo;
    mpcCard: MpcAutofillCard;
    imageUrl: string;
}

/** The best MPC picture for each card that has one, by name and the user's favourites. */
export async function findBestMpcMatches(
    infos: CardInfo[],
): Promise<MpcMatchResult[]> {

    // MPC searches tokens and cards separately
    const tokenInfos = infos.filter(info => info.isToken);
    const cardInfos = infos.filter(info => !info.isToken);

    const nameToTokenInfos = new Map<string, CardInfo[]>();
    const nameToCardInfos = new Map<string, CardInfo[]>();

    for (const info of tokenInfos) {
        const normalized = normalizeDfcName(info.name);
        if (!nameToTokenInfos.has(normalized)) {
            nameToTokenInfos.set(normalized, []);
        }
        nameToTokenInfos.get(normalized)!.push(info);
    }

    for (const info of cardInfos) {
        const normalized = normalizeDfcName(info.name);
        if (!nameToCardInfos.has(normalized)) {
            nameToCardInfos.set(normalized, []);
        }
        nameToCardInfos.get(normalized)!.push(info);
    }

    const uniqueTokenNames = Array.from(nameToTokenInfos.keys());
    const uniqueCardNames = Array.from(nameToCardInfos.keys());

    const prefs = useUserPreferencesStore.getState().preferences;
    const favSources = new Set(prefs?.favoriteMpcSources || []);
    const favTags = new Set(prefs?.favoriteMpcTags || []);
    const minDpi = prefs?.favoriteMpcDpi || 0; // 0: no filter

    const [tokenResults, cardResults] = await Promise.all([
        uniqueTokenNames.length > 0
            ? batchSearchMpcAutofill(uniqueTokenNames, 'TOKEN')
            : {} as Record<string, MpcAutofillCard[]>,
        uniqueCardNames.length > 0
            ? batchSearchMpcAutofill(uniqueCardNames, 'CARD')
            : {} as Record<string, MpcAutofillCard[]>,
    ]);

    debugLog('[MPC Match] Filters:', {
        favoriteSources: Array.from(favSources),
        favoriteTags: Array.from(favTags),
        minDpi,
    });
    if (uniqueTokenNames.length > 0) {
        debugLog('[MPC Match] Searching for tokens:', uniqueTokenNames);
    }
    if (uniqueCardNames.length > 0) {
        debugLog('[MPC Match] Searching for cards:', uniqueCardNames);
    }

    const matches: MpcMatchResult[] = [];

    for (const info of infos) {
        const normalizedName = normalizeDfcName(info.name);
        const results = info.isToken
            ? tokenResults[normalizedName]
            : cardResults[normalizedName];

        if (results && results.length > 0) {
            const best = pickBestMpcCard(results, favSources, favTags, info.name, minDpi);
            if (best) {
                matches.push({
                    info,
                    mpcCard: best,
                    imageUrl: getMpcAutofillImageUrl(best.identifier)
                });
            }
        }
    }

    return matches;
}
/** Either face of a double-faced name counts, on both sides: "Peter Parker" matches "Peter Parker // Amazing Spider-man". */
function isExactNameMatch(cardName: string, queryName: string): boolean {
    const cardLower = cardName.toLowerCase().trim();
    const queryLower = queryName.toLowerCase().trim();

    if (cardLower === queryLower) return true;

    if (cardLower.includes(' // ')) {
        const [front, back] = cardLower.split(' // ').map(s => s.trim());
        if (queryLower === front || queryLower === back) return true;
    }

    if (queryLower.includes(' // ')) {
        const [front, back] = queryLower.split(' // ').map(s => s.trim());
        if (cardLower === front || cardLower === back) return true;
    }

    return false;
}

/** Higher is better. */
function scoreMpcCard(
    card: MpcAutofillCard,
    favSources: Set<string>,
    favTags: Set<string>,
    queryName?: string,
    favDpi: number = 0
): number {
    let score = 0;

    if (queryName) {
        const cardBaseName = parseMpcCardName(card.name);
        if (isExactNameMatch(cardBaseName, queryName)) {
            score += 100;
        }
    }

    if (favSources.has(card.sourceName)) score += 10;

    if (favDpi > 0 && (card.dpi || 0) >= favDpi) score += 8;

    if (card.tags?.some(t => favTags.has(t))) score += 5;

    // Tiebreaker, scaled down so that it cannot outweigh the rest
    score += card.dpi / 10000;

    return score;
}

/**
 * The best-scoring card among those with the exact name that match at least one favourite (source,
 * tag or dpi). Each of the two filters is skipped when no card passes it.
 */
export function pickBestMpcCard(
    cards: MpcAutofillCard[],
    favSources: Set<string>,
    favTags: Set<string>,
    queryName?: string,
    minDpi: number = 0
): MpcAutofillCard | null {
    if (cards.length === 0) return null;

    let candidates = cards;
    if (queryName) {
        const exactMatches = cards.filter(c => {
            const cardBaseName = parseMpcCardName(c.name);
            return isExactNameMatch(cardBaseName, queryName);
        });
        if (exactMatches.length > 0) {
            candidates = exactMatches;
        }
    }

    const hasSourceFilter = favSources.size > 0;
    const hasTagFilter = favTags.size > 0;
    const hasDpiFilter = minDpi > 0;

    let filtered = candidates;

    if (hasSourceFilter || hasTagFilter || hasDpiFilter) {
        const matchesAnyPreference = candidates.filter(c => {
            const passesSource = hasSourceFilter && favSources.has(c.sourceName);
            const passesTag = hasTagFilter && c.tags?.some(t => favTags.has(t));
            const passesDpi = hasDpiFilter && (c.dpi || 0) >= minDpi;
            return passesSource || passesTag || passesDpi;
        });

        if (matchesAnyPreference.length > 0) {
            filtered = matchesAnyPreference;
            debugLog(`[MPC Match] Cards matching at least one preference: ${filtered.length} from ${candidates.length}`);
        } else {
            debugLog(`[MPC Match] No cards match any preferences, using all ${candidates.length} candidates`);
        }
    }

    const scored = filtered.map(c => ({
        card: c,
        score: scoreMpcCard(c, favSources, favTags, queryName, minDpi)
    }));
    scored.sort((a, b) => b.score - a.score);

    const top5 = scored.slice(0, 5);
    debugLog(`[MPC Match] Query: "${queryName}" - Total candidates: ${cards.length}, After filters: ${filtered.length}`);
    if (top5.length > 0) {
        debugLog('[MPC Match] Top candidates:', top5.map(s => ({
            name: s.card.name,
            source: s.card.sourceName,
            tags: s.card.tags?.join(', ') || '',
            dpi: s.card.dpi,
            score: s.score.toFixed(2),
            isExactMatch: queryName ? isExactNameMatch(parseMpcCardName(s.card.name), queryName) : false,
        })));
    }

    return scored.length > 0 ? scored[0].card : null;
}

/** The card fields that follow from an MPC picture. */
export function parseMpcCardLogic(mpcCard: MpcAutofillCard, originalCardName?: string) {
    const mpcName = mpcCard.name || "";
    const baseNameMatch = mpcName.match(/^([^([{\r\n]+)/);
    const cardName = baseNameMatch ? baseNameMatch[1].trim() : (mpcName || originalCardName || "");

    return {
        name: cardName,
        hasBuiltInBleed: true,
        needsEnrichment: true
    };
}
