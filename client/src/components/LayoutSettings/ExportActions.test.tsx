import { afterEach, describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { db } from "@/db";
import type { CardOption } from "../../../../shared/types";

const mocks = vi.hoisted(() => ({
    ExportImagesZip: vi.fn<(opts: { cards: CardOption[] }) => Promise<{ notice: string | null } | undefined>>(),
    ExportImagesIndividual: vi.fn<(opts: { cards: CardOption[] }) => Promise<{ notice: string | null } | undefined>>(),
}));

vi.mock("@/helpers/exportImagesZip", () => ({
    ExportImagesZip: mocks.ExportImagesZip,
    ExportImagesIndividual: mocks.ExportImagesIndividual,
}));

import { ExportActions } from "./ExportActions";
import { setServerStatusForTests } from "@/store/serverStatus";
import { ImageSource } from "../../../../shared/types";
import { useMissingPartStore } from "@/helpers/missingPart";
import { useToastStore } from "@/store/toast";
import { useSettingsStore } from "@/store/settings";
import { DEFAULT_GAME, addGameForTests, gameModule, games } from "@/games/registry";
import { inventedModule } from "@/games/invented/smallCatalogue.testutil";
import type { GameModule } from "@/games/types";

describe("ExportActions image export", () => {
    // The open project's cards, as the page passes them in (fronts and their linked backs)
    const projectCards: CardOption[] = [
        { uuid: "a1", name: "Delver of Secrets", order: 1, isUserUpload: false, projectId: "project-a", imageId: "img-a1", linkedBackId: "a1-back" },
        { uuid: "a1-back", name: "Insectile Aberration", order: 1, isUserUpload: false, projectId: "project-a", imageId: "img-a1-back", linkedFrontId: "a1" },
        { uuid: "a2", name: "Forest", order: 2, isUserUpload: false, projectId: "project-a", imageId: "img-a2" },
    ];
    const otherProjectCard: CardOption = {
        uuid: "b1", name: "Island", order: 1, isUserUpload: false, projectId: "project-b", imageId: "cardback_builtin_mtg",
    };

    beforeEach(async () => {
        vi.clearAllMocks();
        mocks.ExportImagesZip.mockResolvedValue(undefined);
        await db.cards.clear();
        await db.cards.bulkAdd([...projectCards, otherProjectCard]);
    });

    it("exports only the open project's cards", async () => {
        render(<ExportActions cards={projectCards} />);

        fireEvent.click(screen.getByText("Export Card Images"));

        await waitFor(() => expect(mocks.ExportImagesZip).toHaveBeenCalledTimes(1));
        const { cards } = mocks.ExportImagesZip.mock.calls[0][0];
        expect(cards.map((c) => c.uuid)).toEqual(["a1", "a1-back", "a2"]);
    });

    it("says so when the image files are below the project's resolution, and nothing otherwise", async () => {
        useToastStore.getState().clearToasts();
        mocks.ExportImagesZip.mockResolvedValue({ notice: null });
        render(<ExportActions cards={projectCards} />);
        fireEvent.click(screen.getAllByText("Export Card Images")[0]);
        await waitFor(() => expect(mocks.ExportImagesZip).toHaveBeenCalledTimes(1));
        expect(useToastStore.getState().toasts).toEqual([]);

        mocks.ExportImagesZip.mockResolvedValue({ notice: "Images saved at 900 DPI, not 1200." });
        fireEvent.click(screen.getAllByText("Export Card Images")[0]);
        await waitFor(() => expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual(["Images saved at 900 DPI, not 1200."]));
        useToastStore.getState().clearToasts();
    });
});

describe("ExportActions when a part of the app does not load", () => {
    it("has the message of a missing part shown instead of a failure", async () => {
        useToastStore.getState().clearToasts();
        vi.spyOn(console, "error").mockImplementation(() => { /* expected */ });
        mocks.ExportImagesZip.mockRejectedValue(new TypeError("error loading dynamically imported module: https://deckcut.example/assets/exportImagesZip-abc.js"));
        render(<ExportActions cards={[{ uuid: "c1", name: "Forest", order: 1, isUserUpload: false, projectId: "p", imageId: "img-1" }]} />);
        fireEvent.click(screen.getByText("Export Card Images"));
        await waitFor(() => expect(useMissingPartStore.getState().shown).toBe(true));
        expect(useToastStore.getState().toasts).toEqual([]);
        useMissingPartStore.getState().close();
        vi.restoreAllMocks();
    });
});

describe("ExportActions decklist modes", () => {
    const cards: CardOption[] = [
        { uuid: "c1", name: "Sol Ring", order: 1, isUserUpload: false, projectId: "p", imageId: "img-1", source: ImageSource.Scryfall },
    ];
    const withMpcCard: CardOption[] = [
        ...cards,
        { uuid: "c2", name: "Forest", order: 2, isUserUpload: false, projectId: "p", imageId: "mpc-1", source: ImageSource.MPC },
    ];

    /** The mode names offered by one of the split buttons. */
    function modesOf(buttonLabel: string): string[] {
        const group = screen.getByText(buttonLabel).closest("div.relative") as HTMLElement;
        fireEvent.click(group.querySelector('[aria-label="Select mode"]') as HTMLElement);
        const names = Array.from(group.querySelectorAll(".absolute button")).map((b) => b.firstChild?.textContent ?? "");
        fireEvent.click(group.querySelector('[aria-label="Select mode"]') as HTMLElement);
        return names;
    }

    it("offers MPC art IDs when a server is reachable", () => {
        render(<ExportActions cards={cards} />);
        expect(modesOf("Copy Decklist")).toContain("With MPC Art IDs");
        expect(modesOf("Download Decklist")).toContain("With MPC Art IDs (.txt)");
    });

    it("leaves them out without a server when no card comes from MPC, and falls back to Basic", () => {
        setServerStatusForTests("unavailable");
        render(<ExportActions cards={cards} />);
        expect(modesOf("Copy Decklist")).toEqual(["Basic"]);
        expect(modesOf("Download Decklist")).toEqual(["Basic (.txt)"]);
        // The default mode (With MPC Art IDs) is replaced by Basic on the buttons
        expect(screen.getByText("Basic")).toBeDefined();
        expect(screen.getByText("Basic (.txt)")).toBeDefined();
    });

    it("offers only the basic lists for a game whose picture sources have none of their own", () => {
        const own = games().find((game) => game.sources.length === 0)!;
        useSettingsStore.setState({ activeTcg: own.id });
        render(<ExportActions cards={cards} />);
        expect(modesOf("Copy Decklist")).toEqual(["Basic"]);
        expect(modesOf("Download Decklist")).toEqual(["Basic (.txt)"]);
        expect(screen.getByText("Basic")).toBeDefined();
        useSettingsStore.setState({ activeTcg: DEFAULT_GAME });
    });

    it("offers a card's own game's lists in a project of another game: the lists follow the cards as well", () => {
        const own = games().find((game) => game.sources.length === 0)!;
        const exports = gameModule(DEFAULT_GAME).sources.flatMap((source) => source.listExports ?? []);
        useSettingsStore.setState({ activeTcg: own.id });

        // A card that says it is of the first game, among the project's own
        const mixed: CardOption[] = [
            { uuid: "o1", name: "Mine", order: 1, isUserUpload: true, projectId: "p", imageId: "upload-1", game: own.id, source: ImageSource.UploadLibrary },
            { uuid: "m1", name: "Sol Ring", order: 2, isUserUpload: false, projectId: "p", imageId: "img-1", game: DEFAULT_GAME, source: ImageSource.Scryfall },
        ];
        const { unmount } = render(<ExportActions cards={mixed} />);
        expect(modesOf("Copy Decklist")).toEqual(["Basic", exports.find((e) => e.kind === "picture-ids")!.label]);
        expect(modesOf("Download Decklist")).toContain(exports.find((e) => e.kind === "order-file")!.label);
        unmount();

        // With only its own cards the project gets the basic lists alone
        render(<ExportActions cards={mixed.slice(0, 1)} />);
        expect(modesOf("Copy Decklist")).toEqual(["Basic"]);
        expect(modesOf("Download Decklist")).toEqual(["Basic (.txt)"]);
        useSettingsStore.setState({ activeTcg: DEFAULT_GAME });
    });

    it("takes the names of a source's own lists from the game's module", () => {
        useSettingsStore.setState({ activeTcg: DEFAULT_GAME });
        const exports = gameModule(DEFAULT_GAME).sources.flatMap((source) => source.listExports ?? []);
        render(<ExportActions cards={cards} />);
        expect(modesOf("Copy Decklist")).toEqual(["Basic", exports.find((e) => e.kind === "picture-ids")!.label]);
        expect(modesOf("Download Decklist")).toContain(exports.find((e) => e.kind === "order-file")!.label);
    });

    it("copies the cards of a game as its own lists write them, those that do not say their game included", async () => {
        const remove = addGameForTests(inventedModule);
        const writeText = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
        useSettingsStore.setState({ activeTcg: inventedModule.id });
        const watch = { name: "Harbor Watch (red)", isUserUpload: false, projectId: "p", set: "HB1", number: "001", ref: "HB1-001", variant: "red" };
        render(<ExportActions cards={[{ ...watch, uuid: "h1", order: 1, game: inventedModule.id }, { ...watch, uuid: "h2", order: 2 }]} />);
        fireEvent.click(screen.getByText("Copy Decklist"));
        await waitFor(() => expect(writeText).toHaveBeenCalledWith("2x Harbor Watch (red) [HB1-001]"));
        useSettingsStore.setState({ activeTcg: DEFAULT_GAME });
        useToastStore.getState().clearToasts();
        remove();
    });

    describe("of a game that knows its cards only once its card list is read", () => {
        let known = false;
        const recall = vi.fn(async () => { known = true; });
        const module: GameModule = {
            ...inventedModule,
            list: { ...inventedModule.list!, write: (card, quantity) => `${quantity}x ${card.name}${known ? "" : ` [${card.ref}]`}` },
            catalogue: { ...inventedModule.catalogue!, recall },
        };
        const watch: CardOption = { uuid: "h1", order: 1, name: "Harbor Watch (red)", isUserUpload: false, projectId: "p", set: "HB1", number: "001", ref: "HB1-001", game: module.id };
        let remove = () => { };
        beforeEach(() => {
            known = false;
            recall.mockClear();
            remove = addGameForTests(module);
            useSettingsStore.setState({ activeTcg: module.id });
        });
        afterEach(() => {
            useSettingsStore.setState({ activeTcg: DEFAULT_GAME });
            useToastStore.getState().clearToasts();
            vi.unstubAllGlobals();
            remove();
        });

        it("copies the list as it is once the card list is there, also after a new start of the page", async () => {
            const writeText = vi.fn().mockResolvedValue(undefined);
            Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
            render(<ExportActions cards={[watch]} />);
            expect(recall).not.toHaveBeenCalled();
            fireEvent.click(screen.getByText("Copy Decklist"));
            await waitFor(() => expect(writeText).toHaveBeenCalledWith("1x Harbor Watch (red)"));
        });

        it("hands the clipboard the list before it is written, where the browser takes one that is to come", async () => {
            const items: Record<string, Promise<Blob>>[] = [];
            vi.stubGlobal("ClipboardItem", class { constructor(item: Record<string, Promise<Blob>>) { items.push(item); } });
            const write = vi.fn().mockResolvedValue(undefined);
            Object.defineProperty(navigator, "clipboard", { value: { write }, configurable: true });
            render(<ExportActions cards={[watch]} />);
            fireEvent.click(screen.getByText("Copy Decklist"));
            expect(write).toHaveBeenCalledTimes(1);
            const text = await items[0]["text/plain"];
            expect(await new Response(await text.arrayBuffer()).text()).toBe("1x Harbor Watch (red)");
        });

        it("says more in each line when the card list cannot be read", async () => {
            recall.mockRejectedValueOnce(new Error("no database"));
            const writeText = vi.fn().mockResolvedValue(undefined);
            Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
            render(<ExportActions cards={[watch]} />);
            fireEvent.click(screen.getByText("Copy Decklist"));
            await waitFor(() => expect(writeText).toHaveBeenCalledWith("1x Harbor Watch (red) [HB1-001]"));
        });

        it("saves the same list as a file", async () => {
            const saved: Blob[] = [];
            vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => { saved.push(blob as Blob); return "blob:x"; });
            render(<ExportActions cards={[watch]} />);
            fireEvent.click(screen.getByText("Download Decklist"));
            await waitFor(() => expect(saved).toHaveLength(1));
            expect(await new Response(await saved[0].arrayBuffer()).text()).toBe("1x Harbor Watch (red)");
        });
    });

    it("keeps them without a server when the project has MPC cards", () => {
        setServerStatusForTests("unavailable");
        render(<ExportActions cards={withMpcCard} />);
        expect(modesOf("Copy Decklist")).toContain("With MPC Art IDs");
        expect(modesOf("Download Decklist")).toContain("With MPC Art IDs (.txt)");
    });
});
