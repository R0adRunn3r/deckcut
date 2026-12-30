import { ImageSource, type CardOption, type CardOverrides, type ScryfallCard } from "../../../shared/types";
import { addRemoteImage, createLinkedBackCardsBulk } from "./dbUtils";
import { undoableAddCards, type ImportStep } from "./undoableActions";
import { DEFAULT_GAME } from "@/games/descriptions";

export interface CardOrigin {
    game: string;
    source: ImageSource;
}

const DEFAULT_ORIGIN: CardOrigin = { game: DEFAULT_GAME, source: ImageSource.Scryfall };

export interface ResolvedCardData {
    cardsToAdd: (Omit<CardOption, "uuid" | "order"> & { order?: number; imageId?: string })[];
    backCardTasks: BackCardTask[];
}

export interface BackCardTask {
    /** Index in cardsToAdd */
    frontIndex: number;
    backImageId: string;
    backName: string;
    source?: ImageSource;
    hasBuiltInBleed?: boolean;
    overrides?: CardOverrides;
    usesDefaultCardback?: boolean;
    /** The printing shown on the back, when known */
    printing?: Pick<CardOption, "set" | "number" | "ref">;
}

/** The optional fields a game module sets on a printing; absent ones are left out rather than set to undefined. */
export function cardDetailsOf({ ref, variant, attributes }: ScryfallCard): Pick<CardOption, "ref" | "variant" | "attributes"> {
    return {
        ...(ref !== undefined ? { ref } : {}),
        ...(variant !== undefined ? { variant } : {}),
        ...(attributes !== undefined ? { attributes } : {}),
    };
}

/** Turns a catalogue card into `quantity` cards ready to store. Writes the image records, not the cards. */
export async function convertScryfallToCardOptions(
    card: ScryfallCard,
    quantity: number,
    options: {
        category?: string;
        isToken?: boolean;
        /** The user asked for the card by its back face's name: the cards are added flipped */
        isBackFaceImport?: boolean;
        projectId?: string;
        origin?: CardOrigin;
    } = {}
): Promise<ResolvedCardData> {
    const { category, isToken: forceToken, isBackFaceImport = false, projectId, origin = DEFAULT_ORIGIN } = options;

    const hasDfcBack = card.card_faces && card.card_faces.length > 1;
    let backImageId: string | undefined;
    let backFaceName: string | undefined;
    let frontImageUrl: string | undefined;

    if (hasDfcBack) {
        const frontFace = card.card_faces![0];
        const backFace = card.card_faces![1];
        backFaceName = backFace.name;
        frontImageUrl = frontFace.imageUrl;

        // No references yet: createLinkedBackCardsBulk adds one for each back it links
        if (backFace.imageUrl) {
            backImageId = await addRemoteImage([backFace.imageUrl], 0, origin.source);
        }
    }

    let mainImageId: string | undefined;
    if (isBackFaceImport && frontImageUrl) {
        mainImageId = await addRemoteImage([frontImageUrl], quantity, origin.source, card.prints);
    } else {
        mainImageId = await addRemoteImage(card.imageUrls ?? [], quantity, origin.source, card.prints);
    }

    const isToken = forceToken || card.type_line?.toLowerCase().includes('token') || false;

    const cardsToAdd: (Omit<CardOption, "uuid" | "order"> & { order?: number; imageId?: string })[] = [];

    for (let i = 0; i < quantity; i++) {
        cardsToAdd.push({
            name: card.name,
            set: card.set,
            number: card.number,
            lang: card.lang,
            isUserUpload: false,
            imageId: mainImageId,
            isFlipped: isBackFaceImport || undefined,
            colors: card.colors,
            cmc: card.cmc,
            type_line: card.type_line,
            rarity: card.rarity,
            mana_cost: card.mana_cost,
            token_parts: card.token_parts,
            needs_token: card.needs_token,
            isToken,
            category,
            needsEnrichment: false,  // the catalogue's data is complete
            projectId,
            source: origin.source,
            game: origin.game,
            ...cardDetailsOf(card),
        });
    }

    const backCardTasks = [];
    if (hasDfcBack && backImageId) {
        for (let i = 0; i < quantity; i++) {
            backCardTasks.push({
                frontIndex: i,
                backImageId,
                backName: backFaceName || 'Back',
                source: origin.source
            });
        }
    }

    return { cardsToAdd, backCardTasks };
}

export async function persistResolvedCards(
    data: ResolvedCardData,
    options: { startOrder?: number; step?: ImportStep } = {}
) {
    if (data.cardsToAdd.length === 0) return [];

    const added = await undoableAddCards(data.cardsToAdd, options.startOrder !== undefined || options.step ? options : undefined);

    if (data.backCardTasks.length > 0) {
        await createLinkedBackCardsBulk(
            data.backCardTasks.map(task => ({
                frontUuid: added[task.frontIndex].uuid,
                backImageId: task.backImageId,
                backName: task.backName,
                options: { source: task.source, hasBuiltInBleed: task.hasBuiltInBleed, usesDefaultCardback: task.usesDefaultCardback, overrides: task.overrides, printing: task.printing }
            }))
        );
    }

    return added;
}
