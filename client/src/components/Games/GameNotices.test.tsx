import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { GameNotices } from "./GameNotices";
import { PictureNotice } from "./PictureNotice";
import { AboutModal } from "@/components/common/AboutModal";
import { useCanFetch } from "./useCanFetch";
import { addGameForTests, games } from "@/games/registry";
import type { BulkHandle, BulkState, GameModule } from "@/games/types";
import { inventedModule, inventedModuleWith, smallCatalogue } from "@/games/invented/smallCatalogue.testutil";
import { setServerStatusForTests } from "@/store/serverStatus";

/** A card list that is one download, set by hand. Its state is a new object each time, as a store of its own may give it. */
function cardList(first: BulkState) {
    let state = first;
    const listeners = new Set<() => void>();
    const handle: BulkHandle = {
        state: () => ({ ...state }),
        subscribe: (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        load: vi.fn(async () => { set({ phase: "loading" }); }),
    };
    const set = (next: BulkState) => {
        state = next;
        listeners.forEach((listener) => listener());
    };
    return { handle, set: (next: BulkState) => act(() => set(next)), listeners };
}

let remove: (() => void) | undefined;
function register(module: GameModule): GameModule {
    remove?.();
    remove = addGameForTests(module);
    return module;
}
const gameWith = (handle: BulkHandle) => register(inventedModuleWith({ ...smallCatalogue, bulk: handle }));

beforeEach(() => setServerStatusForTests("available"));
afterEach(() => {
    remove?.();
    remove = undefined;
});

describe("the line under Add Cards while a card list loads", () => {
    it("says that it is loading, how far, and nothing once it is there", () => {
        const list = cardList({ phase: "none" });
        const game = gameWith(list.handle);
        render(<GameNotices game={game} />);
        const line = screen.getByRole("status");
        // There from the start, out of sight: it takes no room, and a screen reader hears what comes in it
        expect(line).toBeEmptyDOMElement();
        expect(line).toHaveClass("sr-only");

        list.set({ phase: "loading" });
        expect(line).toHaveTextContent(/^Loading the card list…$/);
        expect(line).not.toHaveClass("sr-only");
        list.set({ phase: "loading", percent: 45 });
        expect(line).toHaveTextContent("Loading the card list… 45%");
        // The numbers are not read out one after the other
        expect(screen.getByText("45%")).toHaveAttribute("aria-live", "off");

        // What is under it stays where it is: its place is kept
        list.set({ phase: "ready", records: 30, asOf: 1 });
        expect(line).toBeEmptyDOMElement();
        expect(line).not.toHaveClass("sr-only");
        expect(line).toHaveClass("min-h-5");
    });

    it("says that it could not be loaded, why when that is known, and tries again on request", () => {
        const list = cardList({ phase: "failed" });
        const game = gameWith(list.handle);
        render(<GameNotices game={game} />);
        const line = screen.getByRole("status");
        expect(line).toHaveTextContent("The card list could not be loaded. Try again");
        list.set({ phase: "failed", problem: "Could not reach Lantern Index. Check your connection." });
        expect(line).toHaveTextContent("The card list could not be loaded. Could not reach Lantern Index. Check your connection. Try again");

        const button = screen.getByRole("button", { name: "Try again" });
        button.focus();
        fireEvent.click(button);
        expect(list.handle.load).toHaveBeenCalledTimes(1);
        expect(line).toHaveTextContent(/^Loading the card list…$/);
        // The button is gone: the focus is in its place, and the next Tab goes on from there
        expect(document.activeElement).toBe(line);
    });

    it("a try that is refused at once leaves the words and the button", async () => {
        const list = cardList({ phase: "failed" });
        vi.mocked(list.handle.load).mockRejectedValue(new Error("no"));
        render(<GameNotices game={gameWith(list.handle)} />);
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
        expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    });

    it("says nothing of a refresh that failed while there is a list to use", () => {
        const list = cardList({ phase: "ready", problem: "Lantern Index had a problem. Try again later." });
        render(<GameNotices game={gameWith(list.handle)} />);
        expect(screen.getByRole("status")).toBeEmptyDOMElement();
    });

    it("stops listening when it goes", () => {
        const list = cardList({ phase: "loading" });
        const { unmount } = render(<GameNotices game={gameWith(list.handle)} />);
        expect(list.listeners.size).toBe(1);
        unmount();
        expect(list.listeners.size).toBe(0);
    });
});

describe("a game whose pictures come through a relay", () => {
    function CanFetch({ game }: { game: string }) {
        return <button type="button" disabled={!useCanFetch(game)}>Fetch</button>;
    }

    it("says why its cards cannot be fetched where there is none, instead of what its card list does", () => {
        const game = gameWith(cardList({ phase: "loading" }).handle);
        render(<><GameNotices game={game} /><CanFetch game={game.id} /></>);
        expect(screen.getByText("Loading the card list…")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Fetch" })).toBeEnabled();

        act(() => setServerStatusForTests("unavailable"));
        expect(screen.getByRole("status")).toHaveTextContent(/^This game's pictures come through a relay this site doesn't have, so its cards can't be fetched here\. You can still add your own pictures\.$/);
        expect(screen.getByRole("button", { name: "Fetch" })).toBeDisabled();

        act(() => setServerStatusForTests("available"));
        expect(screen.getByRole("button", { name: "Fetch" })).toBeEnabled();
    });

    it("games whose pictures need no relay can be fetched on any site, and have nothing to say", () => {
        const readHere = games().filter((game) => game.kind === "own" || game.sources.some((source) => source.group === "catalogue" && !source.relay));
        expect(readHere.map((game) => game.id)).toEqual(expect.arrayContaining(["own-game", "mtg", "pokemon"]));
        for (const status of ["available", "unavailable"] as const) {
            setServerStatusForTests(status);
            for (const game of readHere) {
                const { container, unmount } = render(<GameNotices game={game} />);
                // A card list that is one download keeps its line, out of sight and without words
                expect(container.textContent, game.id).toBe("");
                unmount();
                const { unmount: done } = render(<CanFetch game={game.id} />);
                expect(screen.getByRole("button", { name: "Fetch" }), game.id).toBeEnabled();
                done();
            }
        }
    });
});

describe("what a game asks to have said", () => {
    it("is one line with its links where its pictures are listed, and nothing for a game that asks for nothing", () => {
        register(inventedModule);
        const { container } = render(<PictureNotice game={inventedModule.id} />);
        expect(container).toHaveTextContent("© Lantern Tide. Pictures: Lantern Index.");
        expect(screen.getByRole("link", { name: "Lantern Index" })).toHaveAttribute("href", "https://www.lantern-tide.example");
        expect(screen.getByRole("link", { name: "Lantern Index" })).toHaveAttribute("rel", "noopener noreferrer");
        for (const game of games().filter(({ notices }) => "none" in notices)) {
            expect(render(<PictureNotice game={game.id} />).container, game.id).toBeEmptyDOMElement();
        }
    });

    it("is in full in the About window, under the game's name; the games that ask for nothing are not there", () => {
        const { unmount } = render(<AboutModal isOpen onClose={() => undefined} />);
        const asking = games().filter(({ notices }) => !("none" in notices));
        expect(!!screen.queryByRole("region", { name: "Games and their sources" })).toBe(asking.length > 0);
        expect(screen.getByText(/^Community fork of/)).toBeInTheDocument();
        unmount();

        register(inventedModule);
        render(<AboutModal isOpen onClose={() => undefined} />);
        const section = screen.getByRole("region", { name: "Games and their sources" });
        expect(Array.from(section.querySelectorAll("dt"), (name) => name.textContent)).toEqual(games().filter(({ notices }) => !("none" in notices)).map(({ name }) => name));
        expect(section).toHaveTextContent("Lantern Tide and its pictures are made up for tests. Card data and pictures: Lantern Index.");
        // The lines that were there stay
        expect(screen.getByText(/^Community fork of/)).toBeInTheDocument();
        expect(screen.getByText(/^Not affiliated with/)).toBeInTheDocument();
    });
});
