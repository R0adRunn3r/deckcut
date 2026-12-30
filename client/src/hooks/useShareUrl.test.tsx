import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { db, type Json } from "@/db";
import { useToastStore } from "@/store/toast";
import { openingStartProject, useProjectStore, flushPendingSettingsSave } from "@/store/projectStore";
import { useSettingsStore } from "@/store/settings";
import { setServerStatusForTests } from "@/store/serverStatus";
import { ImportOrchestrator } from "@/helpers/ImportOrchestrator";
import { serializeSettings, type ShareData } from "@/helpers/shareHelper";
import { producedState } from "@/helpers/shareSync";
import { useShareUrl } from "./useShareUrl";

/** The link's project as the server would give it: a project of the second game, 5 columns, 3 mm of bleed. */
const linkSettings = serializeSettings({ columns: 5, rows: 2, bleedEdgeWidth: 3, activeTcg: "pokemon", pictureSourceByGame: {} });
const link: ShareData = {
    v: 1,
    c: [["s", "base1/58", 10, null, null, "Pikachu", "https://assets.tcgdex.net/en/base/base1/58/high.webp"]],
    dfc: [],
    st: linkSettings,
};

const stored = async (id: string) => (await db.projects.get(id))!.settings as Record<string, unknown>;
const waitForSave = () => new Promise((resolve) => setTimeout(resolve, 1250));

