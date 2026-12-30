import { describe, expect, it } from "vitest";
import type { CardOption } from "../../../shared/types";
import { explicitGameOf, gameOfCard, gamesInProject, isEarlyGame, projectGameOf, projectGameOfCards, sourceOfCard, sourceOfImage, storedPictureSource } from "./legacy";

/**
 * Records as the app saved them before a card said its game: every picture
 * with an address was labelled with the first game's catalogue, the second
 * game's included (a version-22 database upgrade did the same to older ones).
 */
const SCRYFALL_PICTURE = "https://cards.scryfall.io/png/front/4/c/4cbc6901-6a4a-4d0a-83ea-7eefa3b35021.png";
const TCGDEX_LIST_PICTURE = "https://assets.tcgdex.net/en/base/base1/58/high.webp";
const TCGDEX_WINDOW_PICTURE = "https://assets.tcgdex.net/en/sv/sv07/059/high.png";
const MPC_FILE = "1AbCdEfGhIjKlMnOpQrStUvWxYz012345";
const UPLOAD = `${"a3f5".repeat(16)}-std`;

const base = { order: 10, isUserUpload: false, projectId: "p1" };

const oldCards: Record<string, CardOption> = {
    magicFromList: { ...base, uuid: "1", name: "Sol Ring", imageId: SCRYFALL_PICTURE, set: "c21", number: "263", lang: "en", source: "scryfall" },
    secondGameFromList: { ...base, uuid: "2", name: "Pikachu", imageId: TCGDEX_LIST_PICTURE, set: "base1", number: "58", lang: "en", source: "scryfall", type_line: "Pokemon", colors: ["Lightning"] },
    secondGameFromArtWindow: { ...base, uuid: "3", name: "Mewtwo", imageId: TCGDEX_WINDOW_PICTURE, source: "scryfall" },
    communityPicture: { ...base, uuid: "4", name: "Forest", imageId: MPC_FILE, source: "mpc", hasBuiltInBleed: true },
    upload: { ...base, uuid: "5", name: "My card", imageId: UPLOAD, isUserUpload: true, source: "upload-library" },
    lookupFailed: { ...base, uuid: "6", name: "Sol Rign", lookupError: "Card not found on Scryfall." },
    beforeSourcesWereStored: { ...base, uuid: "7", name: "Swamp", imageId: SCRYFALL_PICTURE },
    pictureFromElsewhere: { ...base, uuid: "8", name: "Odd", imageId: "https://example.org/odd.png", source: "scryfall" },
    twoFacedBack: { ...base, uuid: "9", name: "Insectile Aberration", imageId: SCRYFALL_PICTURE, source: "scryfall", linkedFrontId: "1" },
    cardBack: { ...base, uuid: "10", name: "Back", imageId: "cardback_builtin_mtg", source: "cardback", linkedFrontId: "2", usesDefaultCardback: true },
    waitingForCommunityPicture: { ...base, uuid: "11", name: "Island", source: "mpc" },
};

describe("the games there were before links named them", () => {
    it("are three, for good: any other is named, one of a later version included", () => {
        expect(["own-game", "mtg", "pokemon"].every(isEarlyGame)).toBe(true);
        expect(["fab", "a-later-game", ""].some(isEarlyGame)).toBe(false);
    });
});

