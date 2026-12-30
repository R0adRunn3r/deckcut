export type MpcCardType = 'CARD' | 'CARDBACK' | 'TOKEN';

/**
 * Artifact types (Scryfall's /catalog/artifact-types) that are also token names: an MPC search for
 * these must cover both CARD and TOKEN.
 */
export const TOKEN_TYPE_COLLISIONS = new Set([
    'blood', 'clue', 'food', 'gold', 'incubator', 'junk', 'map', 'powerstone', 'treasure',
]);

export interface ParsedTokenQuery {
    /** Without the prefix */
    query: string;
    hasTokenPrefix: boolean;
    cardType: MpcCardType;
}

/** "t:treasure" and "t:token human soldier" search for tokens. */
export function parseTokenQuery(rawQuery: string): ParsedTokenQuery {
    const trimmed = rawQuery.trim();

    const tokenPrefixMatch = trimmed.match(/^t:(.*)/i);

    if (tokenPrefixMatch) {
        let innerQuery = tokenPrefixMatch[1].trim();

        if (innerQuery.toLowerCase().startsWith('token ')) {
            innerQuery = innerQuery.slice(6).trim();
        }

        return {
            query: innerQuery,
            hasTokenPrefix: true,
            cardType: 'TOKEN',
        };
    }

    return {
        query: trimmed,
        hasTokenPrefix: false,
        cardType: 'CARD',
    };
}

export function isTokenCard(typeLine?: string): boolean {
    if (!typeLine) return false;
    return typeLine.toLowerCase().includes('token');
}

export function detectMpcCardType(cardData?: { type_line?: string }): MpcCardType {
    if (cardData && isTokenCard(cardData.type_line)) {
        return 'TOKEN';
    }
    return 'CARD';
}

/** A token prefix in the query wins over the card's own type. */
export function buildMpcSearchParams(
    rawQuery: string,
    cardData?: { type_line?: string }
): { query: string; cardType: MpcCardType } {
    const parsed = parseTokenQuery(rawQuery);

    if (parsed.hasTokenPrefix) {
        return {
            query: parsed.query,
            cardType: 'TOKEN',
        };
    }

    const detectedType = detectMpcCardType(cardData);

    return {
        query: parsed.query,
        cardType: detectedType,
    };
}
