export const IMPORT_CONFIG = {
    /** The MPC Autofill API documents no rate limit */
    MPC_SEARCH_CHUNK_SIZE: 50,

    TOKEN_ENRICH_CHUNK_SIZE: 100,

    /** Scryfall's documented maximum: https://scryfall.com/docs/api/cards/collection */
    SCRYFALL_COLLECTION_BATCH_SIZE: 75,

    /** Browsers open 6-8 connections per domain; the rest queue */
    PARALLEL_IMAGE_FETCH_SIZE: 10,

    /** Scryfall asks for 50-100 ms between requests: https://scryfall.com/docs/api */
    SCRYFALL_RATE_LIMIT_MS: 100,

    IN_FLIGHT_CACHE_TTL_MS: 60_000,

    /** Above this, old entries are cleaned up */
    MAX_IN_FLIGHT_ENTRIES: 500,
} as const;

export type ImportConfigKey = keyof typeof IMPORT_CONFIG;