describe("the game of a card saved before cards said their game", () => {
    const table: [keyof typeof oldCards, { inMagicProject: string; inSecondGameProject: string; source: string | undefined }][] = [
        ["magicFromList", { inMagicProject: "mtg", inSecondGameProject: "mtg", source: "scryfall" }],
        ["secondGameFromList", { inMagicProject: "pokemon", inSecondGameProject: "pokemon", source: "tcgdex" }],
        ["secondGameFromArtWindow", { inMagicProject: "pokemon", inSecondGameProject: "pokemon", source: "tcgdex" }],
        ["communityPicture", { inMagicProject: "mtg", inSecondGameProject: "mtg", source: "mpc" }],
        ["upload", { inMagicProject: "mtg", inSecondGameProject: "pokemon", source: "upload-library" }],
        ["lookupFailed", { inMagicProject: "mtg", inSecondGameProject: "pokemon", source: undefined }],
        ["beforeSourcesWereStored", { inMagicProject: "mtg", inSecondGameProject: "mtg", source: "scryfall" }],
        ["pictureFromElsewhere", { inMagicProject: "mtg", inSecondGameProject: "pokemon", source: "scryfall" }],
        ["waitingForCommunityPicture", { inMagicProject: "mtg", inSecondGameProject: "pokemon", source: "mpc" }],
    ];

    for (const [name, expected] of table) {
        it(`${name}: ${expected.inMagicProject} in a project of the first game, ${expected.inSecondGameProject} in one of the second; source ${expected.source}`, () => {
            const card = oldCards[name];
            expect(gameOfCard(card, "mtg")).toBe(expected.inMagicProject);
            expect(gameOfCard(card, "pokemon")).toBe(expected.inSecondGameProject);
            expect(sourceOfCard(card)).toBe(expected.source);
        });
    }

    it("a linked back is of its front's game when the front is at hand, whatever its own picture says", () => {
        expect(gameOfCard(oldCards.cardBack, "mtg", oldCards.secondGameFromList)).toBe("pokemon");
        expect(gameOfCard(oldCards.twoFacedBack, "pokemon", oldCards.magicFromList)).toBe("mtg");
        // Without the front: a card back follows the project, a face with a catalogue's picture says its game itself
        expect(gameOfCard(oldCards.cardBack, "pokemon")).toBe("pokemon");
        expect(gameOfCard(oldCards.twoFacedBack, "pokemon")).toBe("mtg");
    });

    it("an upload is never taken for a game's picture, whatever its id looks like", () => {
        expect(gameOfCard({ imageId: MPC_FILE, isUserUpload: true }, "pokemon")).toBe("pokemon");
        expect(sourceOfCard({ imageId: MPC_FILE, isUserUpload: true, source: "upload-library" })).toBe("upload-library");
    });

    it("reading changes nothing in the record", () => {
        for (const card of Object.values(oldCards)) {
            const before = JSON.stringify(card);
            gameOfCard(card, "pokemon");
            sourceOfCard(card);
            explicitGameOf(card, "pokemon");
            expect(JSON.stringify(card)).toBe(before);
        }
    });
});

const COMMUNITY_ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz012345";

describe("a card that says its game", () => {
    it("is taken at its word, about its game and about its source", () => {
        const card: CardOption = { ...base, uuid: "n1", name: "Pikachu", imageId: TCGDEX_LIST_PICTURE, game: "pokemon", source: "tcgdex" };
        expect(gameOfCard(card, "mtg")).toBe("pokemon");
        expect(sourceOfCard(card)).toBe("tcgdex");
        // Also when the game is not what its picture would say, or one this version does not know
        expect(gameOfCard({ ...card, game: "mtg" }, "pokemon")).toBe("mtg");
        expect(gameOfCard({ ...card, game: "a-later-game" }, "mtg")).toBe("a-later-game");
        expect(sourceOfCard({ ...card, game: "a-later-game", source: "a-later-source" })).toBe("a-later-source");
        // An upload and a card back are what the card says, whatever their id looks like
        expect(sourceOfCard({ ...card, isUserUpload: true, imageId: COMMUNITY_ID, source: "upload-library" })).toBe("upload-library");
        expect(sourceOfCard({ ...card, imageId: "cardback_builtin_mtg", source: "cardback" })).toBe("cardback");
    });

    it("but a picture of one source labelled as another's (a community picture put on a back that was already there) is what its address says", () => {
        const back: CardOption = { ...base, uuid: "b1", name: "Back", game: "mtg", source: "scryfall", imageId: COMMUNITY_ID };
        expect(sourceOfCard(back)).toBe("mpc");
        expect(sourceOfCard({ ...back, source: undefined })).toBe("mpc");
        expect(sourceOfCard({ ...back, imageId: "https://example.org/x.png" })).toBe("scryfall");
    });

    it("what is written to make an old card say its game is the game it reads as, and its real source", () => {
        expect(explicitGameOf(oldCards.secondGameFromList, "mtg")).toEqual({ game: "pokemon", source: "tcgdex" });
        expect(explicitGameOf(oldCards.magicFromList, "pokemon")).toEqual({ game: "mtg", source: "scryfall" });
        expect(explicitGameOf(oldCards.upload, "pokemon")).toEqual({ game: "pokemon", source: "upload-library" });
        expect(explicitGameOf(oldCards.lookupFailed, "pokemon")).toEqual({ game: "pokemon", source: undefined });
        expect(explicitGameOf(oldCards.cardBack, "mtg", oldCards.secondGameFromList)).toEqual({ game: "pokemon", source: "cardback" });
    });
});

