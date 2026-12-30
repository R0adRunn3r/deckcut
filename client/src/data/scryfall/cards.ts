import type { PrintInfo, ScryfallCard, TokenPart } from "../../../../shared/types";
import type { ScryfallApiCard } from "./types";

/** Related tokens of a card, deduplicated. Empty for tokens themselves; self references are dropped. */
export function extractTokenParts(card: ScryfallApiCard | null | undefined): TokenPart[] {
    if (!card?.all_parts) return [];

    if (card.layout === "token" || card.layout === "double_faced_token" || card.type_line?.toLowerCase().includes("token")) {
        return [];
    }

    const tokens = card.all_parts
        .filter((part) => part && (part.component === "token" || part.type_line?.toLowerCase().includes("token")))
        .filter((part) => part.name && part.name !== card.name)
        .map((part) => ({
            id: part.id,
            name: part.name || "",
            type_line: part.type_line,
            uri: part.uri,
        }))
        .filter((part) => part.name);

    const seen = new Set<string>();
    const unique: TokenPart[] = [];
    for (const token of tokens) {
        const key = token.id || token.name.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        unique.push(token);
    }
    return unique;
}

/** True when the card (or one of its faces) has a PNG to print from. */
export function hasPngImage(card: ScryfallApiCard): boolean {
    if (card.image_uris?.png) return true;
    return !!card.card_faces?.some((face) => face.image_uris?.png);
}

type ImportPrint = { imageUrl: string; set: string; number: string; rarity?: string; faceName?: string };

/** The requested face comes first in imageUrls; prints keep Scryfall's face order. */
export function extractCardImages(card: ScryfallApiCard, requestedFaceName?: string): {
    imageUrls: string[];
    prints: ImportPrint[];
} {
    const imageUrls: string[] = [];
    const prints: ImportPrint[] = [];

    if (card.image_uris?.png) {
        imageUrls.push(card.image_uris.png);
        prints.push({
            imageUrl: card.image_uris.png,
            set: card.set ?? "",
            number: card.collector_number ?? "",
            rarity: card.rarity,
        });
    } else if (card.card_faces) {
        const faces = card.card_faces;
        let orderedFaces = faces;
        if (requestedFaceName) {
            const requestedLower = requestedFaceName.toLowerCase();
            const requestedFace = faces.find((f) => f.name?.toLowerCase() === requestedLower);
            if (requestedFace) {
                orderedFaces = [requestedFace, ...faces.filter((f) => f.name?.toLowerCase() !== requestedLower)];
            }
        }

        for (const face of orderedFaces) {
            if (face.image_uris?.png) imageUrls.push(face.image_uris.png);
        }

        for (const face of faces) {
            if (face.image_uris?.png) {
                prints.push({
                    imageUrl: face.image_uris.png,
                    set: card.set ?? "",
                    number: card.collector_number ?? "",
                    rarity: card.rarity,
                    faceName: face.name,
                });
            }
        }
    }

    return { imageUrls, prints };
}

/**
 * The card as decklist import stores it. The requested set and number win over Scryfall's;
 * a double-faced card takes the name of the requested face, or of the front face.
 */
export function buildCardResponse(
    queryName: string,
    querySet: string | undefined,
    queryNumber: string | undefined,
    card: ScryfallApiCard,
    language: string
): ScryfallCard {
    const { imageUrls, prints } = extractCardImages(card, queryName);

    let colors = card.colors;
    let mana_cost = card.mana_cost;
    if ((!colors || !mana_cost) && card.card_faces && card.card_faces.length > 0) {
        if (!colors) colors = card.card_faces[0].colors;
        if (!mana_cost) mana_cost = card.card_faces[0].mana_cost;
    }

    const card_faces = card.card_faces?.map((face) => ({
        name: face.name ?? "",
        imageUrl: face.image_uris?.png,
    }));

    let canonicalName = card.name ?? queryName;
    if (card.card_faces && card.card_faces.length > 0) {
        const queryLower = queryName.toLowerCase();
        const matchedFace = card.card_faces.find((f) => f.name?.toLowerCase() === queryLower);
        if (matchedFace?.name) {
            canonicalName = matchedFace.name;
        } else if (card.card_faces[0].name) {
            canonicalName = card.card_faces[0].name;
        }
    }

    const token_parts = extractTokenParts(card);

    return {
        name: canonicalName,
        set: querySet || card.set,
        number: queryNumber || card.collector_number,
        lang: language,
        imageUrls,
        prints,
        colors,
        mana_cost,
        cmc: card.cmc,
        type_line: card.type_line,
        rarity: card.rarity,
        layout: card.layout,
        card_faces,
        token_parts, // [] means checked and none
        needs_token: token_parts.length > 0 || undefined,
    };
}

