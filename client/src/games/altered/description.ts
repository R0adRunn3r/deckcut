import type { GameId, GameIdentity, PictureSourceInfo, SourceId } from "../types";

export const ALTERED: GameId = "altered";
export const EQUINOX: SourceId = "equinox";

/** The repository commit cards.json was built from. Must be the full hash: one of the hosts takes a short one for a branch name. */
export const COMMIT = "b2640193e80120aa6dc8c0426ae7be09c3c6cc5d";

const REPOSITORY = "https://raw.githubusercontent.com/AlteredEquinox/cards-nonunique/";
/** Fallback only: the repository exceeds jsDelivr's size limit, so it intermittently refuses some files. */
const MIRROR = "https://cdn.jsdelivr.net/gh/AlteredEquinox/cards-nonunique@";
/** The publisher's site: English and French only, pictures named by card id */
const ARCHIVE = "https://www.altered.gg/cards/";
const ARCHIVE_LANGUAGES: Record<string, string> = { en_US: "en-us", fr_FR: "fr-fr" };

/**
 * `file` is "{set}/CARDS/{folder}/{language}/{file}". The card id goes in the fragment, which is never sent:
 * the file name does not identify the card, and the ARCHIVE fallback needs the id.
 */
export const pictureAddress = (file: string, id: string) => `${REPOSITORY}${COMMIT}/assets/${file}.jpg#${id}`;

const equinox = { label: "Equinox", url: "https://github.com/AlteredEquinox" };

const source: PictureSourceInfo = {
    id: EQUINOX,
    name: "Equinox card archive",
    shortName: "Equinox",
    site: equinox.url,
    goodFor: "The publisher's own pictures at print size, in five languages. The bleed is added for you.",
    accent: "#0f766e",
    needsServer: false,
    bleed: "none",
    group: "catalogue",
    hosts: ["raw.githubusercontent.com", "cdn.jsdelivr.net", "www.altered.gg"],
    owns: (address) => [REPOSITORY, MIRROR, ARCHIVE].some((place) => address.startsWith(place)),
    pictureId: (url) => url,
    alternatives: (address) => {
        if (!address.startsWith(REPOSITORY)) return [];
        const [file, id] = address.slice(REPOSITORY.length).split("#");
        const [, , set, , , language] = file.split("/");
        const archived = ARCHIVE_LANGUAGES[language];
        return [`${MIRROR}${file}`, ...(id && archived ? [`${ARCHIVE}${set}/${archived}/${id}.jpg`] : [])];
    },
    noAi: true,
};

export const alteredIdentity: GameIdentity = {
    id: ALTERED,
    name: "Altered",
    knownAs: [],
    kind: "catalogue",
    usualCardSize: "standard",
    sources: [source],
    notices: {
        pictures: ["Altered Fan Content. Not endorsed by Equinox."],
        about: [
            "Altered Fan Content. Deckcut is unofficial content created by fans of Altered. Not endorsed by Equinox. "
            + "Portions of this material are the property of Equinox. Card data and pictures: ", equinox,
            ". Lists from links: ", { label: "Altered Core", url: "https://cards.alteredcore.org" }, ".",
        ],
        // Required by the publisher's fan content policy on anything with its pictures
        sheet: "Altered Fan Content",
    },
};