describe("the real source of a picture record", () => {
    const table: [Parameters<typeof sourceOfImage>[0], string | undefined][] = [
        [{ id: TCGDEX_LIST_PICTURE, sourceUrl: TCGDEX_LIST_PICTURE, source: "scryfall" }, "tcgdex"],
        [{ id: TCGDEX_WINDOW_PICTURE, sourceUrl: TCGDEX_WINDOW_PICTURE, source: "tcgdex" }, "tcgdex"],
        [{ id: SCRYFALL_PICTURE, sourceUrl: SCRYFALL_PICTURE, source: "scryfall" }, "scryfall"],
        [{ id: MPC_FILE, sourceUrl: `/api/cards/images/mpc?id=${MPC_FILE}`, source: "mpc" }, "mpc"],
        [{ id: MPC_FILE, source: "mpc" }, "mpc"],
        [{ id: UPLOAD, source: "upload-library" }, "upload-library"],
        [{ id: "cardback_builtin_mtg", source: "cardback" }, "cardback"],
        [{ id: "https://example.org/odd.png", sourceUrl: "https://example.org/odd.png", source: "scryfall" }, "scryfall"],
        [{ id: SCRYFALL_PICTURE }, "scryfall"],
        [{ id: UPLOAD }, undefined],
        [null, undefined],
        [undefined, undefined],
    ];
    for (const [image, expected] of table) {
        it(`${JSON.stringify(image)?.slice(0, 90)} → ${expected}`, () => {
            expect(sourceOfImage(image)).toBe(expected);
        });
    }
});

describe("the game of a project, from its saved settings", () => {
    const table: [unknown, string][] = [
        [{}, "mtg"],
        [{ columns: 3, rows: 3 }, "mtg"],
        [{ activeTcg: "mtg" }, "mtg"],
        [{ activeTcg: "pokemon" }, "pokemon"],
        // A game this version does not know stays the project's game
        [{ activeTcg: "a-later-game" }, "a-later-game"],
        [{ activeTcg: "" }, "mtg"],
        [{ activeTcg: null }, "mtg"],
        [{ activeTcg: 7 }, "mtg"],
        [null, "mtg"],
        [undefined, "mtg"],
    ];
    for (const [settings, expected] of table) {
        it(`${JSON.stringify(settings)} → ${expected}`, () => {
            expect(projectGameOf(settings as Parameters<typeof projectGameOf>[0])).toBe(expected);
        });
    }
});

