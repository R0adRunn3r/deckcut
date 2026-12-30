/** Converts a Printing to ScryfallCard, the shape the import pipeline and the art window take for every game. */
import type { PrintInfo, ScryfallCard } from "../../../../shared/types";
import type { GameModule, PictureSource, Printing } from "../types";

function sourceOfPrint(module: GameModule, print: Printing): PictureSource | undefined {
    return module.sources.find((source) => source.id === print.ref.source) ?? module.sources[0];
}

export function pictureOf(module: GameModule, print: Printing, size: "thumb" | "full" = "full", face: 0 | 1 = 0): string | undefined {
    return sourceOfPrint(module, print)?.pictureUrl(print, size, face) ?? undefined;
}

/** The small picture only for sources that declare `tileWidthPx`. */
export function tilePictureOf(module: GameModule, print: Printing, face: 0 | 1 = 0): string | undefined {
    return pictureOf(module, print, sourceOfPrint(module, print)?.tileWidthPx ? "thumb" : "full", face);
}

function toPrintInfo(module: GameModule, print: Printing): PrintInfo | undefined {
    const imageUrl = pictureOf(module, print);
    if (!imageUrl) return undefined;
    return {
        imageUrl,
        thumbnailUrl: pictureOf(module, print, "thumb"),
        set: print.set,
        number: print.number,
        lang: print.lang,
        rarity: print.rarity,
    };
}

/** @param others the card's other printings, kept so the art window can list them without another request */
export function transferCard(module: GameModule, print: Printing, others?: readonly Printing[]): ScryfallCard {
    const fields = module.toCard(print);
    const front = pictureOf(module, print);
    const faces = print.faces && print.faces.length > 1 ? print.faces : undefined;
    const prints = others?.map((other) => toPrintInfo(module, other)).filter((info): info is PrintInfo => !!info);
    return {
        name: fields.name,
        imageUrls: front ? [front] : [],
        set: fields.set,
        number: fields.number,
        lang: fields.lang,
        colors: fields.colors,
        mana_cost: fields.mana_cost,
        cmc: fields.cmc,
        type_line: fields.type_line,
        rarity: fields.rarity,
        released_at: print.released,
        ...(prints && prints.length > 0 ? { prints } : {}),
        ...(faces ? {
            card_faces: faces.map((face, index) => ({
                name: face.name,
                imageUrl: pictureOf(module, print, "full", index as 0 | 1),
                thumbnailUrl: pictureOf(module, print, "thumb", index as 0 | 1),
            })),
        } : {}),
        ...(fields.token_parts ? { token_parts: fields.token_parts } : {}),
        ...(fields.needs_token !== undefined ? { needs_token: fields.needs_token } : {}),
        ...(fields.ref !== undefined ? { ref: fields.ref } : {}),
        ...(fields.variant !== undefined ? { variant: fields.variant } : {}),
        ...(fields.attributes !== undefined ? { attributes: fields.attributes } : {}),
    };
}
