import { ImageSource, type CardInfo, type CardOption, type CardOverrides } from "../../../shared/types";
import { communitySource, isSecondFacePicture, ownerOfPicture, sourceInfo } from "@/games/descriptions";
import { gameModule } from "@/games/registry";
import { pictureOf } from "@/games/shared/transfer";
import type { GameId } from "@/games/types";
import { addRemoteImage } from "./dbUtils";
import { usableCardback } from "./cardbackLibrary";
import { getMpcAutofillImageUrl } from "./mpcAutofillApi";
import { useSettingsStore } from "@/store/settings";

export type LinkedBackRequest = Pick<CardInfo, "linkedBackImageId" | "linkedBackName" | "linkedBackSet" | "linkedBackNumber" | "linkedBackGame" | "linkedBackOverrides">;

export interface LinkedBack {
    imageId: string;
    name: string;
    source: ImageSource;
    hasBuiltInBleed: boolean | undefined;
    overrides?: CardOverrides;
    /** The back follows the project's default card back when that changes */
    usesDefaultCardback?: boolean;
    /** The picture's printing, when the entry gives it */
    printing?: Pick<CardOption, "set" | "number" | "ref">;
}

export function asksForBack(request: LinkedBackRequest): boolean {
    return !!request.linkedBackImageId || (!!request.linkedBackSet && !!request.linkedBackNumber);
}

/** Null when the back is not available here (from another user's library, or a printing not found): the card then keeps the default back. */
export async function resolveLinkedBack(request: LinkedBackRequest, game: GameId): Promise<LinkedBack | null> {
    const { linkedBackImageId: imageId, linkedBackSet: set, linkedBackNumber: number, linkedBackOverrides: overrides } = request;
    const name = request.linkedBackName || "Back";
    const shared = overrides ? { overrides } : {};

    if (imageId?.startsWith("cardback_")) {
        const cardback = await usableCardback(imageId, name);
        const usesDefaultCardback = cardback?.id === useSettingsStore.getState().defaultCardbackId;
        return cardback && { imageId: cardback.id, name: cardback.name, source: ImageSource.Cardback, hasBuiltInBleed: cardback.hasBuiltInBleed, usesDefaultCardback, ...shared };
    }

    const printing = set && number ? { set, number } : undefined;
    let address: string | undefined;
    if (imageId) {
        address = /^https?:\/\//i.test(imageId) ? imageId : getMpcAutofillImageUrl(imageId);
    } else if (printing) {
        address = await pictureOfPrinting(request.linkedBackGame ?? game, printing);
    }
    if (!address) return null;

    // A bare file id belongs to the community source
    const source = ownerOfPicture(imageId ?? address)?.source ?? ownerOfPicture(address)?.source ?? communitySource()?.id;
    if (!source) return null;
    // The reference is added when the back is linked
    const stored = await addRemoteImage([address], 0, source);
    if (!stored) return null;
    return {
        imageId: stored,
        name,
        source,
        hasBuiltInBleed: sourceInfo(source)?.source.bleed === "built-in",
        ...shared,
        ...(printing ? {
            printing: {
                ...printing,
                // Set and number do not identify the picture when the entry gave its address
                ...(imageId ? { ref: `${printingId(request.linkedBackGame ?? game, printing)}${isSecondFacePicture(address) ? "/back" : ""}` } : {}),
            },
        } : {}),
    };
}

function printingId(game: GameId, { set, number }: { set: string; number: string }): string {
    return gameModule(game).catalogue?.printingId(set, number) ?? `${set}/${number}`;
}

async function pictureOfPrinting(game: GameId, { set, number }: { set: string; number: string }): Promise<string | undefined> {
    const module = gameModule(game);
    const source = module.sources[0];
    if (!module.catalogue?.complete || !source) return undefined;
    try {
        const print = await module.catalogue.complete(
            { ref: { game: module.id, source: source.id, id: printingId(game, { set, number }) }, name: "", set, number, lang: "en", attributes: {} },
            { lang: "en", options: {}, preferredSets: [] },
        );
        return pictureOf(module, print);
    } catch (e) {
        console.warn(`[linkedBack] Could not find the back ${set}/${number}`, e);
        return undefined;
    }
}