/** Best image of each face: png, else large, else normal. */
export function getImages(card: ScryfallApiCard): string[] {
    const imageUrls: string[] = [];
    const pick = (uris?: { png?: string; large?: string; normal?: string }) =>
        uris?.png || uris?.large || uris?.normal;

    if (card.image_uris) {
        const url = pick(card.image_uris);
        if (url) imageUrls.push(url);
    } else if (card.card_faces) {
        for (const face of card.card_faces) {
            const url = pick(face.image_uris);
            if (url) imageUrls.push(url);
        }
    }
    return imageUrls;
}

/** The card as search results and pickers show it, with a thumbnail per face. */
export function toScryfallCard(data: ScryfallApiCard): ScryfallCard {
    const name = data.name ?? "";
    const tokenParts = data.all_parts
        ?.filter((part) => part.component === "token")
        .map((part) => ({
            name: part.name ?? "",
            id: part.id,
            uri: part.uri,
        }));

    return {
        name,
        set: data.set,
        number: data.collector_number,
        imageUrls: getImages(data),
        lang: data.lang,
        colors: data.colors || data.card_faces?.[0]?.colors,
        mana_cost: data.mana_cost || data.card_faces?.[0]?.mana_cost,
        cmc: data.cmc,
        type_line: data.type_line,
        rarity: data.rarity,
        released_at: data.released_at,
        layout: data.layout,
        card_faces: data.card_faces
            ? data.card_faces.map((face, index) => ({
                name: face.name || (index === 0 ? name.split(" // ")[0] : name.split(" // ")[1]) || "",
                imageUrl: face.image_uris?.png || face.image_uris?.large || face.image_uris?.normal,
                thumbnailUrl: face.image_uris?.normal || face.image_uris?.large || face.image_uris?.png,
            }))
            : data.image_uris
                ? [{
                    name,
                    imageUrl: data.image_uris.png || data.image_uris.large || data.image_uris.normal,
                    thumbnailUrl: data.image_uris.normal || data.image_uris.large || data.image_uris.png,
                }]
                : undefined,
        token_parts: tokenParts,
        needs_token: !!(tokenParts && tokenParts.length > 0),
    };
}

/** Every print of every card, one entry per face. */
export function toPrintList(cards: ScryfallApiCard[]): PrintInfo[] {
    const prints: PrintInfo[] = [];
    for (const card of cards) {
        if (card.image_uris?.png) {
            prints.push({
                imageUrl: card.image_uris.png,
                thumbnailUrl: card.image_uris.normal || card.image_uris.large,
                set: card.set ?? "",
                number: card.collector_number ?? "",
                rarity: card.rarity,
                faceName: card.name, // the picker filters double-faced cards by face name
                lang: card.lang,
            });
        } else if (card.card_faces) {
            for (const face of card.card_faces) {
                if (face.image_uris?.png) {
                    prints.push({
                        imageUrl: face.image_uris.png,
                        thumbnailUrl: face.image_uris.normal || face.image_uris.large,
                        set: card.set ?? "",
                        number: card.collector_number ?? "",
                        rarity: card.rarity,
                        faceName: face.name,
                        lang: card.lang,
                    });
                }
            }
        }
    }
    return prints;
}
