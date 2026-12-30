/**
 * The upload column follows the game's module alone: a test-only game turns
 * each thing it can declare on and off, and the column shows or hides what
 * goes with it.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within, cleanup } from "@testing-library/react";
import type { GameModule, PictureSource } from "@/games/types";

const TEST_GAME = "test-only-game";

const testGame = vi.hoisted(() => ({ module: null as unknown as GameModule }));

vi.mock("@/games/registry", async (importOriginal) => {
    const original = await importOriginal<typeof import("@/games/registry")>();
    return {
        ...original,
        gameModule: (id: string | null | undefined) => (id === "test-only-game" ? testGame.module : original.gameModule(id)),
        games: () => [...original.games(), testGame.module],
        hasCatalogue: (id: string | null | undefined) => (id === "test-only-game" ? !!testGame.module.catalogue : original.hasCatalogue(id)),
    };
});

import { UploadSection } from "../UploadSection";
import { useSettingsStore } from "@/store/settings";
import { setServerStatusForTests } from "@/store/serverStatus";
import { gameModule, games } from "@/games/registry";

const base = () => games().find((game) => game.id === "pokemon")!;

function source(id: string, name: string, needsServer = false): PictureSource {
    return { ...base().sources[0], id, name, site: `https://${id}.example`, goodFor: `What ${name} is good for.`, needsServer, hosts: [], owns: () => false };
}

/** A game with everything off; each test turns on what it looks at. */
function bareGame(overrides: Partial<GameModule> = {}, capabilities: Partial<GameModule["capabilities"]> = {}): GameModule {
    const pokemon = base();
    return {
        ...pokemon,
        id: TEST_GAME,
        name: "Test Game",
        sources: [],
        list: { ...pokemon.list!, placeholder: "3 Test card", formats: [] },
        catalogue: { sharedNames: "first", offline: "cached-answers", resolve: pokemon.catalogue!.resolve, printings: pokemon.catalogue!.printings, printingId: pokemon.catalogue!.printingId },
        capabilities: {
            tokens: false, twoFaced: false, languages: [], printingOptions: [], listImporters: [], pictureListImport: null, tips: [],
            ...capabilities,
        },
        ...overrides,
    };
}

/** The main part of Upload Images: the label of the file input */
const uploadButton = () => document.querySelector<HTMLLabelElement>('label[for="upload-images-unified"]')!;

function show(module: GameModule) {
    testGame.module = module;
    useSettingsStore.setState({ activeTcg: TEST_GAME });
    return render(<UploadSection cardCount={0} />);
}

beforeEach(() => {
    cleanup();
    localStorage.clear();
});

