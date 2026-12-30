import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import {
    DEFAULT_GAME, gameIdentities, gameIdentity, gameOfSource, isKnownGame, ownerOfPicture, pictureGroupOf, readablePictureHosts, sourceInfo,
    sourceRelayRules,
} from "./descriptions";
import { gameModule, games, hasCatalogue, relayRules, sourceOf } from "./registry";
import { gameFolder } from "./recordedAnswers.testutil";
import { PENDING, missingProofs, type ConformanceSetup } from "./conformance.testutil";
import { FIRST_TWO } from "./conformance/setup.testutil";
import { MTG } from "./mtg/description";
import { OWN } from "./own/description";
import { POKEMON } from "./pokemon/description";
import { inventedModule } from "./invented/smallCatalogue.testutil";

/*
 * What holds for whatever games there are is told by rule, so that registering
 * a game breaks nothing here. What is about the three games every version has
 * asks for them by id.
 */
const own = gameModule(OWN);
const first = gameModule(MTG);
const second = gameModule(POKEMON);

describe("the games of this version", () => {
    it("are the same, in the same order, as modules and as plain data", () => {
        expect(games().map((game) => game.id)).toEqual(gameIdentities().map((game) => game.id));
    });

    it("start with the own game, then the games with cards to search, by name", () => {
        const [head, ...others] = games();
        expect(head.id).toBe(OWN);
        expect(others.map((game) => game.kind)).toEqual(others.map(() => "catalogue"));
        const names = others.map((game) => game.name);
        expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    });

    it("hold the three every version has, under the ids and names projects know", () => {
        expect(games().map((game) => [game.id, game.name])).toEqual(expect.arrayContaining([
            ["own-game", "My own game"], ["mtg", "Magic: The Gathering"], ["pokemon", "Pokémon"],
        ]));
    });

    it("no two games, and no two sources, have the same id", () => {
        const ids = [...games().map((game) => game.id), ...games().flatMap((game) => game.sources.map((source) => source.id))];
        expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    });

    it("every game has its conformance test", () => {
        for (const game of games()) {
            const file = path.join(folderOf(game.id), `${path.basename(folderOf(game.id))}.conformance.test.ts`);
            expect(fs.existsSync(file), `${game.id}: ${file}`).toBe(true);
            expect(fs.readFileSync(file, "utf-8")).toContain("describeGameModule(");
        }
    });

    it("no new game is registered while a part of the conformance suite is still to be written", () => {
        const registered = games().filter((game) => fs.existsSync(path.join(folderOf(game.id), "description.ts"))).map((game) => game.id);
        const early = PENDING.length > 0 ? registered.filter((id) => id !== OWN && !FIRST_TWO.includes(id)) : [];
        expect(early, `Still to be written: ${PENDING.join(", ")}`).toEqual([]);
    });

    it("the default game is one with cards to search, and a project or card that names no game gets it", () => {
        expect(gameModule(DEFAULT_GAME).kind).toBe("catalogue");
        expect(gameModule(undefined).id).toBe(DEFAULT_GAME);
        expect(gameModule(null).id).toBe(DEFAULT_GAME);
        expect(gameIdentity(undefined).id).toBe(DEFAULT_GAME);
    });

    it("a game this version does not know is a stand-in with nothing to search, and keeps its id", () => {
        const unknown = gameModule("a-later-game");
        expect(unknown.id).toBe("a-later-game");
        expect(unknown.name).toBe("a-later-game");
        expect(unknown.kind).toBe("own");
        expect(unknown.catalogue).toBeUndefined();
        expect(unknown.list).toBeUndefined();
        expect(unknown.sources).toEqual([]);
        expect(unknown.usualCardSize).toBeNull();
        expect(unknown.toCard({ ref: { game: "a-later-game", source: "", id: "" }, name: "X", set: "", number: "", lang: "en", attributes: {} }).game).toBe("a-later-game");
        expect(isKnownGame("a-later-game")).toBe(false);
        expect(hasCatalogue("a-later-game")).toBe(false);
    });

    it("says which games have cards to search", () => {
        expect(games().filter((game) => hasCatalogue(game.id))).toEqual(games().filter((game) => game.kind === "catalogue"));
        expect(hasCatalogue(first.id)).toBe(true);
        expect(hasCatalogue(second.id)).toBe(true);
        expect(hasCatalogue(own.id)).toBe(false);
    });
});

