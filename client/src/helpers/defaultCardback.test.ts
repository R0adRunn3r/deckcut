/** The back a card gets when none was chosen for it says what the default card back is, wherever that comes from. */
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { useProjectStore } from "@/store/projectStore";
import { PROJECT_SETTINGS_DEFAULTS, useSettingsStore } from "@/store/settings";
import { useUserPreferencesStore } from "@/store/userPreferences";
import { useUndoRedoStore } from "@/store/undoRedo";
import type { CardOption } from "../../../shared/types";
import { undoableAddCards } from "./undoableActions";

const COMMUNITY = `cardback_mpc_${"A".repeat(33)}`;
const picture = "https://cards.scryfall.io/png/front/a/b/new.png";
const add = (projectId = "p") => undoableAddCards([{ name: "New", isUserUpload: false, projectId, game: "mtg", source: "scryfall", imageId: picture }]);
const backs = async () => (await db.cards.toArray()).filter((card) => card.linkedFrontId).map(({ imageId, name, hasBuiltInBleed, usesDefaultCardback }: CardOption) => ({ imageId, name, hasBuiltInBleed, usesDefaultCardback }));

describe("the default card back of a card that is added", () => {
    beforeEach(async () => {
        for (const table of [db.cards, db.images, db.cardbacks, db.projects]) await table.clear();
        useUndoRedoStore.getState().clearHistory();
        useProjectStore.setState({ currentProjectId: null });
        await db.cardbacks.bulkPut([
            { id: COMMUNITY, displayName: "Nice back", hasBuiltInBleed: true, source: "cardback" },
            { id: "cardback_0123456789abcdef", displayName: "Own back", hasBuiltInBleed: false, source: "cardback" },
        ]);
    });

    const cases: [what: string, id: string, name: string, bleed: boolean][] = [
        ["one of the community's, in the library", COMMUNITY, "Nice back", true],
        ["one of the community's that is not in the library yet", `cardback_mpc_${"B".repeat(33)}`, "Default", true],
        ["one the person has uploaded", "cardback_0123456789abcdef", "Own back", false],
        ["one that comes with the app", "cardback_builtin_blank", "Blank (No Back)", true],
    ];
    it.each(cases)("%s: its name and its bleed, also when adding it is done again", async (_what, imageId, name, hasBuiltInBleed) => {
        useSettingsStore.setState({ defaultCardbackId: imageId });
        const expected = [{ imageId, name, hasBuiltInBleed, usesDefaultCardback: true }];
        await add();
        expect(await backs()).toEqual(expected);
        await useUndoRedoStore.getState().undo();
        expect(await backs()).toEqual([]);
        await useUndoRedoStore.getState().redo();
        expect(await backs()).toEqual(expected);
    });

    describe("when it is a built-in one without a file", () => {
        beforeEach(() => useSettingsStore.setState({ defaultCardbackId: "cardback_builtin_mtg" }));

        it("is that one where its picture is stored", async () => {
            await db.cardbacks.put({ id: "cardback_builtin_mtg", originalBlob: new Blob(["rose"]), hasBuiltInBleed: false, source: "cardback" });
            await add();
            expect(await backs()).toEqual([{ imageId: "cardback_builtin_mtg", name: "Rose", hasBuiltInBleed: false, usesDefaultCardback: true }]);
        });

        it.each([["has no record", undefined], ["has a record without pictures", { id: "cardback_builtin_mtg", sourceUrl: "/cardbacks/mtg.png", hasBuiltInBleed: false }]])("is the Deckcut one where it %s", async (_what, record) => {
            if (record) await db.cardbacks.put(record);
            await add();
            expect(await backs()).toEqual([{ imageId: "cardback_builtin_deckcut", name: "Deckcut", hasBuiltInBleed: true, usesDefaultCardback: true }]);
        });
    });

    it("is the Deckcut one in a new browser, in the first project and after a reset", async () => {
        await db.userPreferences.clear();
        useSettingsStore.getState().resetSettings();
        expect(useSettingsStore.getState().defaultCardbackId).toBe("cardback_builtin_deckcut");
        await useUserPreferencesStore.getState().load();
        const id = await useProjectStore.getState().createProject("First");
        await useProjectStore.getState().switchProject(id);
        expect(useSettingsStore.getState().defaultCardbackId).toBe("cardback_builtin_deckcut");
        await add(id);
        expect(await backs()).toEqual([{ imageId: "cardback_builtin_deckcut", name: "Deckcut", hasBuiltInBleed: true, usesDefaultCardback: true }]);
    });

    it("stays the earlier default in a project that does not store one; a new project always stores its own", async () => {
        await db.userPreferences.put({ id: "default", settings: {}, favoriteCardbacks: [] });
        const id = await useProjectStore.getState().createProject("New");
        expect((await db.projects.get(id))?.settings).toEqual({ defaultCardbackId: "cardback_builtin_deckcut" });
        expect(PROJECT_SETTINGS_DEFAULTS.defaultCardbackId).toBe("cardback_builtin_mtg");
        await db.projects.add({ id: "old", name: "Old", createdAt: 1, lastOpenedAt: 1, cardCount: 0, settings: {} });
        await useProjectStore.getState().switchProject("old");
        expect(useSettingsStore.getState().defaultCardbackId).toBe("cardback_builtin_mtg");
    });

    it("is the one of the project the card is in, which need not be the open one", async () => {
        const project = { name: "P", createdAt: 1, lastOpenedAt: 1, cardCount: 0 };
        await db.projects.bulkAdd([{ ...project, id: "p", settings: { defaultCardbackId: COMMUNITY } }, { ...project, id: "open", settings: {} }]);
        useProjectStore.setState({ currentProjectId: "open" });
        useSettingsStore.setState({ defaultCardbackId: "cardback_builtin_blank" });
        await add("p");
        expect(await backs()).toEqual([{ imageId: COMMUNITY, name: "Nice back", hasBuiltInBleed: true, usesDefaultCardback: true }]);
        expect(useUndoRedoStore.getState().undoStack).toEqual([]);
    });
});
