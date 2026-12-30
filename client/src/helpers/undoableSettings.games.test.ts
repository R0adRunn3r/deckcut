import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useSettingsStore } from "@/store/settings";
import { useUndoRedoStore } from "@/store/undoRedo";
import { dropPendingSettingChanges, recordSettingChange } from "./undoableSettings";

/** Let a recorded change become its undo step. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 650));
const lastStep = () => useUndoRedoStore.getState().undoStack.at(-1)?.description;

describe("what an undo step of one of the game's own filters is called", () => {
    beforeEach(() => {
        dropPendingSettingChanges();
        useSettingsStore.getState().loadProjectSettings({});
        useUndoRedoStore.getState().clearHistory();
    });
    afterEach(() => {
        dropPendingSettingChanges();
    });

    const rows: [string, "filterColors" | "filterManaCost", string][] = [
        ["mtg", "filterColors", "Change colors filter"],
        ["mtg", "filterManaCost", "Change mana value filter"],
        ["pokemon", "filterColors", "Change energy type filter"],
        // A game without such a filter: words that name no game
        ["pokemon", "filterManaCost", "Change cost filter"],
        ["own-game", "filterColors", "Change colour group filter"],
        ["a-later-game", "filterManaCost", "Change cost filter"],
    ];

    it.each(rows)("in a project of %s, %s: %s", async (game, key, expected) => {
        useSettingsStore.setState({ activeTcg: game });
        const before = useSettingsStore.getState()[key];
        useSettingsStore.setState({ [key]: key === "filterColors" ? ["X"] : [3] } as never);
        recordSettingChange(key, before);
        await settle();
        expect(lastStep()).toBe(expected);
    });

    it("a setting that is not a game's filter keeps its own words whatever the game", async () => {
        useSettingsStore.setState({ activeTcg: "pokemon" });
        const before = useSettingsStore.getState().sortBy;
        useSettingsStore.setState({ sortBy: "name" });
        recordSettingChange("sortBy", before);
        await settle();
        expect(lastStep()).toBe("Change sort by");
    });
});
