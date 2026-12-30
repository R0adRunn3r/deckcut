/** Keywords that take a value after a colon ("is:mdfc", "set:cmd"), from https://scryfall.com/docs/syntax */
export const SCRYFALL_SYNTAX_KEYWORDS = new Set([
    // Colors and Color Identity
    'c', 'color', 'id', 'identity',

    // Card Types
    't', 'type',

    // Card Text
    'o', 'oracle', 'fo', 'fulloracle', 'keyword', 'kw',

    // Mana Costs
    'm', 'mana', 'manavalue', 'mv', 'devotion', 'produces',

    // Power, Toughness, Loyalty
    'power', 'pow', 'toughness', 'tou', 'pt', 'powtou', 'loyalty', 'loy', 'defense', 'def',

    'r', 'rarity',

    // Sets and Blocks
    's', 'e', 'set', 'edition', 'cn', 'number', 'b', 'block', 'st',

    'in', 'cube',

    // Format Legality
    'f', 'format', 'banned', 'restricted',

    'usd', 'eur', 'tix', 'cheapest',

    // Artist, Flavor Text, Watermark
    'a', 'artist', 'ft', 'flavor', 'wm', 'watermark', 'illustrations', 'artists',

    'border', 'frame', 'game',

    'stamp',

    'year', 'date',

    // Tags
    'art', 'atag', 'function', 'otag',

    // Reprints
    'prints', 'paperprints', 'papersets', 'sets',

    'lang', 'language',

    // Special keywords
    'is', 'not', 'has', 'new', 'unique', 'order', 'direction', 'include', 'prefer',
    'name', // Exact name or regex
]);

export function startsWithScryfallKeyword(str: string): boolean {
    const colonIndex = str.indexOf(':');
    if (colonIndex === -1) return false;

    const prefix = str.slice(0, colonIndex).toLowerCase();
    return SCRYFALL_SYNTAX_KEYWORDS.has(prefix);
}

export function containsScryfallSyntax(query: string): boolean {
    const tokens = query.split(/\s+/);
    for (const token of tokens) {
        // Negation: "-is:mdfc"
        const cleanToken = token.startsWith('-') ? token.slice(1) : token;
        if (startsWithScryfallKeyword(cleanToken)) {
            return true;
        }
    }
    return false;
}

/** Whether every word is Scryfall syntax, with no card name mixed in. */
export function isPureScryfallQuery(query: string): boolean {
    const tokens = query.split(/\s+/);

    const nonEmptyTokens = tokens.filter(t => t.length > 0);
    if (nonEmptyTokens.length === 0) return false;

    for (const token of nonEmptyTokens) {
        const cleanToken = token.startsWith('-') ? token.slice(1) : token;
        const hasKeywordPrefix = startsWithScryfallKeyword(cleanToken);
        // "pow>=8"
        const isComparison = /^(pow|tou|cmc|mv|loy|def|usd|eur|tix|year|artists?|illustrations?|prints?|paperprints?|sets?|cn)[<>=!]/.test(cleanToken.toLowerCase());

        if (!hasKeywordPrefix && !isComparison) {
            return false;
        }
    }

    return true;
}
