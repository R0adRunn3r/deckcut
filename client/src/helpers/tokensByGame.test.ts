import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardOption } from "../../../shared/types";

vi.mock("@/data/scryfall", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/data/scryfall")>()),
    fetchTokenParts: vi.fn(),
}));

import { fetchTokenParts } from "@/data/scryfall";
import { db } from "@/db";
import { useProjectStore } from "@/store/projectStore";
import { useSettingsStore } from "@/store/settings";
import { ImportOrchestrator } from "./ImportOrchestrator";

const SCRYFALL = "https://cards.scryfall.io/png/front/4/c/4cbc6901.png";
const TCGDEX = "https://assets.tcgdex.net/en/base/base1/58/high.webp";
const UPLOAD = `${"a3f5".repeat(16)}-std`;

const card = (uuid: string, extra: Partial<CardOption>): CardOption =>
    ({ uuid, name: uuid, order: 10, isUserUpload: false, projectId: "p", ...extra });

/** The cards a project can hold, by what they are */
const CARDS = {
    firstGame: card("first", { name: "Krenko, Mob Boss", imageId: SCRYFALL, game: "mtg", source: "scryfall", set: "ddt", number: "52" }),
    firstGameOld: card("first-old", { name: "Avenger of Zendikar", imageId: SCRYFALL, source: "scryfall" }),
    secondGame: card("second", { name: "Pikachu", imageId: TCGDEX, game: "pokemon", source: "tcgdex" }),
    secondGameOld: card("second-old", { name: "Mewtwo", imageId: TCGDEX, source: "scryfall" }),
    ownUpload: card("own-upload", { name: "Llanowar Elves", imageId: UPLOAD, isUserUpload: true, game: "own-game", source: "upload-library" }),
    oldUpload: card("old-upload", { name: "Dragon Fodder", imageId: UPLOAD, isUserUpload: true, source: "upload-library" }),
    back: card("back", { name: "Back", imageId: "cardback_builtin_mtg", source: "cardback", linkedFrontId: "first" }),
};

async function project(game: string, cards: CardOption[]) {
    await db.cards.clear();
    await db.cards.bulkAdd(cards.map((c) => ({ ...c })));
    useProjectStore.setState({ currentProjectId: "p" });
    useSettingsStore.getState().loadProjectSettings({ activeTcg: game } as never);
}

const asked = () => vi.mocked(fetchTokenParts).mock.calls.flatMap(([cards]) => cards.map((c) => c.name)).sort();

describe("the tokens of a project's cards, by each card's own game", () => {
    beforeEach(() => {
        vi.mocked(fetchTokenParts).mockReset();
        vi.mocked(fetchTokenParts).mockImplementation(async (cards) =>
            cards.map((c) => ({ name: c.name, token_parts: c.name === "Krenko, Mob Boss" ? [{ name: "Goblin", uri: "https://api.scryfall.com/cards/tddt/9" }] : [] })));
    });
    afterEach(() => { vi.restoreAllMocks(); });

    const all = Object.values(CARDS);
    const rows: [string, string[]][] = [
        // The first game has tokens: its cards are asked about, and old cards that follow the project
        ["mtg", ["Avenger of Zendikar", "Dragon Fodder", "Krenko, Mob Boss"]],
        // In a project of a game without tokens only the cards that are of the first game themselves
        ["pokemon", ["Avenger of Zendikar", "Krenko, Mob Boss"]],
        ["own-game", ["Avenger of Zendikar", "Krenko, Mob Boss"]],
        ["a-later-game", ["Avenger of Zendikar", "Krenko, Mob Boss"]],
    ];

    it.each(rows)("in a project of %s the catalogue with tokens is asked about exactly its own cards", async (game, expected) => {
        await project(game, all);
        await ImportOrchestrator.enrichTokenData();
        expect(asked()).toEqual(expected);
        // What it said is kept on the card; the others are left as they were
        expect((await db.cards.get("first"))?.token_parts).toEqual([{ name: "Goblin", uri: "https://api.scryfall.com/cards/tddt/9" }]);
        expect(await db.cards.get("second")).toEqual(CARDS.secondGame);
        expect(await db.cards.get("own-upload")).toEqual(CARDS.ownUpload);
        expect(await db.cards.get("back")).toEqual(CARDS.back);
    });

    it("an upload of the own game named like a real card causes no request, no token and no card", async () => {
        await project("own-game", [CARDS.ownUpload]);
        const process = vi.spyOn(ImportOrchestrator, "process").mockResolvedValue({ finished: Promise.resolve() });
        const onNoTokens = vi.fn();

        const tokens = await ImportOrchestrator.importMissingTokens({ onNoTokens });

        expect(fetchTokenParts).not.toHaveBeenCalled();
        expect(tokens).toEqual([]);
        expect(onNoTokens).toHaveBeenCalled();
        expect(process).not.toHaveBeenCalled();
        expect(await db.cards.toArray()).toEqual([CARDS.ownUpload]);
    });

    it("tokens a card already names are imported only for a card of a game that has tokens", async () => {
        const goblin = [{ name: "Goblin", uri: "https://api.scryfall.com/cards/tddt/9" }];
        await project("own-game", [{ ...CARDS.ownUpload, token_parts: goblin, needs_token: true }]);
        const process = vi.spyOn(ImportOrchestrator, "process").mockResolvedValue({ finished: Promise.resolve() });
        expect(await ImportOrchestrator.importMissingTokens({})).toEqual([]);
        expect(process).not.toHaveBeenCalled();
    });

    it("the tokens of a first-game card in a project of another game are looked up in the card's game", async () => {
        await project("pokemon", [CARDS.firstGame, CARDS.secondGame]);
        const process = vi.spyOn(ImportOrchestrator, "process").mockResolvedValue({ finished: Promise.resolve() });

        const tokens = await ImportOrchestrator.importMissingTokens({});

        expect(tokens).toEqual([{ name: "Goblin", set: "tddt", number: "9", quantity: 1, isToken: true, game: "mtg" }]);
        expect(process.mock.calls[0][0]).toEqual(tokens);
    });

    it("in a project of the first game the tokens are entries of the project's game, as they always were", async () => {
        await project("mtg", [CARDS.firstGame]);
        vi.spyOn(ImportOrchestrator, "process").mockResolvedValue({ finished: Promise.resolve() });
        expect(await ImportOrchestrator.importMissingTokens({})).toEqual([{ name: "Goblin", set: "tddt", number: "9", quantity: 1, isToken: true }]);
    });
});
