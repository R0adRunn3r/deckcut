import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { useSettingsStore } from "@/store/settings";
import { useUserPreferencesStore } from "@/store/userPreferences";
import { setServerStatusForTests } from "@/store/serverStatus";
import { artTabInUse, pictureSourceFor, pictureSourceOf, setPictureSource } from "./pictureSource";
import { artTabOf, hasSecondArtTab } from "./artTabs";
import { inventedModule } from "./invented/smallCatalogue.testutil";
import { addGameForTests } from "./registry";

const prefs = (byGame: Record<string, { pictureSource?: string }>) => ({ tcgPreferences: byGame });

describe("the picture source in use for a game", () => {
    it("is the game's first source when nothing is chosen", () => {
        expect(pictureSourceFor("mtg", {}, null, true)).toBe("scryfall");
        expect(pictureSourceFor("pokemon", {}, null, true)).toBe("tcgdex");
        expect(pictureSourceFor("mtg", null, undefined, false)).toBe("scryfall");
    });

    it("is undefined for a game without sources: the own game, a game this version does not know", () => {
        expect(pictureSourceFor("own-game", { pictureSourceByGame: { "own-game": "scryfall" } }, null, true)).toBeUndefined();
        expect(pictureSourceFor("a-later-game", { preferredArtSource: "mpc" }, null, true)).toBeUndefined();
    });

    it("is the project's choice before what this device remembers, and that before the first source", () => {
        expect(pictureSourceFor("mtg", { pictureSourceByGame: { mtg: "mpc" } }, prefs({ mtg: { pictureSource: "scryfall" } }), true)).toBe("mpc");
        expect(pictureSourceFor("mtg", { pictureSourceByGame: { mtg: "scryfall" } }, prefs({ mtg: { pictureSource: "mpc" } }), true)).toBe("scryfall");
        expect(pictureSourceFor("mtg", {}, prefs({ mtg: { pictureSource: "mpc" } }), true)).toBe("mpc");
        expect(pictureSourceFor("mtg", { pictureSourceByGame: { pokemon: "tcgdex" } }, prefs({ mtg: { pictureSource: "mpc" } }), true)).toBe("mpc");
    });

    it("reads the single preference of an old project as the first game's choice, and of no other game", () => {
        expect(pictureSourceFor("mtg", { preferredArtSource: "mpc" }, null, true)).toBe("mpc");
        expect(pictureSourceFor("mtg", { preferredArtSource: "mpc" }, prefs({ mtg: { pictureSource: "scryfall" } }), true)).toBe("mpc");
        expect(pictureSourceFor("pokemon", { preferredArtSource: "mpc" }, null, true)).toBe("tcgdex");
    });

    it("one game's choice says nothing about another's", () => {
        const settings = { pictureSourceByGame: { mtg: "mpc" } };
        expect(pictureSourceFor("mtg", settings, null, true)).toBe("mpc");
        expect(pictureSourceFor("pokemon", settings, null, true)).toBe("tcgdex");
    });

    it("passes over a choice the game does not have (another game's source, a later version's, a typo)", () => {
        expect(pictureSourceFor("pokemon", { pictureSourceByGame: { pokemon: "mpc" } }, null, true)).toBe("tcgdex");
        expect(pictureSourceFor("mtg", { pictureSourceByGame: { mtg: "no-such-source" } }, prefs({ mtg: { pictureSource: "mpc" } }), true)).toBe("mpc");
        expect(pictureSourceFor("mtg", { preferredArtSource: "upload-library" }, null, true)).toBe("scryfall");
    });

    it("passes over a source that needs the server while none is reachable, without forgetting the choice", () => {
        const settings = { pictureSourceByGame: { mtg: "mpc" } };
        expect(pictureSourceFor("mtg", settings, null, false)).toBe("scryfall");
        expect(pictureSourceFor("mtg", settings, null, true)).toBe("mpc");
        expect(settings).toEqual({ pictureSourceByGame: { mtg: "mpc" } });
        // The project's choice is unusable, the device's too: the first usable source
        expect(pictureSourceFor("mtg", settings, prefs({ mtg: { pictureSource: "mpc" } }), false)).toBe("scryfall");
    });

    it("passes over a source that needs a relay while there is none; a server is one", () => {
        const id = "relayed-game";
        const relayed = { ...inventedModule.sources[0], id: "relayed-source" };
        const remove = addGameForTests({ ...inventedModule, id, sources: [relayed, { ...relayed, id: "plain-source", relay: undefined }] });
        try {
            const settings = { pictureSourceByGame: { [id]: relayed.id } };
            expect(pictureSourceFor(id, settings, null, true)).toBe(relayed.id);
            expect(pictureSourceFor(id, settings, null, false, true)).toBe(relayed.id);
            expect(pictureSourceFor(id, settings, null, false, false)).toBe("plain-source");
            expect(pictureSourceFor(id, {}, null, false)).toBe("plain-source");
        } finally {
            remove();
        }
        // The only source of its game is the one in use all the same: its cards still say where they are from
        const removeOne = addGameForTests({ ...inventedModule, id, sources: [relayed] });
        expect(pictureSourceFor(id, {}, null, false)).toBe(relayed.id);
        removeOne();
    });
});

