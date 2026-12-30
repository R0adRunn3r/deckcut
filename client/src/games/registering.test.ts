/**
 * Registering a game breaks no shared test: the tests that read every game
 * there is are run here again with one more game among them, one that uses
 * everything a module can declare.
 */
import { afterAll, describe, expect, it } from "vitest";
import { inventedModule } from "./invented/smallCatalogue.testutil";
import { inventedIdentity } from "./invented/description.testutil";
import { gameIdentities, ownerOfPicture, readablePictureHosts } from "./descriptions";
import { addGameForTests, gameModule, games, hasCatalogue, relayRules, sourceOf } from "./registry";

const before = games().map((game) => game.id);
const rulesBefore = relayRules().map((rule) => rule.host);
const remove = addGameForTests(inventedModule);
afterAll(remove);

describe("with one more game registered", () => {
    it("it is among the games in its place, as a module and as plain data", () => {
        // Where its name comes, after the own game; the others as they were
        const [own, ...named] = games();
        expect(own.id).toBe("own-game");
        expect(named.map((game) => game.name)).toEqual(named.map((game) => game.name).sort((a, b) => a.localeCompare(b)));
        expect(games().filter((game) => game !== inventedModule).map((game) => game.id)).toEqual(before);
        expect(games()).toHaveLength(before.length + 1);
        expect(gameIdentities().map((game) => game.id)).toEqual(games().map((game) => game.id));
        expect(gameModule(inventedModule.id)).toBe(inventedModule);
        expect(hasCatalogue(inventedModule.id)).toBe(true);
        expect(sourceOf(inventedModule.sources[0].id)?.game).toBe(inventedModule);
        expect(ownerOfPicture("https://pictures.lantern-tide.example/cards/HB1-001.webp")).toEqual({ game: inventedModule.id, source: inventedModule.sources[0].id });
    });

    it("its hosts are not read directly, and the relay has its rules and its list site's", () => {
        for (const host of inventedIdentity.sources[0].hosts) expect(readablePictureHosts()).not.toContain(host);
        const its = ["pictures.lantern-tide.example", "mirror.lantern-tide.example", "data.lantern-tide.example", "decks.lantern-tide.example"];
        const hosts = relayRules().map((rule) => rule.host);
        expect(hosts.filter((host) => its.includes(host))).toEqual(its);
        expect(hosts.filter((host) => !its.includes(host))).toEqual(rulesBefore);
    });

    it("it is gone when it is taken away, and can be added again", () => {
        remove();
        expect(games().map((game) => game.id)).toEqual(before);
        expect(gameIdentities().map((game) => game.id)).toEqual(before);
        addGameForTests(inventedModule);
        expect(games()).toHaveLength(before.length + 1);
    });
});

describe("the tests of every game, with one more", async () => {
    await import("./registry.test");
    await import("./guard.test");
    await import("@/components/neutralText.test");
});
