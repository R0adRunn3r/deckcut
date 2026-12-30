/**
 * A picture that cannot be loaded: its card says so until it can, and trying
 * again asks again. Real database; only the worker is replaced.
 */
import "fake-indexeddb/auto";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardOption } from "../../../shared/types";
import { db } from "@/db";
import { Priority, type ImageProcessor } from "@/helpers/imageProcessor";
import { usePictureFailures } from "@/store/pictureFailures";
import { useProjectStore } from "@/store/projectStore";
import { setServerStatusForTests } from "@/store/serverStatus";
import { useSettingsStore } from "@/store/settings";
import { useImageProcessing } from "./useImageProcessing";

const RING = "https://cards.scryfall.io/png/front/4/c/4cbc6901.png";
const FOREST = "https://cards.scryfall.io/png/front/f/0/f0rest.png";
const done = () => {
    const blob = new Blob(["x"]);
    return { displayBlob: blob, displayDpi: 300, displayBleedWidth: 1, exportBlob: blob, exportDpi: 600, exportBleedWidth: 1, displayBlobDarkened: blob, exportBlobDarkened: blob };
};
const refused = { error: "The image server answered 403" };

const card = (uuid: string, imageId: string, more: Partial<CardOption> = {}): CardOption => ({ uuid, name: uuid, order: 10, isUserUpload: false, projectId: "p", source: "scryfall", imageId, ...more });
const failed = () => [...usePictureFailures.getState().failed].sort();
const tryAgain = (imageIds?: string[]) => act(async () => { usePictureFailures.getState().tryAgain(imageIds); });

