import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import type { CardOption } from "../../../shared/types";
import { calculateStateHash, chosenFilters, deserializeForImport, gameFromShare, gameShownByShareCards, serializeCards, serializeSettings, type SettingsInput, type ShareCard, type ShareData } from "./shareHelper";
import { useSettingsStore } from "@/store/settings";
import { explicitGameOf } from "@/games/legacy";
import { gameFolder } from "@/games/recordedAnswers.testutil";
import { addGameForTests } from "@/games/registry";
import { inventedModule } from "@/games/invented/smallCatalogue.testutil";

/**
 * A project as the version before games were stored saved it, and what that
 * version's own code made of it for sharing (settings, cards, hash, and what
 * a link made from it gives back). The file was written by running that
 * version's code; nothing in it comes from this one.
 */
interface Frozen {
    shareSettings: Record<string, unknown>;
    shareSettingsText: string;
    shareCards: unknown[];
    dfc: [number, number][];
    skipped: number;
    hash: string;
    imported: ReturnType<typeof deserializeForImport>;
}
const before = JSON.parse(fs.readFileSync(path.join(gameFolder("fixtures"), "project-before-games.json"), "utf-8")) as {
    settingsDefault: SettingsInput & Record<string, unknown>;
    settingsChanged: SettingsInput & Record<string, unknown>;
    cards: CardOption[];
    secondGameCard: CardOption;
    default: Frozen;
    changed: Frozen;
    secondGame: { shareCards: unknown[]; hash: string };
};

/** The settings as this version holds and saves them after opening a project that stored `settings`. */
function afterOpening(settings: Record<string, unknown>): SettingsInput {
    useSettingsStore.getState().loadProjectSettings(settings as never);
    const state = useSettingsStore.getState() as unknown as Record<string, unknown>;
    return JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(state).filter(([key, value]) => typeof value !== "function" && key !== "hasHydrated"))));
}

describe("sharing a project saved before games were stored", () => {
    beforeEach(() => {
        useSettingsStore.getState().loadProjectSettings({});
    });

    for (const name of ["default", "changed"] as const) {
        const settings = name === "default" ? before.settingsDefault : before.settingsChanged;
        const frozen = before[name];

        describe(`with ${name} settings`, () => {
            it("writes exactly the settings the version before wrote, key for key and in the same order", () => {
                expect(JSON.stringify(serializeSettings(settings))).toBe(frozen.shareSettingsText);
                expect(serializeSettings(settings)).not.toHaveProperty("g");
                expect(serializeSettings(settings)).not.toHaveProperty("ps");
            });

            it("writes exactly the cards the version before wrote", () => {
                const { shareCards, dfc, skipped } = serializeCards(before.cards);
                expect(shareCards).toEqual(frozen.shareCards);
                expect(dfc).toEqual(frozen.dfc);
                expect(skipped).toBe(frozen.skipped);
            });

            it("has the same hash, so a project in step with its link is not taken for an edited one", async () => {
                expect(await calculateStateHash(before.cards, settings)).toBe(frozen.hash);
            });

            it("still has the same hash after this version has opened and saved it", async () => {
                const reopened = afterOpening(settings);
                // What opening adds says nothing new: the default game, no picture source chosen beyond the old one
                expect(reopened.activeTcg).toBe("mtg");
                expect(reopened.pictureSourceByGame).toEqual({});
                expect(reopened.preferredArtSource).toBe(settings.preferredArtSource);
                expect(await calculateStateHash(before.cards, reopened)).toBe(frozen.hash);
            });

            it("still has the same hash after its cards have been made to say their game", async () => {
                const stamped = before.cards.map((card) => ({ ...card, ...explicitGameOf(card, "mtg", before.cards.find((c) => c.uuid === card.linkedFrontId)) }));
                expect(stamped.every((card) => card.game === "mtg")).toBe(true);
                expect(await calculateStateHash(stamped, afterOpening(settings))).toBe(frozen.hash);
            });

            it("a link made by the version before opens to the same cards, in the default game, with its picture source", () => {
                const link: ShareData = { v: 1, c: frozen.shareCards as ShareData["c"], dfc: frozen.dfc, st: frozen.shareSettings, skipped: frozen.skipped };
                const opened = deserializeForImport(link);
                expect(opened).toEqual(frozen.imported);
                expect(opened.cards.every((card) => card.game === undefined)).toBe(true);
                expect(gameFromShare(link.st)).toEqual({
                    activeTcg: "mtg",
                    pictureSourceByGame: { mtg: settings.preferredArtSource },
                });
            });
        });
    }

    it("changing the first game's picture source changes the key it always travelled under, and nothing else", () => {
        const reopened = afterOpening(before.settingsDefault);
        useSettingsStore.getState().setPictureSource("mtg", "mpc");
        const now = serializeSettings({ ...reopened, pictureSourceByGame: useSettingsStore.getState().pictureSourceByGame });
        expect(now).toEqual({ ...before.default.shareSettings, pas: "mpc" });
    });
});