describe("the upload column follows what the game declares", () => {
    it("takes the game's name from its module, in the list of games too", () => {
        show(bareGame());
        expect(screen.getByRole("combobox", { name: "Game" })).toHaveTextContent("Test Game");
        fireEvent.click(screen.getByRole("combobox", { name: "Game" }));
        expect(screen.getByRole("option", { name: /Test Game/ })).toHaveAttribute("aria-selected", "true");
    });

    it("with a list and a catalogue: the list box with the game's placeholder, and Fetch Cards", () => {
        show(bareGame());
        expect(screen.getByLabelText("Decklist")).toHaveAttribute("placeholder", "3 Test card");
        expect(screen.getByRole("button", { name: "Fetch Cards" })).toBeInTheDocument();
        expect(screen.queryByText(/has no card search/)).toBeNull();
    });

    it("with a list whose placeholder is empty: the shared one", () => {
        const game = bareGame();
        show(bareGame({ list: { ...game.list!, placeholder: "" } }));
        expect((screen.getByLabelText("Decklist") as HTMLTextAreaElement).placeholder).toBe("One card per line, with how many:\n3 Card name\n1 Another card");
    });

    it("without a list or a catalogue: no list box, no card search, the paragraph, Upload Images as the primary action", () => {
        show(bareGame({ list: undefined, catalogue: undefined }));
        expect(screen.queryByLabelText("Decklist")).toBeNull();
        expect(screen.queryByRole("button", { name: "Fetch Cards" })).toBeNull();
        expect(screen.queryByRole("button", { name: /Advanced Search/ })).toBeNull();
        expect(screen.getByText(/Your own game has no card search/)).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "Add Cards" })).toBeInTheDocument();
        expect(uploadButton().className).toContain("bg-blue-600");
        expect(screen.getByRole("button", { name: "Clear Cards" })).toBeInTheDocument();
    });

    it("with a catalogue: Upload Images stays a secondary action", () => {
        show(bareGame());
        expect(uploadButton().className).not.toContain("bg-blue-600");
    });

    it("shows Line formats only when the game gives formats, and the line about languages only with its address", () => {
        const game = bareGame();
        show(game);
        expect(screen.queryByRole("button", { name: "Line formats" })).toBeNull();
        cleanup();
        show(bareGame({ list: { ...game.list!, formats: [{ label: "Name and number", examples: ["Test card 012"] }] } }));
        fireEvent.click(screen.getByRole("button", { name: "Line formats" }));
        expect(screen.getByText("Test card 012")).toBeInTheDocument();
        expect(screen.queryByText(/work too, with any/)).toBeNull();
        cleanup();
        show(bareGame(
            { list: { ...game.list!, formats: [{ label: "Name", examples: ["Test card"] }] } },
            { languageHelp: { label: "language code", url: "https://languages.example" } },
        ));
        expect(screen.getByRole("link", { name: "language code" })).toHaveAttribute("href", "https://languages.example");
    });

    it("shows the printing options the game declares, with its own hint", () => {
        show(bareGame());
        expect(screen.queryByRole("checkbox")).toBeNull();
        cleanup();
        show(bareGame({}, { printingOptions: [{ id: "excludeDigital", label: "Leave out digital cards", hint: "The game's own hint.", default: true }] }));
        const box = screen.getByLabelText("Leave out digital cards") as HTMLInputElement;
        expect(box.checked).toBe(true);
        expect(document.getElementById(box.getAttribute("aria-describedby")!)).toHaveTextContent("The game's own hint.");
        expect(screen.queryByLabelText(/promotional/)).toBeNull();
    });

    it("offers Advanced Search only for a catalogue with a search", () => {
        show(bareGame());
        expect(screen.queryByRole("button", { name: /Advanced Search/ })).toBeNull();
        cleanup();
        const game = bareGame();
        show(bareGame({ catalogue: { ...game.catalogue!, search: async () => [] } }));
        expect(screen.getByRole("button", { name: /Advanced Search/ })).toBeInTheDocument();
    });

    it("offers Add Associated Tokens only for a game with tokens", () => {
        show(bareGame());
        expect(screen.queryByRole("button", { name: /Add Associated Tokens/ })).toBeNull();
        cleanup();
        show(bareGame({}, { tokens: true }));
        expect(screen.getByRole("button", { name: /Add Associated Tokens/ })).toBeInTheDocument();
    });

    it("offers Import Deck and its tip, named after the game's list sites, only when there are some it can reach", () => {
        show(bareGame());
        expect(screen.queryByRole("heading", { name: "Import Deck" })).toBeNull();
        cleanup();
        const importers = [
            { id: "site-a", name: "Site A", site: "https://a.example", needsServer: true, matches: () => false, read: async () => ({ lines: [], leftOut: [] }) },
            { id: "site-b", name: "Site B", site: "https://b.example", needsServer: true, matches: () => false, read: async () => ({ lines: [], leftOut: [] }) },
        ];
        show(bareGame({}, { listImporters: importers }));
        expect(screen.getAllByRole("heading", { name: "Import Deck" }).length).toBeGreaterThan(0);
        expect(screen.getAllByPlaceholderText("Paste a list link…").length).toBeGreaterThan(0);
        const tip = screen.getByText(/Import a list from/);
        expect(tip).toHaveTextContent("Import a list from Site A or Site B to filter by its sections");
        expect(within(tip).getByRole("link", { name: "Site B" })).toHaveAttribute("href", "https://b.example");
        cleanup();
        setServerStatusForTests("unavailable");
        show(bareGame({}, { listImporters: importers }));
        expect(screen.queryByRole("heading", { name: "Import Deck" })).toBeNull();
        expect(screen.queryByText(/Import a list from/)).toBeNull();
    });

    it("puts the game's list of pictures in the Upload Images menu, under its own name, only when it can be reached", () => {
        const pictureListImport = { label: "Import a picture list", description: "A list saved elsewhere", accept: ".xml", needsServer: true };
        show(bareGame());
        fireEvent.click(screen.getByRole("button", { name: "Select mode" }));
        expect(screen.queryByText("Import a picture list")).toBeNull();
        cleanup();
        show(bareGame({}, { pictureListImport }));
        fireEvent.click(screen.getByRole("button", { name: "Select mode" }));
        expect(screen.getByText("Import a picture list")).toBeInTheDocument();
        expect(screen.getByText("A list saved elsewhere")).toBeInTheDocument();
        expect(document.querySelector("input#import-mpc-xml")).toHaveAttribute("accept", ".xml");
        cleanup();
        setServerStatusForTests("unavailable");
        show(bareGame({}, { pictureListImport }));
        fireEvent.click(screen.getByRole("button", { name: "Select mode" }));
        expect(screen.queryByText("Import a picture list")).toBeNull();
    });

    it("shows the tips of every game, and the game's own after them only when it has some", () => {
        show(bareGame());
        expect(screen.getByText("You can upload any picture: your own designs, scans or downloads")).toBeInTheDocument();
        expect(screen.getByText(/To change a card art/)).toBeInTheDocument();
        expect(screen.queryByText(/Get pictures at/)).toBeNull();
        cleanup();
        show(bareGame({}, { tips: [{ id: "own-tip", needsServer: false, segments: ["Get pictures at ", { label: "Example", url: "https://example.com" }] }] }));
        expect(screen.getByText(/Get pictures at/)).toBeInTheDocument();
        expect(screen.getByRole("link", { name: /Example/ })).toHaveAttribute("href", "https://example.com");
    });

    it("says where the pictures come from: nothing with no source, a link with one, a choice with two", () => {
        show(bareGame());
        expect(screen.queryByText("Pictures:")).toBeNull();
        cleanup();
        show(bareGame({ sources: [source("only-src", "Only Source")] }));
        const link = screen.getByRole("link", { name: /Pictures from Only Source/ });
        expect(link).toHaveAttribute("href", "https://only-src.example");
        expect(screen.queryByRole("button", { name: /Change source/ })).toBeNull();
        cleanup();
        show(bareGame({ sources: [source("first-src", "First Source"), source("second-src", "Second Source")] }));
        expect(screen.getByRole("button", { name: "Pictures from First Source. Change source" })).toBeInTheDocument();
    });
});

describe("the registry itself is left as it is", () => {
    it("answers for the real games", () => {
        expect(gameModule("pokemon").name).toBe("Pokémon");
    });
});
