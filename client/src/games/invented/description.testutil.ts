/**
 * An invented game that uses everything a module can declare, for the tests of
 * what no registered game uses yet. It is never registered and never built
 * into the app. This file: who it is and where its pictures come from.
 */
import type { GameId, GameIdentity, PictureSourceInfo, SourceId } from "../types";

export const INVENTED: GameId = "lanterntide";
export const LANTERN_INDEX: SourceId = "lanternindex";

const PICTURES = "pictures.lantern-tide.example";
const MIRROR = "mirror.lantern-tide.example";
const DATA = "data.lantern-tide.example";

export const lanternIndex: PictureSourceInfo = {
    id: LANTERN_INDEX,
    name: "Lantern Index",
    site: "https://www.lantern-tide.example",
    goodFor: "Scans of every printing.",
    accent: "#0e7490",
    needsServer: false,
    bleed: "none",
    group: "catalogue",
    hosts: [PICTURES, MIRROR],
    owns: (address) => address.startsWith(`https://${PICTURES}/`) || address.startsWith(`https://${MIRROR}/`),
    pictureId: (url) => url,
    isSecondFace: (address) => /_back\.webp(\?|$)/.test(address),
    relay: [
        { host: PICTURES, path: "^/cards/((de|fr)/)?[A-Z0-9]+-T?[0-9]+(-A)?(_back)?\\.webp$", query: { "": "^[0-9]{1,12}$" }, gives: "picture", keep: "once", maxBytes: 4_000_000 },
        { host: MIRROR, path: "^/((de|fr)/)?[A-Z0-9]+-T?[0-9]+(-A)?(_back)?\\.webp$", gives: "picture", keep: { days: 30 }, maxBytes: 4_000_000 },
        { host: DATA, path: "^/(cards|version)\\.json$", query: { page: "^[0-9]{1,3}$" }, gives: "json", keep: { days: 1 }, maxBytes: 1_000_000, orDirect: true },
    ],
    alternatives: (address) => {
        const file = new RegExp(`^https://${PICTURES.replace(/\./g, "\\.")}/cards/([^?]+)`).exec(address)?.[1];
        return file ? [`https://${MIRROR}/${file}`] : [];
    },
    turnsLandscape: 90,
    noAi: true,
};

export const inventedIdentity: GameIdentity = {
    id: INVENTED,
    name: "Lantern Tide",
    knownAs: ["LanTide"],
    kind: "catalogue",
    // Not the size of the first two games
    usualCardSize: "japanese",
    sources: [lanternIndex],
    notices: {
        pictures: ["© Lantern Tide. Pictures: ", { label: "Lantern Index", url: "https://www.lantern-tide.example" }, "."],
        about: ["Lantern Tide and its pictures are made up for tests. Card data and pictures: ", { label: "Lantern Index", url: "https://www.lantern-tide.example" }, "."],
        sheet: "Card pictures (c) Lantern Tide",
    },
};
