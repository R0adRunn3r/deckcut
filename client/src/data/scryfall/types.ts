/** The fields Deckcut reads from Scryfall API responses. See https://scryfall.com/docs/api */

export interface ScryfallImageUris {
    png?: string;
    large?: string;
    normal?: string;
    small?: string;
}

export interface ScryfallApiCardFace {
    name?: string;
    image_uris?: ScryfallImageUris;
    colors?: string[];
    mana_cost?: string;
    type_line?: string;
}

export interface ScryfallRelatedCard {
    object?: string;
    id?: string;
    component?: string; // "token", "combo_piece", "meld_part", ...
    name?: string;
    type_line?: string;
    uri?: string;
}

export interface ScryfallApiCard {
    id?: string;
    name?: string;
    oracle_id?: string;
    image_uris?: ScryfallImageUris;
    image_status?: string; // "highres_scan" | "lowres" | "placeholder" | "missing"
    card_faces?: ScryfallApiCardFace[];
    colors?: string[];
    mana_cost?: string;
    cmc?: number;
    type_line?: string;
    layout?: string;
    rarity?: string;
    set?: string;
    set_name?: string;
    collector_number?: string;
    lang?: string;
    released_at?: string;
    /** True for printings that exist only in digital products (Arena, MTGO). */
    digital?: boolean;
    promo?: boolean;
    all_parts?: ScryfallRelatedCard[];
}

export interface ScryfallList<T> {
    object: "list";
    data: T[];
    has_more?: boolean;
    next_page?: string | null;
    total_cards?: number;
}

export interface ScryfallCollectionResponse {
    object: "list";
    data: ScryfallApiCard[];
    not_found?: Array<{ name?: string; set?: string; collector_number?: string }>;
}

export interface ScryfallCatalog {
    object: "catalog";
    data: string[];
}

export interface ScryfallApiSet {
    id: string;
    code: string;
    name: string;
    released_at?: string;
    icon_svg_uri: string;
    set_type: string;
    card_count: number;
    digital: boolean;
}

/** One identifier for POST /cards/collection. */
export type CollectionIdentifier =
    | { set: string; collector_number: string }
    | { name: string; set: string }
    | { name: string };