describe("the picture source, read from and written to the app's own stores", () => {
    beforeEach(async () => {
        await db.userPreferences.clear();
        await db.userPreferences.put({ id: "default", settings: {}, favoriteCardbacks: [], tcgPreferences: { mtg: { favoriteSets: ["c21"] } } });
        await useUserPreferencesStore.getState().load();
        useSettingsStore.getState().loadProjectSettings({});
        setServerStatusForTests("available");
    });

    it("follows the project's game when no game is given", () => {
        expect(pictureSourceOf()).toBe("scryfall");
        useSettingsStore.setState({ activeTcg: "pokemon" });
        expect(pictureSourceOf()).toBe("tcgdex");
        expect(pictureSourceOf("mtg")).toBe("scryfall");
    });

    it("choosing writes the project's choice and what this device remembers for the game, and leaves the game's other preferences alone", async () => {
        setPictureSource("mtg", "mpc");
        expect(useSettingsStore.getState().pictureSourceByGame).toEqual({ mtg: "mpc" });
        expect(pictureSourceOf("mtg")).toBe("mpc");
        await expect.poll(async () => (await db.userPreferences.get("default"))?.tcgPreferences?.mtg).toEqual({ favoriteSets: ["c21"], pictureSource: "mpc" });

        // A project that chooses nothing (a new one, another one) uses what the device remembers
        useSettingsStore.getState().loadProjectSettings({});
        expect(useSettingsStore.getState().pictureSourceByGame).toEqual({});
        expect(pictureSourceOf("mtg")).toBe("mpc");
        expect(pictureSourceOf("pokemon")).toBe("tcgdex");
    });

    it("with no server reachable a choice that needs one is passed over and nothing is written", async () => {
        setPictureSource("mtg", "mpc");
        await expect.poll(() => useUserPreferencesStore.getState().preferences?.tcgPreferences?.mtg?.pictureSource).toBe("mpc");
        setServerStatusForTests("unavailable");
        expect(pictureSourceOf("mtg")).toBe("scryfall");
        expect(artTabInUse("mtg")).toBe("scryfall");
        expect(useSettingsStore.getState().pictureSourceByGame).toEqual({ mtg: "mpc" });
        expect(useUserPreferencesStore.getState().preferences?.tcgPreferences?.mtg?.pictureSource).toBe("mpc");
        setServerStatusForTests("available");
        expect(pictureSourceOf("mtg")).toBe("mpc");
        expect(artTabInUse("mtg")).toBe("mpc");
    });

    it("saving the current settings as defaults leaves the picture sources out: the device's memory is their default", async () => {
        setPictureSource("mtg", "mpc");
        await expect.poll(() => useUserPreferencesStore.getState().preferences?.tcgPreferences?.mtg?.pictureSource).toBe("mpc");
        await useUserPreferencesStore.getState().saveCurrentAsDefaults();
        const saved = (await db.userPreferences.get("default"))!;
        expect(saved.settings).not.toHaveProperty("pictureSourceByGame");
        expect(saved.tcgPreferences?.mtg?.pictureSource).toBe("mpc");
    });
});

describe("the two places the art window and the import still name by their old ids", () => {
    it("a game's first source is its catalogue's tab, a second source the other", () => {
        expect(artTabOf("mtg", "scryfall")).toBe("scryfall");
        expect(artTabOf("mtg", "mpc")).toBe("mpc");
        expect(artTabOf("pokemon", "tcgdex")).toBe("scryfall");
        expect(artTabOf("mtg", undefined)).toBe("scryfall");
        expect(artTabOf("mtg", "tcgdex")).toBe("scryfall");
        expect(artTabOf("own-game", undefined)).toBe("scryfall");
    });

    it("says which games have a second tab", () => {
        expect(hasSecondArtTab("mtg")).toBe(true);
        expect(hasSecondArtTab("pokemon")).toBe(false);
        expect(hasSecondArtTab("own-game")).toBe(false);
    });
});
