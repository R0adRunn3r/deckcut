import { afterEach, describe, it, expect, beforeEach, vi } from "vitest";
import { useUserPreferencesStore } from "./userPreferences";
import { useProjectStore } from "./projectStore";
import { useSettingsStore, type Store } from "./settings";
import { useUndoRedoStore } from "./undoRedo";
import { db } from "../db";

// Runs against the real Dexie schema (fake-indexeddb), unlike userPreferences.test.ts
describe("useUserPreferencesStore.load against IndexedDB", () => {
    beforeEach(async () => {
        await db.userPreferences.clear();
        useUserPreferencesStore.setState({ preferences: null, isLoading: false });
    });

    it("creates the default record once when two loads race on a fresh database", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => { });

        // App startup runs the init effect twice under React StrictMode
        await Promise.all([
            useUserPreferencesStore.getState().load(),
            useUserPreferencesStore.getState().load(),
        ]);

        expect(consoleError).not.toHaveBeenCalled();
        expect(await db.userPreferences.count()).toBe(1);
        expect(useUserPreferencesStore.getState().preferences?.id).toBe("default");
        consoleError.mockRestore();
    });

    describe("the paper of a browser that is new here", () => {
        const inLanguage = (...languages: string[]) => vi.spyOn(navigator, "languages", "get").mockReturnValue(languages);
        const A4 = { pageSizePreset: "A4", pageWidth: 210, pageHeight: 297, pageSizeUnit: "mm", customPageWidth: 210, customPageHeight: 297, customPageUnit: "mm" };
        const LETTER = { pageSizePreset: "Letter", pageWidth: 8.5, pageHeight: 11, pageSizeUnit: "in" };
        beforeEach(async () => { await db.projects.clear(); });
        afterEach(async () => {
            await db.projects.clear();
            vi.restoreAllMocks();
        });

        it.each([["it-IT", A4], ["en-US", LETTER]] as const)("is the one usual where it is, in its first project too: %s", async (language, page) => {
            inLanguage(language);
            await useUserPreferencesStore.getState().load();
            expect((await db.userPreferences.get("default"))!.settings).toMatchObject(page);
            const id = await useProjectStore.getState().createProject("My Project");
            expect((await db.projects.get(id))!.settings).toMatchObject({ ...page, columns: 3, bleedEdgeWidth: 1 });
        });

        it("is left as it is where something is stored already", async () => {
            inLanguage("it-IT");
            await db.projects.add({ id: "old", name: "old", createdAt: 1, lastOpenedAt: 1, cardCount: 0, settings: LETTER });
            await useUserPreferencesStore.getState().load();
            expect((await db.userPreferences.get("default"))!.settings).toMatchObject(LETTER);
            expect((await db.projects.get("old"))!.settings).toEqual(LETTER);
        });

        it("is what a reset of the settings goes back to, and can be undone", async () => {
            inLanguage("it-IT");
            useSettingsStore.setState(LETTER as Partial<Store>);
            useSettingsStore.getState().resetSettings();
            expect(useSettingsStore.getState()).toMatchObject(A4);
            await useUndoRedoStore.getState().undo();
            expect(useSettingsStore.getState()).toMatchObject(LETTER);
        });
    });

    it("keeps an existing record instead of replacing it", async () => {
        await db.userPreferences.add({ id: "default", settings: {}, favoriteCardbacks: ["kept"], lastProjectId: "p1" });

        await useUserPreferencesStore.getState().load();

        const stored = await db.userPreferences.get("default");
        expect(stored?.favoriteCardbacks).toEqual(["kept"]);
        expect(stored?.lastProjectId).toBe("p1");
        expect(useUserPreferencesStore.getState().preferences?.favoriteCardbacks).toEqual(["kept"]);
    });
});