describe("a picture that cannot be loaded", () => {
    const process = vi.fn();
    const asked = () => process.mock.calls.map(([message]) => message.url);

    beforeEach(async () => {
        for (const table of [db.cards, db.images, db.projects]) await table.clear();
        await db.cards.bulkAdd([card("ring", RING), card("ring-2", RING), card("forest", FOREST)]);
        await db.images.bulkAdd([RING, FOREST].map((id) => ({ id, sourceUrl: id, refCount: 1, source: "scryfall" })));
        useProjectStore.setState({ currentProjectId: "p" });
        useSettingsStore.setState({ hasHydrated: true });
        setServerStatusForTests("available");
        usePictureFailures.getState().clear();
        process.mockReset();
        vi.spyOn(console, "error").mockImplementation(() => { });
    });
    afterEach(() => { vi.restoreAllMocks(); });

    const start = () => renderHook(() => useImageProcessing({ unit: "mm", bleedEdgeWidth: 1, imageProcessor: { process, promoteToHighPriority: vi.fn() } as unknown as ImageProcessor })).result;
    const load = async (hook: ReturnType<typeof start>, uuid: string) => { const one = (await db.cards.get(uuid))!; await act(() => hook.current.ensureProcessed(one)); };

    it("is noted, whatever the answer was, and a picture that comes is not", async () => {
        process.mockResolvedValueOnce(refused).mockResolvedValueOnce(done());
        const hook = start();
        await load(hook, "ring");
        await load(hook, "forest");
        expect(failed()).toEqual([RING]);
        process.mockRejectedValueOnce(new Error("The image could not be downloaded"));
        await db.images.update(FOREST, { displayBlob: undefined, displayBlobDarkened: undefined, generatedHasBuiltInBleed: undefined });
        await load(hook, "forest");
        expect(failed()).toEqual([RING, FOREST].sort());
    });

    it("is noted too when this site has no way to load it", async () => {
        setServerStatusForTests("unavailable");
        await db.images.update(RING, { sourceUrl: "abc123&size=large" });
        await load(start(), "ring");
        expect(process).not.toHaveBeenCalled();
        expect(failed()).toEqual([RING]);
    });

    it("is asked for once more when the person tries again: at once, past every kept answer, and on its way until then", async () => {
        process.mockResolvedValueOnce(refused);
        const hook = start();
        await load(hook, "ring");
        let answer: (value: unknown) => void = () => { };
        process.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
        await tryAgain([RING]);
        expect(failed()).toEqual([]);
        await waitFor(() => expect(process).toHaveBeenCalledTimes(2));
        expect(process.mock.calls[1]).toEqual([expect.objectContaining({ url: RING, askAgain: true }), Priority.HIGH]);
        expect(process.mock.calls[0][0].askAgain).toBeFalsy();
        await act(async () => { answer(refused); });
        await waitFor(() => expect(failed()).toEqual([RING]));
        process.mockResolvedValueOnce(done());
        await tryAgain([RING]);
        await waitFor(async () => expect((await db.images.get(RING))?.displayBlob).toBeTruthy());
        expect(failed()).toEqual([]);
        expect(process).toHaveBeenCalledTimes(3);
    });

    it("comes when the person tries again and the server, which was away when the page was opened, is back", async () => {
        const health = () => new Response(JSON.stringify({ ok: true, service: "deckcut" }), { status: 200, headers: { "Content-Type": "application/json" } });
        setServerStatusForTests("unavailable");
        // Pictures that come through the server
        await db.images.update(RING, { sourceUrl: "abc123&size=large" });
        await db.images.update(FOREST, { sourceUrl: "def456&size=large" });
        const hook = start();
        await load(hook, "ring");
        await load(hook, "forest");
        expect(process).not.toHaveBeenCalled();

        vi.mocked(fetch).mockRejectedValue(new TypeError("Failed to fetch"));
        await tryAgain([RING]);
        await waitFor(() => expect(failed()).toEqual([RING, FOREST].sort()));

        vi.mocked(fetch).mockReset();
        vi.mocked(fetch).mockImplementation(async () => health());
        process.mockResolvedValue(done());
        await tryAgain([RING]);
        // The one that was asked for, and the others: the server they waited for is there
        await waitFor(() => expect(failed()).toEqual([]));
        await waitFor(() => expect(process).toHaveBeenCalledTimes(2));
        expect(process.mock.calls.every(([message]) => message.serverAvailable)).toBe(true);
    });

    it("are all asked for again at once, each a single time however many cards have it", async () => {
        process.mockResolvedValue(refused);
        const hook = start();
        await load(hook, "ring");
        await load(hook, "ring-2");
        await load(hook, "forest");
        process.mockReset();
        process.mockResolvedValue(done());
        await tryAgain();
        await waitFor(() => expect(asked().sort()).toEqual([RING, FOREST].sort()));
        await waitFor(() => expect(failed()).toEqual([]));
    });

    it("leaves that state by itself when a later try of the app brings it, and stays in it while that try is on its way", async () => {
        process.mockResolvedValueOnce(refused);
        const hook = start();
        await load(hook, "ring");
        let answer: (value: unknown) => void = () => { };
        process.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
        const later = db.cards.get("ring").then((one) => hook.current.ensureProcessed(one!));
        await waitFor(() => expect(process).toHaveBeenCalledTimes(2));
        expect(failed()).toEqual([RING]);
        await act(async () => { answer(done()); await later; });
        expect(failed()).toEqual([]);
    });

    it("is asked for again when the connection is back", async () => {
        process.mockResolvedValueOnce(refused).mockResolvedValueOnce(done());
        await load(start(), "ring");
        act(() => { window.dispatchEvent(new Event("online")); });
        await waitFor(() => expect(failed()).toEqual([]));
        expect(process).toHaveBeenCalledTimes(2);
    });

    it("is not noted when there is an earlier picture to show, or when the work was only stopped or put off", async () => {
        const hook = start();
        await db.images.update(RING, { displayBlob: new Blob(["earlier"]) });
        process.mockResolvedValueOnce(refused);
        await load(hook, "ring");
        for (const stopped of ["Cancelled", "Promoted to high priority"]) {
            process.mockRejectedValueOnce(new Error(stopped));
            await load(hook, "forest");
        }
        expect(failed()).toEqual([]);
    });

    it("is no failure when there are too many at once: it waits for its turn", async () => {
        process.mockRejectedValueOnce(new Error("Processing queue full, please wait for current tasks to complete")).mockResolvedValueOnce(done());
        const hook = start();
        await load(hook, "ring");
        expect(failed()).toEqual([]);
        await waitFor(async () => expect((await db.images.get(RING))?.displayBlob).toBeTruthy(), { timeout: 4_000 });
        expect(process).toHaveBeenCalledTimes(2);
    });

    it("is forgotten when another project is opened", async () => {
        process.mockResolvedValue(refused);
        await load(start(), "ring");
        act(() => useProjectStore.setState({ currentProjectId: "other" }));
        expect(failed()).toEqual([]);
    });
});