/**
 * Links of the games there were before links named games, as text: what they
 * say, byte for byte, is what the hash of a project already shared was made of.
 */
describe("what a link says of the games there were first", () => {
    const at = (order: number, card: Partial<CardOption>): CardOption => ({ uuid: `u${order}`, name: "", order, isUserUpload: false, ...card });
    const mtgPicture = "https://cards.scryfall.io/png/front/4/c/4cbc6901.png";
    const secondPicture = "https://assets.tcgdex.net/en/base/base1/58/high.webp";
    const text = (cards: CardOption[], activeTcg: string) => {
        const { shareCards, dfc } = serializeCards(cards);
        return JSON.stringify({ c: shareCards, dfc, st: serializeSettings({ activeTcg, sortBy: "manual", filterMatchType: "partial" }, { all: cards, shared: shareCards }) });
    };

    it("the first game: a card, and a two-faced one with its second face as a picture of its own", () => {
        const cards = [
            at(10, { name: "Sol Ring", set: "c21", number: "263", imageId: mtgPicture, game: "mtg", source: "scryfall", category: "Mainboard" }),
            at(20, { name: "Delver of Secrets", set: "isd", number: "51", imageId: mtgPicture.replace("4cbc", "11bf"), game: "mtg", source: "scryfall", linkedBackId: "u21" }),
            at(21, { name: "Insectile Aberration", set: "isd", number: "51", imageId: mtgPicture.replace("front", "back"), game: "mtg", source: "scryfall", linkedFrontId: "u20", ref: "isd/51" }),
        ];
        expect(text(cards, "mtg")).toBe('{"c":[["s","c21/263",10,"Mainboard",null,"Sol Ring","https://cards.scryfall.io/png/front/4/c/4cbc6901.png"],["s","isd/51",20,null,null,"Delver of Secrets","https://cards.scryfall.io/png/front/4/c/11bf6901.png"],["s","isd/51",21,null,null,"Insectile Aberration","https://cards.scryfall.io/png/back/4/c/4cbc6901.png"]],"dfc":[[1,2]],"st":{"sb":"manual","fmt":"partial"}}');
    });

    it("the second game: its cards show it, so neither they nor the settings name it", () => {
        const cards = [
            at(10, { name: "Pikachu", set: "base1", number: "58", imageId: secondPicture, game: "pokemon", source: "tcgdex", linkedBackId: "u11" }),
            at(11, { name: "Back", imageId: "cardback_builtin_blank", source: "cardback", linkedFrontId: "u10" }),
        ];
        expect(text(cards, "pokemon")).toBe('{"c":[["s","base1/58",10,null,null,"Pikachu","https://assets.tcgdex.net/en/base/base1/58/high.webp"],["b","cardback_builtin_blank",11,null,null,"Back"]],"dfc":[[0,1]],"st":{"sb":"manual","fmt":"partial"}}');
    });

    it("the own game: named in the settings, and by a card of its own that has a set and a number, whose back brings no picture", () => {
        const cards = [
            at(10, { name: "Sol Ring", set: "c21", number: "263", imageId: mtgPicture, game: "mtg", source: "scryfall" }),
            at(20, { name: "Mine", set: "own", number: "1", imageId: "https://example.com/mine.png", game: "own-game", linkedBackId: "u21" }),
            at(21, { name: "Mine too", set: "own", number: "1", imageId: "https://example.com/back.png", game: "own-game", linkedFrontId: "u20", ref: "own/1" }),
        ];
        expect(text(cards, "own-game")).toBe('{"c":[["s","c21/263",10,null,null,"Sol Ring","https://cards.scryfall.io/png/front/4/c/4cbc6901.png"],["g","own-game::own/1",20,null,null,"Mine","https://example.com/mine.png"],["g","own-game::own/1",21,null,null,"Mine too"]],"dfc":[[1,2]],"st":{"g":"own-game","sb":"manual","fmt":"partial"}}');
    });
});