/** The folder of a game's module: its files are named after it. A game invented for tests has only test helpers there. */
function folderOf(id: string): string {
    const describes = (folder: string, file: string) => {
        const full = path.join(gameFolder(folder), file);
        return fs.existsSync(full) && fs.readFileSync(full, "utf-8").includes(`"${id}"`);
    };
    const folder = fs.readdirSync(gameFolder("")).find((name) => describes(name, "description.ts") || describes(name, "description.testutil.ts"));
    return gameFolder(folder ?? id);
}

describe("the conformance test's own setup", () => {
    // A module says it can do something and its test has nothing to try it on: the run must fail, not pass it over
    const complete: Omit<ConformanceSetup, "module"> = {
        folder: "", lists: [], lines: [], pictureSizes: [], recording: "x.json", reset: () => { }, unknownName: "x", minSpacingMs: 1,
        otherLanguage: { line: "x", lang: "fr" }, twoFacedLine: "x", cardWithTokens: { name: "x" }, searchFor: "x", importers: [],
    };
    const notOfSecond = { twoFacedLine: undefined, cardWithTokens: undefined, importers: undefined };
    const completeBulk: Omit<ConformanceSetup, "module"> = {
        ...complete, recording: undefined, reset: undefined, minSpacingMs: undefined,
        bulk: { rules: {} as NonNullable<ConformanceSetup["bulk"]>["rules"], version: "", files: {}, records: 0, allRecords: 0 },
        sharedName: { line: "x", cards: 2 }, typo: { line: "x", readAs: "x" }, landscapeLine: "x",
    };

    it("is complete when everything declared has something to try", () => {
        expect(missingProofs({ module: first, ...complete })).toEqual([]);
        expect(missingProofs({ module: second, ...complete, ...notOfSecond })).toEqual([]);
        expect(missingProofs({ module: inventedModule, ...completeBulk })).toEqual([]);
        expect(missingProofs({ module: own, folder: "" })).toEqual([]);
    });

    for (const [left, declares] of [
        ["lists", ["a catalogue"]], ["lines", ["a catalogue"]], ["unknownName", ["a catalogue"]], ["pictureSizes", ["a catalogue"]],
        ["recording", ["a catalogue asked live"]], ["reset", ["a catalogue asked live"]], ["minSpacingMs", ["a catalogue asked live"]],
        ["otherLanguage", ["languages"]], ["twoFacedLine", ["two-faced cards"]], ["cardWithTokens", ["tokens"]], ["importers", ["list links"]],
        ["searchFor", ["search", "closest", "complete", "sets", "suggest", "cardData", "enrich", "identify"]],
    ] as const) {
        it(`names what is not proved when it leaves out ${left}`, () => {
            expect(missingProofs({ module: first, ...complete, [left]: undefined })).toEqual(declares.map((what) => `${what}: ${left}`));
        });
    }

    for (const [left, declares] of [
        ["bulk", ["a catalogue that is one download"]], ["typo", ["names that several cards share"]],
        ["landscapeLine", ["a source that turns landscape files"]], ["searchFor", ["search", "sets", "suggest", "choices"]],
    ] as const) {
        it(`names what is not proved of a catalogue that is one download when it leaves out ${left}`, () => {
            expect(missingProofs({ module: inventedModule, ...completeBulk, [left]: undefined })).toEqual(declares.map((what) => `${what}: ${left}`));
        });
    }

    it("names something to try that the module does not declare", () => {
        expect(missingProofs({ module: second, ...complete })).toEqual([
            "twoFacedLine, but no two-faced cards are declared", "cardWithTokens, but no tokens are declared", "importers, but no list links are declared",
        ]);
        expect(missingProofs({ module: second, ...completeBulk, ...notOfSecond, recording: "x.json", reset: () => { }, minSpacingMs: 1 })).toEqual([
            "sharedName, but no shared names are declared", "typo, but no shared names are declared", "landscapeLine, but no source turns landscape files",
            "bulk, but the catalogue is not one download",
        ]);
        expect(missingProofs({ module: inventedModule, ...completeBulk, recording: "x.json" })).toEqual(["recording, but the catalogue is not asked live"]);
    });
});