describe("the picture source a project's settings choose for a game", () => {
    const table: [unknown, string, string | undefined][] = [
        // The single preference of a project saved before sources were chosen per game: the first game's
        [{ preferredArtSource: "mpc" }, "mtg", "mpc"],
        [{ preferredArtSource: "scryfall" }, "mtg", "scryfall"],
        [{ preferredArtSource: "mpc" }, "pokemon", undefined],
        [{ preferredArtSource: "mpc" }, "a-later-game", undefined],
        // The map wins over it
        [{ preferredArtSource: "mpc", pictureSourceByGame: { mtg: "scryfall" } }, "mtg", "scryfall"],
        [{ preferredArtSource: "mpc", pictureSourceByGame: { pokemon: "tcgdex" } }, "mtg", "mpc"],
        [{ pictureSourceByGame: { pokemon: "tcgdex" } }, "pokemon", "tcgdex"],
        [{ pictureSourceByGame: { pokemon: "tcgdex" } }, "mtg", undefined],
        // Nothing chosen, or nothing usable
        [{}, "mtg", undefined],
        [{ pictureSourceByGame: {} }, "mtg", undefined],
        [{ pictureSourceByGame: { mtg: "" }, preferredArtSource: "" }, "mtg", undefined],
        [{ pictureSourceByGame: "mpc", preferredArtSource: 3 }, "mtg", undefined],
        [{ pictureSourceByGame: { mtg: 5 } }, "mtg", undefined],
        [null, "mtg", undefined],
        [undefined, "pokemon", undefined],
    ];
    for (const [settings, game, expected] of table) {
        it(`${JSON.stringify(settings)} for ${game} → ${expected}`, () => {
            expect(storedPictureSource(settings as Parameters<typeof storedPictureSource>[0], game)).toBe(expected);
        });
    }

    it("reading leaves the old preference where it is", () => {
        const settings = { preferredArtSource: "mpc" };
        storedPictureSource(settings, "mtg");
        expect(settings).toEqual({ preferredArtSource: "mpc" });
    });
});

describe("the games a project's controls have to serve", () => {
    const scryfall = { imageId: "https://cards.scryfall.io/png/front/4/c/4cbc6901.png", isUserUpload: false };
    const tcgdex = { imageId: "https://assets.tcgdex.net/en/base/base1/58/high.webp", isUserUpload: false };
    const upload = { imageId: `${"a3f5".repeat(16)}-std`, isUserUpload: true };

    it("the project's game first, then the games of its cards, each once", () => {
        expect(gamesInProject("pokemon", [])).toEqual(["pokemon"]);
        expect(gamesInProject("pokemon", [tcgdex, upload])).toEqual(["pokemon"]);
        expect(gamesInProject("pokemon", [tcgdex, { ...scryfall, game: "mtg" }, scryfall, upload])).toEqual(["pokemon", "mtg"]);
        expect(gamesInProject("own-game", [{ ...upload, game: "own-game" }, scryfall])).toEqual(["own-game", "mtg"]);
        expect(gamesInProject("mtg", [scryfall, { ...scryfall, game: "a-later-game" }])).toEqual(["mtg", "a-later-game"]);
    });

    it("a linked back is not looked at: it follows its front", () => {
        expect(gamesInProject("pokemon", [{ imageId: "cardback_builtin_mtg", isUserUpload: false, linkedFrontId: "f", game: "mtg" }])).toEqual(["pokemon"]);
    });
});