describe("opening a share link", () => {
    beforeEach(async () => {
        await flushPendingSettingsSave();
        localStorage.clear();
        await db.cards.clear();
        await db.projects.clear();
        await db.userPreferences.clear();
        await db.userPreferences.put({ id: "default", settings: {}, favoriteCardbacks: [] });
        useProjectStore.setState({ currentProjectId: null, projects: [], isLoading: false });
        setServerStatusForTests("available");
        vi.mocked(fetch).mockReset();
        vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({ data: link }), { status: 200, headers: { "Content-Type": "application/json" } }));
        vi.spyOn(ImportOrchestrator, "process").mockImplementation(async (intents, options) => {
            // Every entry is answered: how the cards are made is not looked at here
            await options?.recorder?.write(async () => { for (const intent of intents) await options.recorder!.answered(intent.entry!, "none", "found"); });
            await options?.onComplete?.();
            return { finished: Promise.resolve() };
        });
        window.history.replaceState({}, "", "/?share=abc123");

        await db.projects.add({
            id: "mine", name: "mine", createdAt: 1, lastOpenedAt: 1, cardCount: 0,
            settings: { columns: 3, rows: 3, pageSizePreset: "A4", activeTcg: "mtg", bleedEdgeWidth: 1 } as Json,
        });
        await useProjectStore.getState().switchProject("mine");
        await flushPendingSettingsSave();
    });
    afterEach(async () => {
        await flushPendingSettingsSave();
        vi.restoreAllMocks();
        window.history.replaceState({}, "", "/");
    });

    it("gives the link's settings to the project the link creates, and leaves the project that was open as it was", async () => {
        const mineBefore = await stored("mine");
        expect(mineBefore).toMatchObject({ columns: 3, bleedEdgeWidth: 1, activeTcg: "mtg" });

        const { result } = renderHook(() => useShareUrl());
        await waitFor(() => expect(ImportOrchestrator.process).toHaveBeenCalled(), { timeout: 10_000 });
        await waitFor(() => expect(result.current.isLoading).toBe(false));
        expect(result.current.error).toBeNull();

        const created = useProjectStore.getState().currentProjectId!;
        expect(created).not.toBe("mine");
        expect(useSettingsStore.getState()).toMatchObject({ columns: 5, rows: 2, bleedEdgeWidth: 3, activeTcg: "pokemon" });

        await waitForSave();
        expect(await stored("mine")).toEqual(mineBefore);
        expect(await stored(created)).toMatchObject({ columns: 5, rows: 2, bleedEdgeWidth: 3, activeTcg: "pokemon" });
        // The entry of the link is looked up in its own game
        expect(vi.mocked(ImportOrchestrator.process).mock.calls[0][0][0]).toMatchObject({ name: "Pikachu", game: "pokemon" });
    }, 30_000);

    it.each([[{ kt: false }, true, false], [{}, false, true]])("keeps transparent areas unless the link says not to: %o", async (said, before, after) => {
        useSettingsStore.getState().setKeepTransparency(before);
        await flushPendingSettingsSave();
        const data: ShareData = { ...link, st: { ...linkSettings, ...said } };
        vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({ data }), { status: 200, headers: { "Content-Type": "application/json" } }));
        const { result } = renderHook(() => useShareUrl());
        await waitFor(() => expect(ImportOrchestrator.process).toHaveBeenCalled(), { timeout: 10_000 });
        await waitFor(() => expect(result.current.isLoading).toBe(false));
        expect(useSettingsStore.getState().keepTransparency).toBe(after);
    }, 30_000);

    it("gives what the link has chosen of a game's own filters, and only that", async () => {
        const withFilters: ShareData = { ...link, st: { ...linkSettings, sb: "inventedType", ff: { "lanterntide.inventedType": ["Ally"], "lanterntide.odd": 3 as never } } };
        vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({ data: withFilters }), { status: 200, headers: { "Content-Type": "application/json" } }));
        const { result } = renderHook(() => useShareUrl());
        await waitFor(() => expect(ImportOrchestrator.process).toHaveBeenCalled(), { timeout: 10_000 });
        await waitFor(() => expect(result.current.isLoading).toBe(false));
        expect(useSettingsStore.getState()).toMatchObject({ sortBy: "inventedType", filterByFacet: { "lanterntide.inventedType": ["Ally"] } });
        const created = useProjectStore.getState().currentProjectId!;
        await waitForSave();
        expect((await stored(created)).filterByFacet).toEqual({ "lanterntide.inventedType": ["Ally"] });
    }, 30_000);

    it("says that links need the server where there is none, after the project has opened, and until it is closed", async () => {
        setServerStatusForTests("unavailable");
        useToastStore.getState().clearToasts();
        let opened = () => { };
        openingStartProject(new Promise<void>((resolve) => { opened = resolve; }).then(() => useToastStore.getState().clearToasts()));
        renderHook(() => useShareUrl());
        await new Promise((resolve) => setTimeout(resolve, 50));
        opened();
        await waitFor(() => expect(useToastStore.getState().toasts).toEqual([
            expect.objectContaining({ type: "error", message: "Shared links need the Deckcut server, which is not available here.", dismissible: true }),
        ]));
        vi.useFakeTimers();
        try {
            vi.advanceTimersByTime(60_000);
            expect(useToastStore.getState().toasts).toHaveLength(1);
        } finally {
            vi.useRealTimers();
            useToastStore.getState().clearToasts();
        }
    });

    it("gives them to the project the link already has here, when that one is opened and brought up to date", async () => {
        // In step with the link as it was when last opened here; the link has changed since
        const linkedSettings = { columns: 4, rows: 4, activeTcg: "mtg" };
        await db.projects.add({
            id: "linked", name: "linked", createdAt: 1, lastOpenedAt: 1, cardCount: 0, shareId: "abc123",
            settings: linkedSettings as Json,
        });
        const before = (await db.projects.get("linked"))!;
        await db.projects.update("linked", await producedState(before, "what the link said then"));
        const mineBefore = await stored("mine");

        renderHook(() => useShareUrl());
        await waitFor(() => expect(ImportOrchestrator.process).toHaveBeenCalled(), { timeout: 10_000 });

        // The new version is in the place of the project the link had: the same name, and still one project of this link
        await waitFor(async () => expect((await db.projects.where("shareId").equals("abc123").toArray()).map((project) => project.id)).not.toContain("linked"), { timeout: 10_000 });
        const [linked, ...more] = await db.projects.where("shareId").equals("abc123").toArray();
        expect([linked.name, more]).toEqual(["linked", []]);
        expect(useProjectStore.getState().currentProjectId).toBe(linked.id);
        await waitForSave();
        expect(await stored("mine")).toEqual(mineBefore);
        expect(await stored(linked.id)).toMatchObject({ columns: 5, rows: 2, bleedEdgeWidth: 3, activeTcg: "pokemon" });
    }, 30_000);
});