describe("picture sources as plain data", () => {
    it("finds a source and its game by id", () => {
        const source = first.sources[0];
        expect(sourceInfo(source.id)).toEqual({ game: first.id, source: expect.objectContaining({ id: source.id, name: source.name }) });
        expect(sourceOf(source.id)?.game.id).toBe(first.id);
        expect(sourceInfo("upload-library")).toBeUndefined();
        expect(sourceInfo("cardback")).toBeUndefined();
        expect(sourceInfo(undefined)).toBeUndefined();
        expect(sourceOf("no-such-source")).toBeUndefined();
    });

    it("a new card is of the game its picture's source belongs to, else of the given game", () => {
        expect(gameOfSource(first.sources[0].id, second.id)).toBe(first.id);
        expect(gameOfSource(first.sources[1].id, second.id)).toBe(first.id);
        expect(gameOfSource(second.sources[0].id, first.id)).toBe(second.id);
        expect(gameOfSource("upload-library", second.id)).toBe(second.id);
        expect(gameOfSource("cardback", second.id)).toBe(second.id);
        expect(gameOfSource(undefined, second.id)).toBe(second.id);
    });

    it("groups pictures as a catalogue's or a community's", () => {
        expect(pictureGroupOf(first.sources[0].id)).toBe("catalogue");
        expect(pictureGroupOf(first.sources[1].id)).toBe("community");
        expect(pictureGroupOf(second.sources[0].id)).toBe("catalogue");
        expect(pictureGroupOf("upload-library")).toBeUndefined();
        expect(pictureGroupOf(null)).toBeUndefined();
    });

    it("lists the hosts a browser may read pictures from: every source's that needs no relay, and nothing else", () => {
        const direct = games().flatMap((game) => game.sources.filter((source) => !source.relay).flatMap((source) => source.hosts));
        const relayed = games().flatMap((game) => game.sources.filter((source) => source.relay).flatMap((source) => source.hosts));
        expect([...readablePictureHosts()].sort()).toEqual([...direct].sort());
        expect(readablePictureHosts()).toEqual(expect.arrayContaining(["assets.tcgdex.net", "cards.scryfall.io", "svgs.scryfall.io"]));
        expect(relayed.filter((host) => readablePictureHosts().includes(host))).toEqual([]);
    });

    it("gives the relay the rules of every source and of every site lists are imported from", () => {
        const declared = games().flatMap((game) => [...game.sources, ...game.capabilities.listImporters]).flatMap((what) => what.relay ?? []);
        expect(relayRules()).toHaveLength(declared.length);
        expect(relayRules()).toEqual(expect.arrayContaining(declared));
        expect(relayRules()).toEqual(expect.arrayContaining([...sourceRelayRules()]));
    });

    it("tells whose picture a stored id or address is", () => {
        const cases: [string | undefined, ReturnType<typeof ownerOfPicture>][] = [
            ["https://cards.scryfall.io/png/front/4/c/4cbc6901-6a4a-4d0a-83ea-7eefa3b35021.png", { game: first.id, source: first.sources[0].id }],
            ["https://cards.scryfall.io/large/front/4/c/4cbc6901.jpg?1783927506", { game: first.id, source: first.sources[0].id }],
            ["https://c1.scryfall.com/file/scryfall-cards/png/front/4/c/4cbc6901.png", { game: first.id, source: first.sources[0].id }],
            ["https://assets.tcgdex.net/en/base/base1/58/high.webp", { game: second.id, source: second.sources[0].id }],
            ["https://assets.tcgdex.net/en/sv/sv07/059/high.png", { game: second.id, source: second.sources[0].id }],
            ["1AbCdEfGhIjKlMnOpQrStUvWxYz012345", { game: first.id, source: first.sources[1].id }],
            ["/api/cards/images/mpc?id=1AbCdEfGhIjKlMnOpQrStUvWxYz012345", { game: first.id, source: first.sources[1].id }],
            ["http://localhost:3001/api/cards/images/mpc?id=1AbCdEfGhIjKlMnOpQrStUvWxYz012345&size=full", { game: first.id, source: first.sources[1].id }],
            // An upload (a hash, alone or with what the upload was declared as), a card back, another site, nothing
            ["a3f5".repeat(16), undefined],
            [`${"a3f5".repeat(16)}-std`, undefined],
            [`${"a3f5".repeat(16)}-mpc`, undefined],
            ["cardback_builtin_mtg", undefined],
            ["cardback_mpc_1AbCdEfGhIjKlMnOpQrStUvWxYz012345", undefined],
            ["https://example.org/my-card.png", undefined],
            ["https://scryfall.example.org/x.png", undefined],
            ["https://nottcgdex.net/en/base/base1/58/high.webp", undefined],
            ["", undefined],
            [undefined, undefined],
        ];
        for (const [id, owner] of cases) expect(ownerOfPicture(id), String(id)).toEqual(owner);
    });
});