describe("what a link says of any other game", () => {
    const index = (name: string) => `https://pictures.lantern-tide.example/cards/${name}.webp`;
    const cardOf = (order: number, id: string, number: string, more: Partial<CardOption> = {}): CardOption => ({
        uuid: `u${order}`, name: `Card ${id}`, order, isUserUpload: false, set: "HB1", number, imageId: index(id), game: inventedModule.id, source: "lanternindex", ref: id, ...more,
    });
    const front = cardOf(20, "HB1-020", "020", { linkedBackId: "u21" });
    const back = cardOf(21, "HB1-020_back", "020", { linkedFrontId: "u20", ref: undefined });
    const other = cardOf(30, "HB1-020-A", "020", { linkedBackId: "u31" });
    const otherBack = cardOf(31, "HB1-020-A_back", "020", { linkedFrontId: "u30", ref: undefined });
    const cards = [cardOf(10, "HB1-001", "001"), front, back, other, otherBack];
    let remove: () => void;
    beforeEach(() => { remove = addGameForTests(inventedModule); });
    afterEach(() => remove());

    it("every card names it, though its picture's address shows it, and so do the settings; backs bring their own picture", () => {
        const { shareCards, dfc } = serializeCards(cards);
        expect(shareCards).toEqual([
            ["g", "lanterntide:lanternindex:HB1/001", 10, null, null, "Card HB1-001", index("HB1-001")],
            ["g", "lanterntide:lanternindex:HB1/020", 20, null, null, "Card HB1-020", index("HB1-020")],
            ["g", "lanterntide:lanternindex:HB1/020", 30, null, null, "Card HB1-020-A", index("HB1-020-A")],
            ["g", "lanterntide:lanternindex:HB1/020", 21, null, null, "Card HB1-020_back", index("HB1-020_back")],
            ["g", "lanterntide:lanternindex:HB1/020", 31, null, null, "Card HB1-020-A_back", index("HB1-020-A_back")],
        ]);
        expect(dfc).toEqual([[1, 3], [2, 4]]);
        // A card that does not say its game itself is told by its picture
        expect(serializeCards(cards.map((card) => ({ ...card, game: undefined }))).shareCards).toEqual(shareCards);
        expect(serializeSettings({ activeTcg: inventedModule.id }, { all: cards, shared: shareCards })).toEqual({ g: inventedModule.id });
    });

    it("comes back whole: the game, and two versions of one number each with its own picture and its own back", () => {
        const { shareCards, dfc } = serializeCards(cards);
        const { cards: opened, dfcLinks } = deserializeForImport({ v: 1, c: shareCards, dfc });
        expect(opened.every((card) => card.game === inventedModule.id && card.set === "HB1")).toBe(true);
        expect(dfcLinks.map(([a, b]) => [opened[a].imageId, opened[b].imageId])).toEqual([[front.imageId, back.imageId], [other.imageId, otherBack.imageId]]);
        expect(gameFromShare({ g: inventedModule.id }, shareCards).activeTcg).toBe(inventedModule.id);
    });

    it("so a version of the app that does not have the game takes none of its cards for the first game's", () => {
        const { shareCards } = serializeCards(cards);
        remove();
        const opened = deserializeForImport({ v: 1, c: shareCards }).cards;
        expect(opened.map((card) => card.game)).toEqual(opened.map(() => inventedModule.id));
        // Opened, saved and shared by that version, the project says the same
        expect(serializeCards(cards).shareCards).toEqual(shareCards);
        remove = () => undefined;
    });

    it("a community picture on one of its cards still travels by its file id", () => {
        expect(serializeCards([cardOf(10, "x", "001", { imageId: "1AbCdEfGhIjKlMnOpQrStUvWxYz012345", source: "mpc" })]).shareCards[0].slice(0, 2)).toEqual(["m", "1AbCdEfGhIjKlMnOpQrStUvWxYz012345"]);
    });
});

