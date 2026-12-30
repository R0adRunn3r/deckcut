/**
 * The parts that lists, the store, the interface and the import have in one
 * another's work, tried together on a game whose catalogue is one download:
 * the app's own import, database and interface, over the game's own files.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { GameNotices } from "@/components/Games/GameNotices";
import { ToastContainer } from "@/components/common/ToastContainer";
import { db } from "@/db";
import { ImportOrchestrator } from "@/helpers/ImportOrchestrator";
import { toIntent, type ImportIntent } from "@/helpers/importParsers";
import { findBestMpcMatches } from "@/helpers/mpcImportIntegration";
import { useProjectStore } from "@/store/projectStore";
import { setServerStatusForTests } from "@/store/serverStatus";
import { useSettingsStore } from "@/store/settings";
import { useToastStore } from "@/store/toast";
import { useUndoRedoStore } from "@/store/undoRedo";
import { serveFiles, type ServedFiles } from "../conformance/bulk.testutil";
import { gameFolder } from "../recordedAnswers.testutil";
import { addGameForTests } from "../registry";
import { inPageForTests, setBulkRunnerForTests } from "../shared/openBulk";
import { inventedBulkModule as game } from "./catalogue.testutil";
import { inventedFiles, inventedRecords } from "./smallCatalogue.testutil";

vi.mock("@/helpers/mpcImportIntegration", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/helpers/mpcImportIntegration")>()),
    findBestMpcMatches: vi.fn(async () => []),
}));

let remove: () => void;
let backToBefore: () => void;
let served: ServedFiles;

beforeEach(async () => {
    remove = addGameForTests(game);
    backToBefore = setBulkRunnerForTests(inPageForTests);
    setServerStatusForTests("available");
    await game.catalogue!.forget!();
    for (const table of [db.cards, db.images, db.projects]) await table.clear();
    await db.projects.add({ id: "p", name: "P", createdAt: 0, lastOpenedAt: 0, cardCount: 0, settings: {} });
    useProjectStore.setState({ currentProjectId: "p" });
    useSettingsStore.setState({ activeTcg: game.id });
    useUndoRedoStore.setState({ undoStack: [], redoStack: [] });
    useToastStore.setState({ toasts: [], asking: [] });
    served = serveFiles(gameFolder("invented"), inventedFiles);
});
afterEach(() => {
    remove();
    backToBefore();
    setServerStatusForTests("checking");
    useSettingsStore.setState({ activeTcg: "mtg" });
});

const entries = (text: string, sourcePreference: ImportIntent["sourcePreference"]) => game.list!.read(text).lines.map(toIntent).map((entry) => ({ ...entry, sourcePreference }));
const fronts = async () => (await db.cards.toArray()).filter((card) => !card.linkedFrontId).sort((a, b) => a.order - b.order);

describe("a card list that could not be loaded", () => {
    it("is asked for again as soon as the person asks, however short ago the last try was", async () => {
        vi.spyOn(console, "error").mockImplementation(() => { });
        const bulk = game.catalogue!.bulk!;
        render(<GameNotices game={game} />);
        const busy = () => new Response("", { status: 429 });
        served.instead = Object.fromEntries(Object.keys(inventedFiles).map((address) => [address, busy]));
        await act(async () => { await bulk.load().catch(() => undefined); });
        expect(screen.getByRole("status")).toHaveTextContent("The card list could not be loaded. Lantern Index is busy. Try again in a minute. Try again");

        // By itself the store leaves the source alone for a while
        served.instead = {};
        served.requests.length = 0;
        await expect(game.catalogue!.sets!("en")).rejects.toThrow();
        expect(served.requests).toEqual([]);

        fireEvent.click(screen.getByRole("button", { name: "Try again" }));
        await waitFor(() => expect(bulk.state()).toMatchObject({ phase: "ready", records: inventedRecords.length }));
        await waitFor(() => expect(screen.getByRole("status")).toBeEmptyDOMElement());
        expect(served.requests.length).toBeGreaterThan(0);
        vi.restoreAllMocks();
    });
});

describe("an import made again once the connection is back", () => {
    it("asks for the card list at once, and has its cards", async () => {
        vi.spyOn(console, "error").mockImplementation(() => { });
        served.offline = true;
        await ImportOrchestrator.process(entries("1x Night Market", "scryfall"));
        expect((await fronts()).map((card) => card.lookupError)).toEqual(["Could not reach Lantern Index. Check your connection."]);
        served.offline = false;
        served.requests.length = 0;
        await ImportOrchestrator.process(entries("1x Old Lighthouse", "scryfall"));
        expect(served.requests.length).toBeGreaterThan(0);
        expect((await fronts()).map((card) => [card.name, card.lookupError])).toEqual([["Night Market", "Could not reach Lantern Index. Check your connection."], ["Old Lighthouse", undefined]]);
        vi.restoreAllMocks();
    });
});

describe("a printing its source has no picture of", () => {
    it("is on the page as what it is, and says so instead of waiting for a picture", async () => {
        vi.spyOn(game.sources[0], "pictureUrl").mockReturnValue(null);
        try {
            await ImportOrchestrator.process(entries("2x Old Lighthouse", "scryfall"));
            // Also on cards that were there already, waiting for a community picture
            await ImportOrchestrator.process(entries("1x Night Market", "mpc"));
        } finally {
            vi.restoreAllMocks();
        }
        const noPicture = "No picture for this card at Lantern Index.";
        expect((await fronts()).map(({ name, ref, imageId, lookupError }) => ({ name, ref, imageId, lookupError }))).toEqual([
            ...[1, 2].map(() => ({ name: "Old Lighthouse", ref: "HB1-010", imageId: undefined, lookupError: noPicture })),
            { name: "Night Market", ref: "HB1-013", imageId: undefined, lookupError: noPicture },
        ]);
    });
});

describe("an import that waits for its card list", () => {
    it("says so over the page and under Add Cards until the cards can be looked up, and no longer", async () => {
        let answer = () => { };
        const held = new Promise<void>((resolve) => { answer = resolve; });
        const usual = vi.mocked(fetch).getMockImplementation()!;
        vi.mocked(fetch).mockImplementation(async (...asked) => { await held; return usual(...asked); });
        const { container: overThePage } = render(<ToastContainer />);
        const { container: underTheHeading } = render(<GameNotices game={game} />);
        expect(overThePage).toBeEmptyDOMElement();

        let importing!: ReturnType<typeof ImportOrchestrator.process>;
        act(() => { importing = ImportOrchestrator.process(entries("3x Harbor Watch (red)\n1x Night Market", "scryfall")); });
        await waitFor(() => expect(overThePage).toHaveTextContent("Loading the card list…"));
        expect(underTheHeading).toHaveTextContent("Loading the card list…");
        expect(await fronts()).toEqual([]);

        await act(async () => { answer(); await importing; });
        expect((await fronts()).map((card) => card.name)).toEqual(["Harbor Watch (red)", "Harbor Watch (red)", "Harbor Watch (red)", "Night Market"]);
        expect(overThePage).not.toHaveTextContent("Loading the card list…");
        expect(underTheHeading).not.toHaveTextContent("Loading the card list…");
        expect(useToastStore.getState().asking).toEqual([]);

        // With the list there, the next import has nothing to wait for
        await act(async () => { await ImportOrchestrator.process(entries("1x Old Lighthouse", "scryfall")); });
        expect(overThePage).not.toHaveTextContent("Loading the card list…");
    });

    it("does not say so for ever when the import is stopped", async () => {
        vi.mocked(fetch).mockImplementation(() => new Promise(() => { }));
        const stop = new AbortController();
        const importing = ImportOrchestrator.process(entries("1x Night Market", "scryfall"), { signal: stop.signal });
        await waitFor(() => expect(useToastStore.getState().asking).toEqual([game.id]));
        stop.abort();
        await importing.catch(() => undefined);
        expect(useToastStore.getState().asking).toEqual([]);
        expect(await fronts()).toEqual([]);
    });
});

describe("a list that looks for community pictures first", () => {
    it("has its shared names wait for a choice where the community has no picture, on the cards that were already there", async () => {
        await ImportOrchestrator.process(entries("Crew\n2x Captain Nell\n1x Fog Bell (red) [HB1-018]\n1xHB2-005\n1x Night Market\n1x Nobody Knows", "mpc"));
        expect(vi.mocked(findBestMpcMatches)).toHaveBeenCalled();
        const cards = await fronts();
        expect(cards.map(({ name, lookupError, awaitsChoice, category, source, game: of }) => ({ name, lookupError, awaitsChoice, category, source, game: of }))).toEqual([
            ...[1, 2].map(() => ({ name: "Captain Nell", lookupError: "4 cards have this name", awaitsChoice: true, category: "Crew", source: undefined, game: game.id })),
            { name: "Fog Bell (red) [HB1-018]", lookupError: "No card is exactly this", awaitsChoice: true, category: "Crew", source: undefined, game: game.id },
            { name: "Captain Nell (HB2-005)", lookupError: undefined, awaitsChoice: undefined, category: "Crew", source: game.sources[0].id, game: game.id },
            { name: "Night Market", lookupError: undefined, awaitsChoice: undefined, category: "Crew", source: game.sources[0].id, game: game.id },
            expect.objectContaining({ name: "Nobody Knows", lookupError: "Card not found at Lantern Index." }),
        ]);
        for (const card of cards) expect(!!card.imageId, card.name).toBe(!card.lookupError);
    });
});