describe("the game of a project whose stored game may have been taken from another project", () => {
    type Card = Pick<CardOption, "game" | "imageId" | "isUserUpload">;
    const scryfall: Card = { imageId: "https://cards.scryfall.io/png/front/4/c/4cbc6901.png", isUserUpload: false };
    const community: Card = { imageId: "1AbCdEfGhIjKlMnOpQrStUvWxYz012345", isUserUpload: false };
    const tcgdex: Card = { imageId: "https://assets.tcgdex.net/en/base/base1/58/high.webp", isUserUpload: false };
    const upload: Card = { imageId: `${"a3f5".repeat(16)}-std`, isUserUpload: true };
    const uploadAtACatalogueAddress: Card = { imageId: "https://assets.tcgdex.net/en/base/base1/4/high.webp", isUserUpload: true };
    const back: Card = { imageId: "cardback_builtin_mtg", isUserUpload: false };
    const failed: Card = { isUserUpload: false };
    const elsewhere: Card = { imageId: "https://example.com/picture.png", isUserUpload: false };

    const rows: [string, string, Card[], string][] = [
        // It fires: every card told by its picture is of one game, and that is not the stored one
        ["first game's cards under the second game", "pokemon", [scryfall, scryfall], "mtg"],
        ["catalogue and community pictures of the first game", "pokemon", [scryfall, community], "mtg"],
        ["one such card among uploads, backs and failed lookups", "pokemon", [upload, back, failed, scryfall, elsewhere], "mtg"],
        ["second game's cards under the first game", "mtg", [tcgdex, tcgdex, upload], "pokemon"],
        // It does not: the cards agree with what is stored
        ["first game's cards under the first game", "mtg", [scryfall, community, upload], "mtg"],
        ["second game's cards under the second game", "pokemon", [tcgdex], "pokemon"],
        // It does not: no card is told by its picture
        ["no cards at all", "pokemon", [], "pokemon"],
        ["only uploads, backs, failed lookups and pictures from elsewhere", "pokemon", [upload, back, failed, elsewhere], "pokemon"],
        ["an upload is never evidence, wherever its picture is", "mtg", [uploadAtACatalogueAddress, upload], "mtg"],
        // It does not: cards of two games
        ["cards of two games", "pokemon", [scryfall, tcgdex], "pokemon"],
        ["cards of two games, stored the other way", "mtg", [tcgdex, scryfall, scryfall, scryfall], "mtg"],
        // It does not: the stored game was never one to be taken from another project
        ["an own-game project holding only cards of a game", "own-game", [scryfall, scryfall], "own-game"],
        ["a project of a game from a later version", "a-later-game", [tcgdex], "a-later-game"],
        // It does not: the cards say their own game, so they were made (or the game was chosen) since
        ["cards that name their game, all of another game than stored", "pokemon", [{ ...scryfall, game: "mtg" }, { ...community, game: "mtg" }], "pokemon"],
        ["cards that name a game their picture does not show", "pokemon", [{ ...tcgdex, game: "mtg" }], "pokemon"],
        // Mixed old and new: one card of the stored game is enough for it, whatever the others are
        ["three cards that name the stored game and an old one of another", "pokemon", [{ ...tcgdex, game: "pokemon" }, { ...tcgdex, game: "pokemon" }, { ...tcgdex, game: "pokemon" }, scryfall], "pokemon"],
        ["one card that names the stored game among old ones of another", "pokemon", [scryfall, scryfall, { ...tcgdex, game: "pokemon" }, scryfall], "pokemon"],
        ["the same, the other way round", "mtg", [tcgdex, { ...scryfall, game: "mtg" }, tcgdex], "mtg"],
        ["an upload that names the stored game", "pokemon", [scryfall, { ...upload, game: "pokemon" }], "pokemon"],
        ["a card back that names the stored game", "pokemon", [scryfall, { ...back, game: "pokemon" }], "pokemon"],
        // Old cards and cards made since agree on another game
        ["old cards of the first game, and new ones that name it", "pokemon", [scryfall, { ...community, game: "mtg" }, { ...upload, game: "mtg" }], "mtg"],
        // They do not agree
        ["old cards of one game, new ones that name a third", "pokemon", [scryfall, { ...upload, game: "own-game" }], "pokemon"],
        ["old cards of two games, new ones of one", "pokemon", [scryfall, tcgdex, { ...scryfall, game: "mtg" }], "pokemon"],
    ];

    it.each(rows)("%s: stored %s", (_what, stored, cards, expected) => {
        expect(projectGameOfCards(stored, cards)).toBe(expected);
        // The order of the cards changes nothing
        expect(projectGameOfCards(stored, [...cards].reverse())).toBe(expected);
    });

    it("a project that stores no game is read as the default one first, then by the same rule", () => {
        expect(projectGameOfCards(projectGameOf({}), [scryfall])).toBe("mtg");
        expect(projectGameOfCards(projectGameOf({}), [tcgdex])).toBe("pokemon");
        expect(projectGameOfCards(projectGameOf({}), [])).toBe("mtg");
    });
});

