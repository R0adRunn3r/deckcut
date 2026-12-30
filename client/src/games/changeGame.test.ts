/** What choosing a game sets going. What it does to the project's settings and cards is in store/projectGame.test.ts. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { usePdfExportStore } from "@/store/pdfExport";
import { useSettingsStore } from "@/store/settings";
import { useProjectStore } from "@/store/projectStore";
import { changeGame } from "./changeGame";
import { inventedBulkModule } from "./invented/catalogue.testutil";
import { inventedFiles, inventedRecords } from "./invented/smallCatalogue.testutil";
import { serveFiles } from "./conformance/bulk.testutil";
import { gameFolder } from "./recordedAnswers.testutil";
import { addGameForTests } from "./registry";
import { inPageForTests, setBulkRunnerForTests } from "./shared/openBulk";

describe("choosing a game whose catalogue is one download", () => {
    let remove: () => void;
    const bulk = inventedBulkModule.catalogue!.bulk!;

    beforeEach(async () => {
        remove = addGameForTests(inventedBulkModule);
        setBulkRunnerForTests(inPageForTests);
        useProjectStore.setState({ currentProjectId: null });
        useSettingsStore.setState({ activeTcg: "mtg" });
        await inventedBulkModule.catalogue!.forget!();
        serveFiles(gameFolder("invented"), inventedFiles);
    });
    afterEach(() => {
        remove();
        setBulkRunnerForTests();
        useSettingsStore.setState({ activeTcg: "mtg" });
    });

    it("starts to load it, and does not wait for it", async () => {
        let answer = () => { };
        const held = new Promise<void>((resolve) => { answer = resolve; });
        const usual = vi.mocked(fetch).getMockImplementation()!;
        vi.mocked(fetch).mockImplementation(async (...asked) => { await held; return usual(...asked); });
        await changeGame(inventedBulkModule.id);
        expect(useSettingsStore.getState().activeTcg).toBe(inventedBulkModule.id);
        await vi.waitFor(() => expect(bulk.state().phase).toBe("loading"));
        answer();
        await vi.waitFor(() => expect(bulk.state()).toMatchObject({ phase: "ready", records: inventedRecords.length }));
        expect((await db.catalogues.toArray()).map(({ game }) => game)).toEqual([inventedBulkModule.id]);
    });

    it("changes the game also when it cannot be loaded, and leaves the reason in the catalogue's state", async () => {
        vi.mocked(fetch).mockRejectedValue(new TypeError("Failed to fetch"));
        await changeGame(inventedBulkModule.id);
        expect(useSettingsStore.getState().activeTcg).toBe(inventedBulkModule.id);
        await vi.waitFor(() => expect(bulk.state()).toMatchObject({ phase: "failed", problem: expect.stringContaining("Lantern Index") }));
    });

    it("leaves the outcome of the last export behind, and keeps it when the game stays", async () => {
        const outcome = { status: "failed", message: "The disk is full" } as const;
        usePdfExportStore.getState().setState(outcome);
        await changeGame("mtg");
        expect(usePdfExportStore.getState().state).toEqual(outcome);
        await changeGame("own-game");
        expect(usePdfExportStore.getState().state).toEqual({ status: "idle" });
    });

    it("loads nothing for a game that has no such catalogue, and nothing when the game stays", async () => {
        await changeGame("pokemon");
        await changeGame("own-game");
        useSettingsStore.setState({ activeTcg: inventedBulkModule.id });
        await changeGame(inventedBulkModule.id);
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(fetch).not.toHaveBeenCalled();
        expect(bulk.state().phase).toBe("none");
    });
});