describe("what is chosen of the filters a game declares, in a link", () => {
    it("is not there when nothing is chosen: a project without it, or with none, has the hash it had", async () => {
        const nothing: SettingsInput["filterByFacet"][] = [undefined, {}, { "lanterntide.inventedType": [] }];
        for (const filterByFacet of nothing) {
            expect(JSON.stringify(serializeSettings({ ...before.settingsDefault, ...(filterByFacet ? { filterByFacet } : {}) }))).toBe(before.default.shareSettingsText);
            expect(await calculateStateHash(before.cards, { ...before.settingsDefault, ...(filterByFacet ? { filterByFacet } : {}) })).toBe(before.default.hash);
        }
        // Also once this version has opened and saved it
        const reopened = afterOpening(before.settingsDefault);
        expect(reopened.filterByFacet).toEqual({});
        expect(await calculateStateHash(before.cards, reopened)).toBe(before.default.hash);
    });

    it("is under a key of its own, the same whatever order it was chosen in, and reads back", () => {
        const st = serializeSettings({ filterByFacet: { "b.type": ["Place", "Ally"], "a.color": ["red"], "a.cost": [] } });
        expect(JSON.stringify(st)).toBe('{"ff":{"a.color":["red"],"b.type":["Ally","Place"]}}');
        expect(JSON.stringify(serializeSettings({ filterByFacet: { "a.color": ["red"], "b.type": ["Ally", "Place"] } }))).toBe(JSON.stringify(st));
        expect(chosenFilters(st.ff)).toEqual({ "a.color": ["red"], "b.type": ["Ally", "Place"] });
    });

    it("read from a link that carries anything else, is what has the right form", () => {
        for (const odd of [undefined, null, "red", 3, ["red"], { "a.color": "red" }, { "a.color": [3, null] }]) expect(chosenFilters(odd)).toEqual({});
        expect(chosenFilters({ "a.color": ["red", 3], "a.cost": { 0: "1" } })).toEqual({ "a.color": ["red"] });
    });
});

