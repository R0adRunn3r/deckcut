import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardOption } from "../../../../../shared/types";
import { addGameForTests, gameModule } from "@/games/registry";
import { inventedModule } from "@/games/invented/smallCatalogue.testutil";
import { setServerStatusForTests } from "@/store/serverStatus";
import type { Printing } from "@/games/types";
import { resetCataloguePrintingsForTests, useCataloguePrintings } from "@/hooks/useCataloguePrintings";
import { useSettingsStore } from "@/store/settings";
import { usePreloadNeighborImages } from "./usePreloadNeighborImages";

const first = gameModule("mtg").catalogue!;
const second = gameModule("pokemon").catalogue!;
const card = (name: string, game = "mtg"): CardOption => ({ uuid: name, name, order: 1, isUserUpload: false, game });
const prints = (name: string, game = "mtg"): Printing[] => Array.from({ length: 9 }, (_, i) => ({
    ref: { game, source: gameModule(game).sources[0].id, id: `${name}/${i}` }, name, set: "s", number: `${i}`, lang: "en",
    pictures: [{ full: `https://example.org/${name}/${i}/full`, thumb: `https://example.org/${name}/${i}/small` }], attributes: {},
}));
let loaded: string[];
const later = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe("the cards next to the one on screen", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        resetCataloguePrintingsForTests();
        useSettingsStore.setState({ activeTcg: "mtg" });
        loaded = [];
        vi.stubGlobal("Image", class { set src(address: string) { loaded.push(address); } });
        vi.spyOn(first, "printings").mockImplementation(async (name) => prints(name));
        vi.spyOn(second, "search").mockImplementation(async (name) => prints(name, "pokemon"));
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("have their lists and first pictures ready, asked of each card's own game: the way the person is going first", async () => {
        const allCards = [card("A"), card("B"), card("C", "pokemon"), card("D")];
        renderHook(() => usePreloadNeighborImages({ allCards, currentIndex: 1, navigationDirection: "next", preloadCount: 2 }));
        await later(400);
        expect(vi.mocked(first.printings).mock.calls.map(([name]) => name)).toEqual(["B", "A"]);
        expect(vi.mocked(second.search!).mock.calls.map(([name]) => name)).toEqual(["C"]);
        // The pictures the tiles will show: the small ones where the source has them for tiles
        expect(loaded).toEqual([
            "https://example.org/C/0/small", "https://example.org/C/1/small", "https://example.org/A/0/full", "https://example.org/A/1/full",
        ]);
        // Nothing is asked for again when the window goes there
        const { result } = renderHook(() => useCataloguePrintings("pokemon", "C"));
        expect(result.current.prints).toHaveLength(9);
        await later(400);
        expect(second.search).toHaveBeenCalledTimes(1);
    });

    it("have the pictures of a source behind the relay loaded through it, or not at all where there is none", async () => {
        const remove = addGameForTests(inventedModule);
        const allCards = [card("A"), { ...card("Old Lighthouse"), game: inventedModule.id }];
        const picture = "https://pictures.lantern-tide.example/cards/HB1-010.webp";
        for (const [status, expected] of [["unavailable", []], ["available", [`/api/relay?url=${encodeURIComponent(picture)}`]]] as const) {
            loaded = [];
            setServerStatusForTests(status);
            const view = renderHook(() => usePreloadNeighborImages({ allCards, currentIndex: 0, navigationDirection: "next", preloadCount: 1 }));
            await later(400);
            expect(loaded).toEqual(expected);
            view.unmount();
        }
        setServerStatusForTests("checking");
        remove();
    });

    it("of a game whose whole catalogue would have to be loaded for it are passed over, and the others are not", async () => {
        let phase: "none" | "loading" | "failed" | "ready" = "none";
        const catalogue = { ...inventedModule.catalogue!, bulk: { ...inventedModule.catalogue!.bulk!, state: () => ({ phase }) } };
        const printings = vi.spyOn(catalogue, "printings");
        const remove = addGameForTests({ ...inventedModule, catalogue });
        const other = { ...card("Old Lighthouse"), game: inventedModule.id };
        const look = async (allCards: CardOption[]) => {
            const view = renderHook(() => usePreloadNeighborImages({ allCards, currentIndex: 0, navigationDirection: "next" }));
            await later(400);
            view.unmount();
        };
        for (phase of ["none", "loading", "failed"] as const) await look([card("A"), other, card("B")]);
        expect(printings).not.toHaveBeenCalled();
        expect(vi.mocked(first.printings).mock.calls.map(([name]) => name)).toEqual(["A", "B"]);
        // Nor for the card on screen, whose neighbours do not wait for it
        phase = "none";
        await look([other, card("C")]);
        expect(printings).not.toHaveBeenCalled();
        expect(vi.mocked(first.printings)).toHaveBeenLastCalledWith("C", expect.anything());
        phase = "ready";
        await look([card("A"), other]);
        expect(printings).toHaveBeenCalledTimes(1);
        remove();
    });

    it("wait for the list of the card on screen", async () => {
        let answer!: (list: Printing[]) => void;
        vi.mocked(first.printings).mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
        renderHook(() => usePreloadNeighborImages({ allCards: [card("A"), card("B")], currentIndex: 0, navigationDirection: null }));
        await later(1000);
        expect(vi.mocked(first.printings).mock.calls.map(([name]) => name)).toEqual(["A"]);
        answer(prints("A"));
        await later(1);
        expect(vi.mocked(first.printings).mock.calls.map(([name]) => name)).toEqual(["A", "B"]);
    });

    it("are not asked for when the person has already moved on, and a request nobody waits for is stopped", async () => {
        let signal: AbortSignal | undefined;
        vi.mocked(first.printings).mockImplementation((_name, context) => { signal = context.signal; return new Promise(() => { }); });
        const view = renderHook(({ at }) => usePreloadNeighborImages({ allCards: [card("A"), card("B"), card("C")], currentIndex: at, navigationDirection: "next" }), { initialProps: { at: 0 } });
        await later(350);
        expect(signal?.aborted).toBe(false);
        view.rerender({ at: 1 });
        expect(signal?.aborted).toBe(true);
        view.unmount();
        await later(1000);
        expect(vi.mocked(first.printings).mock.calls.map(([name]) => name)).toEqual(["A"]);
    });

    it("a list that cannot be had is no trouble, and nothing is asked for a card of a game with no catalogue", async () => {
        vi.mocked(first.printings).mockRejectedValue(new Error("offline"));
        renderHook(() => usePreloadNeighborImages({ allCards: [card("mine", "own-game"), card("B")], currentIndex: 0, navigationDirection: null }));
        await later(1000);
        expect(vi.mocked(first.printings).mock.calls.map(([name]) => name)).toEqual(["B"]);
        expect(loaded).toEqual([]);
    });
});
