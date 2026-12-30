import type { GameId, GameIdentity, PictureSourceInfo, SourceId } from "../types";

export const SORCERY: GameId = "sorcery";
export const CURIOSA: SourceId = "curiosa";

/** All cards and printings in one answer. The publisher asks clients to copy it now and then, not to query it per card. */
export const CARD_LIST = "https://api.sorcerytcg.com/api/cards";

/** Serves the files of the publisher's public Google Drive folder, by file id. */
const HOST = "lh3.googleusercontent.com";
const FILE = "[A-Za-z0-9_-]{33}";
/** Files of second faces, which their addresses do not reveal. A test checks this list against data/pictures.json. */
const SECOND_FACES = [
    "1J2Lq3AFVaHxdqaK5iUbIyyTto8rCtTCU", // 004-druid-bt-s-r
    "1DQu_GVCpUSdwmBz5FXjgfIIn1V4O_iY5", // 004-foot_soldier-bt-s-r
    "1uvHt1Y0pildrurEhnz49Wb1iTvTWAy10", // 999-druid-d-f-r
];

/** "s0": the original PNG, up to 744 px wide; "w372-rj": a JPEG 372 px wide. */
const SIZES = { full: "s0", thumb: "w372-rj" } as const;
export const SMALL_WIDTH = 372;

export const pictureAddress = (size: keyof typeof SIZES, file: string) => `https://${HOST}/d/${file}=${SIZES[size]}`;

const PATH = `/d/(${FILE})=(?:${Object.values(SIZES).join("|")})`;
const PICTURE = new RegExp(`^https://${HOST.replace(/\./g, "\\.")}${PATH}$`);

const publisher = { label: "Erik’s Curiosa", url: "https://sorcerytcg.com" };

export const curiosa: PictureSourceInfo = {
    id: CURIOSA,
    name: "Erik’s Curiosa",
    site: publisher.url,
    goodFor: "The publisher’s own pictures. The newest sets print sharp, older ones softer. The bleed is added for you.",
    accent: "#9f1239",
    needsServer: false,
    bleed: "none",
    group: "catalogue",
    hosts: [HOST],
    owns: (address) => PICTURE.test(address),
    pictureId: (url) => url,
    isSecondFace: (address) => SECOND_FACES.includes(PICTURE.exec(address)?.[1] ?? ""),
    // The publisher asks users of its pictures and card list to keep their own copies
    relay: [
        // The host serves anyone's public files: `listed` limits the relay to the folder's (relayOnly.ts)
        { host: HOST, path: `^${PATH}$`, listed: SORCERY, gives: "picture", keep: "once", maxBytes: 5_000_000 },
        { host: "api.sorcerytcg.com", path: "^/api/cards$", gives: "json", keep: { days: 1 }, maxBytes: 8_000_000, orDirect: true },
    ],
};

export const sorceryIdentity: GameIdentity = {
    id: SORCERY,
    name: "Sorcery: Contested Realm",
    knownAs: ["Sorcery"],
    kind: "catalogue",
    usualCardSize: "standard",
    sources: [curiosa],
    notices: {
        pictures: ["Unofficial fan tool. Card data and images © ", publisher, " Limited and the artists."],
        about: [
            "Unofficial fan tool. Card data and images © ", publisher, " Limited and the artists, used under the ",
            { label: "Sorcery Community Use & Copyright Policy", url: "https://sorcerytcg.com/community-use" },
            ". Not affiliated with or endorsed by Erik’s Curiosa.",
        ],
    },
};