describe("sharing games", () => {
    const pikachu: CardOption = { uuid: "p1", name: "Pikachu", order: 10, isUserUpload: false, imageId: "https://assets.tcgdex.net/en/base/base1/58/high.webp", set: "base1", number: "58", game: "pokemon", source: "tcgdex" };
    const solRing: CardOption = { uuid: "m1", name: "Sol Ring", order: 20, isUserUpload: false, imageId: "https://cards.scryfall.io/png/front/4/c/4cbc6901.png", set: "c21", number: "263", game: "mtg", source: "scryfall" };

    it("a project of another game says its game; a game's first source is not written, another choice is", () => {
        expect(serializeSettings({ activeTcg: "pokemon" })).toEqual({ g: "pokemon" });
        expect(serializeSettings({ activeTcg: "pokemon", pictureSourceByGame: { pokemon: "tcgdex" } })).toEqual({ g: "pokemon" });
        expect(serializeSettings({ activeTcg: "pokemon", pictureSourceByGame: { pokemon: "tcgdex", mtg: "mpc" } })).toEqual({ g: "pokemon", pas: "mpc" });
        expect(serializeSettings({ activeTcg: "mtg", pictureSourceByGame: { "a-later-game": "its-source" } })).toEqual({ ps: { "a-later-game": "its-source" } });
    });

    it("reads the game and the sources back, and leaves out a source its game does not have", () => {
        expect(gameFromShare({ g: "pokemon", pas: "mpc" })).toEqual({ activeTcg: "pokemon", pictureSourceByGame: { mtg: "mpc" } });
        expect(gameFromShare({})).toEqual({ activeTcg: "mtg", pictureSourceByGame: {} });
        expect(gameFromShare(undefined)).toEqual({ activeTcg: "mtg", pictureSourceByGame: {} });
        expect(gameFromShare({ pas: "upload-library" })).toEqual({ activeTcg: "mtg", pictureSourceByGame: {} });
        expect(gameFromShare({ pas: "tcgdex", ps: { pokemon: "mpc", mtg: "mpc" } })).toEqual({ activeTcg: "mtg", pictureSourceByGame: { mtg: "mpc" } });
        // A game a later version has: it stays the project's game
        expect(gameFromShare({ g: "a-later-game" }).activeTcg).toBe("a-later-game");
        expect(gameFromShare({ g: "" }).activeTcg).toBe("mtg");
    });

    it("a card whose picture's address says its game is written as cards always were, and still opens in its own game", () => {
        const { shareCards } = serializeCards([pikachu, solRing]);
        expect(shareCards.map((card) => [card[0], card[1]])).toEqual([["s", "base1/58"], ["s", "c21/263"]]);

        const opened = deserializeForImport({ v: 1, c: shareCards });
        expect(opened.cards[0]).toMatchObject({ name: "Pikachu", game: "pokemon", set: "base1", number: "58", imageId: pikachu.imageId, order: 10 });
        expect(opened.cards[1]).toMatchObject({ name: "Sol Ring", set: "c21", number: "263" });
        expect(opened.cards[1]).not.toHaveProperty("game");
    });

    it("a card of the second game saved before games were stored is written exactly as the version before wrote it", () => {
        expect(serializeCards([before.secondGameCard]).shareCards).toEqual(before.secondGame.shareCards);
        // And the same card once it says its game itself (after a change of game, or imported from a link now)
        const stamped = { ...before.secondGameCard, game: "pokemon", source: "tcgdex" };
        expect(serializeCards([stamped]).shareCards).toEqual(before.secondGame.shareCards);
    });

    it("an old project holding a card of the second game keeps the hash the version before gave it", async () => {
        const cards = [...before.cards, before.secondGameCard];
        expect(await calculateStateHash(cards, before.settingsDefault)).toBe(before.secondGame.hash);
        // Also once this version has opened and saved it, and once its cards say their game
        expect(await calculateStateHash(cards, afterOpening(before.settingsDefault))).toBe(before.secondGame.hash);
        const stamped = cards.map((card) => ({ ...card, ...explicitGameOf(card, "mtg", cards.find((c) => c.uuid === card.linkedFrontId)) }));
        expect(stamped.find((card) => card.uuid === before.secondGameCard.uuid)).toMatchObject({ game: "pokemon", source: "tcgdex" });
        expect(await calculateStateHash(stamped, afterOpening(before.settingsDefault))).toBe(before.secondGame.hash);
    });

    describe("a link made by the version before for a project of second-game cards, opened again", () => {
        const link: ShareData = { v: 1, c: before.secondGame.shareCards as ShareData["c"], dfc: [], st: before.default.shareSettings };
        const remoteHash = async () => {
            const bytes = new TextEncoder().encode(JSON.stringify({ c: link.c, dfc: link.dfc || [], st: link.st || {} }));
            return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).map((b) => b.toString(16).padStart(2, "0")).join("");
        };

        it("the local copy the version before stored is in step with it, whatever game that copy stored", async () => {
            expect(await calculateStateHash([before.secondGameCard], before.settingsDefault)).toBe(await remoteHash());
            expect(await calculateStateHash([before.secondGameCard], { ...before.settingsDefault, activeTcg: "pokemon" })).toBe(await remoteHash());
            const withoutGame: Record<string, unknown> = { ...before.settingsDefault };
            delete withoutGame.activeTcg;
            expect(await calculateStateHash([before.secondGameCard], withoutGame)).toBe(await remoteHash());
        });

        it("the copy this version makes of it is in step with it too, so opening the link again does not make another copy", async () => {
            const opened = deserializeForImport(link);
            expect(opened.cards[0].game).toBe("pokemon");
            // The project the link creates: its settings as the link gives them, its card as the import stores it
            useSettingsStore.getState().loadProjectSettings(before.settingsDefault as never);
            useSettingsStore.setState(gameFromShare(link.st, link.c));
            expect(useSettingsStore.getState().activeTcg).toBe("pokemon");
            const local = afterOpening({ ...useSettingsStore.getState() } as never);
            const imported = { ...before.secondGameCard, game: opened.cards[0].game, source: "tcgdex" };
            expect(await calculateStateHash([imported], local)).toBe(await remoteHash());
            // Also for a copy that stores the default game with it
            expect(await calculateStateHash([imported], before.settingsDefault)).toBe(await remoteHash());
        });
    });

    it("a link that names no picture source stays in step where the project was made from saved defaults holding the old single preference", () => {
        const st = serializeSettings({ columns: 3, rows: 3, activeTcg: "mtg", pictureSourceByGame: {} });
        expect(st).not.toHaveProperty("pas");
        useSettingsStore.getState().loadProjectSettings({ columns: 3, rows: 3, preferredArtSource: "scryfall", activeTcg: "mtg" } as never);
        useSettingsStore.setState(gameFromShare(st));
        const stored = afterOpening({ ...useSettingsStore.getState() } as never);
        expect(stored).not.toHaveProperty("preferredArtSource");
        expect(serializeSettings(stored)).not.toHaveProperty("pas");
    });

    it("only a card that says its own game, with a picture that does not show it, is written the new way", () => {
        const odd: CardOption = { ...pikachu, imageId: "https://example.com/pikachu.png" };
        expect(serializeCards([odd]).shareCards[0].slice(0, 2)).toEqual(["g", "pokemon:tcgdex:base1/58"]);
        // Without the game on the card it is written as it always was
        expect(serializeCards([{ ...odd, game: undefined }]).shareCards[0].slice(0, 2)).toEqual(["s", "base1/58"]);
        expect(deserializeForImport({ v: 1, c: serializeCards([odd]).shareCards }).cards[0]).toMatchObject({ game: "pokemon", set: "base1", number: "58" });
    });

    describe("the project's game in a link", () => {
        const share = (cards: CardOption[]) => serializeCards(cards).shareCards;
        const settingsWith = (cards: CardOption[], activeTcg: string) => serializeSettings({ activeTcg }, { all: cards, shared: share(cards) });

        it("the game the cards' pictures show: one game, else the default", () => {
            expect(gameShownByShareCards(share([pikachu]))).toBe("pokemon");
            expect(gameShownByShareCards(share([solRing]))).toBe("mtg");
            expect(gameShownByShareCards(share([pikachu, solRing]))).toBe("mtg");
            expect(gameShownByShareCards([])).toBe("mtg");
            expect(gameShownByShareCards(undefined)).toBe("mtg");
            expect(gameShownByShareCards([["b", "cardback_builtin_mtg", 10, null, null, "Back"] as ShareCard])).toBe("mtg");
            expect(gameShownByShareCards([["g", "pokemon:tcgdex:base1/58", 10, null, null, "Pikachu", "https://example.com/p.png"] as ShareCard])).toBe("pokemon");
        });

        it("is written only when the cards do not show it, and read back the same either way", () => {
            const rows: [string, CardOption[], string, string | undefined][] = [
                ["second game, its own cards", [pikachu], "pokemon", undefined],
                ["first game, its own cards", [solRing], "mtg", undefined],
                ["second game, cards of both", [pikachu, solRing], "pokemon", "pokemon"],
                ["second game, cards of the first", [solRing], "pokemon", "pokemon"],
                ["own game, cards of the first", [solRing], "own-game", "own-game"],
                ["own game, cards of the second", [pikachu], "own-game", "own-game"],
            ];
            for (const [what, cards, game, written] of rows) {
                const st = settingsWith(cards, game);
                expect(st.g, what).toBe(written);
                expect(gameFromShare(st, share(cards)).activeTcg, what).toBe(game);
            }
        });

        it("a project that stores the default game while every card is of another opens as the game its cards show, and stays in step", () => {
            const cards = [pikachu];
            const st = settingsWith(cards, "mtg");
            expect(st).not.toHaveProperty("g");
            const opened = gameFromShare(st, share(cards)).activeTcg;
            expect(opened).toBe("pokemon");
            expect(settingsWith(cards, opened)).toEqual(st);
        });

        it("a stored game taken from another project is not written: the cards saved before show what the project is", () => {
            const old = before.cards;
            expect(serializeSettings({ ...before.settingsDefault, activeTcg: "pokemon" }, { all: old, shared: share(old) })).not.toHaveProperty("g");
            expect(JSON.stringify(serializeSettings({ ...before.settingsDefault, activeTcg: "pokemon" }, { all: old, shared: share(old) }))).toBe(before.default.shareSettingsText);
        });
    });

    it("a link made by the version before with a card of the second game opens it in its own game", () => {
        const opened = deserializeForImport({ v: 1, c: before.secondGame.shareCards as ShareData["c"] });
        expect(opened.cards[0]).toMatchObject({ name: "Pikachu", game: "pokemon", set: "base1", number: "58" });
    });

    it("a set or number with a colon or a slash in it comes back whole", () => {
        const odd: CardOption = { ...pikachu, set: "swsh12.5", number: "TG:01/30" };
        const opened = deserializeForImport({ v: 1, c: serializeCards([odd]).shareCards });
        expect(opened.cards[0]).toMatchObject({ game: "pokemon", set: "swsh12.5", number: "TG:01/30" });
    });

    it("a card of another game without a set and a number cannot be found again and is left out, like an upload", () => {
        const { shareCards } = serializeCards([{ ...pikachu, set: undefined, number: undefined }]);
        expect(shareCards).toEqual([]);
    });

    it("a community picture travels by its file id whatever the card's game says", () => {
        const { shareCards } = serializeCards([{ uuid: "c", name: "Forest", order: 1, isUserUpload: false, imageId: "1AbCdEfGhIjKlMnOpQrStUvWxYz012345", game: "mtg", source: "mpc" }]);
        expect(shareCards[0].slice(0, 2)).toEqual(["m", "1AbCdEfGhIjKlMnOpQrStUvWxYz012345"]);
    });
});
