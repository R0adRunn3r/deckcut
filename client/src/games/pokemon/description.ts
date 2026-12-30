import type { GameId, GameIdentity, PictureSourceInfo, SourceId } from "../types";

export const POKEMON: GameId = "pokemon";
export const TCGDEX: SourceId = "tcgdex";

export const TCGDEX_PICTURE_HOST = "assets.tcgdex.net";

const tcgdex: PictureSourceInfo = {
    id: TCGDEX,
    name: "TCGdex",
    site: "https://tcgdex.dev",
    goodFor: "Pictures of every printing, in many languages. The bleed is added for you.",
    accent: "#e6343a",
    needsServer: false,
    bleed: "none",
    group: "catalogue",
    hosts: [TCGDEX_PICTURE_HOST],
    owns(pictureIdOrUrl) {
        if (!/^https?:\/\//i.test(pictureIdOrUrl)) return false;
        try {
            return new URL(pictureIdOrUrl).hostname.toLowerCase() === TCGDEX_PICTURE_HOST;
        } catch {
            return false;
        }
    },
    pictureId(url) {
        return url;
    },
};

const TCGDEX_LINK = { label: tcgdex.name, url: tcgdex.site };

export const pokemonIdentity: GameIdentity = {
    id: POKEMON,
    name: "Pokémon",
    knownAs: [],
    kind: "catalogue",
    usualCardSize: "standard",
    sources: [tcgdex],
    notices: {
        pictures: ["© Pokémon, Nintendo, Creatures Inc., GAME FREAK inc. Not affiliated with or endorsed by them. Pictures: ", TCGDEX_LINK, "."],
        about: [
            "Pokémon and Pokémon character names are trademarks of Nintendo. © Pokémon. © Nintendo, Creatures Inc., GAME FREAK inc. "
            + "Deckcut is not produced, endorsed or supported by, or affiliated with, Nintendo or The Pokémon Company. Card data and pictures: ", TCGDEX_LINK,
            ". Printed cards are for personal, noncommercial use at home only, not for sale.",
        ],
    },
};
