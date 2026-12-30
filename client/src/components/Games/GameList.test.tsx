import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, within, act } from "@testing-library/react";
import { useState } from "react";
import { GameList } from "./GameList";
import { FIND_FIELD_FROM, matchesWordStart, usualSizeNote, type GameEntry } from "./format";
import { games } from "@/games/registry";
import { setServerStatusForTests } from "@/store/serverStatus";

/** A registry of the own game and `count` games with cards to search, some with a usual size of their own. */
function registryOf(count: number): GameEntry[] {
    const names = [
        "Disney Lorcana", "Flesh and Blood", "Magic: The Gathering", "One Piece Card Game", "Pokémon", "Riftbound",
        "Sorcery: Contested Realm", "Star Wars: Unlimited", "Yu-Gi-Oh!", "Altered", "Arkham Horror: The Card Game",
        "Battle Spirits Saga", "Cardfight!! Vanguard", "Digimon Card Game", "Dragon Ball Super Card Game", "Final Fantasy TCG",
        "Grand Archive", "Keyforge", "Lord of the Rings LCG", "Marvel Champions", "Netrunner", "Shadowverse Evolve",
        "Union Arena", "Weiss Schwarz", "Wixoss",
    ];
    const sizes: Record<string, GameEntry["usualCardSize"]> = { "Yu-Gi-Oh!": "japanese", "Union Arena": "japanese", "Keyforge": "poker" };
    return [
        { id: "own-game", name: "My own game", kind: "own", usualCardSize: null },
        ...names.slice(0, count).map((name, i) => ({ id: `g${i}`, name, kind: "catalogue" as const, usualCardSize: sizes[name] ?? "standard" })),
    ];
}

function Harness({ list, start, onChange }: { list: readonly GameEntry[]; start: string; onChange?: (game: string) => void }) {
    const [value, setValue] = useState(start);
    return (
        <div>
            <label id="game-label" htmlFor="game">Game</label>
            <GameList id="game" labelId="game-label" value={value} games={list} onChange={(game) => { setValue(game); onChange?.(game); }} />
            <button type="button">After</button>
        </div>
    );
}

const button = () => screen.getByRole("combobox", { name: "Game" });
const options = () => screen.getAllByRole("option");
const activeOption = (owner: HTMLElement = button()) => document.getElementById(owner.getAttribute("aria-activedescendant") ?? "");

afterEach(() => vi.useRealTimers());

describe("the game list, closed", () => {
    it("is a button labelled Game that shows the game and looks like the column's other menus", () => {
        render(<Harness list={registryOf(2)} start="g0" />);
        expect(button()).toHaveTextContent("Disney Lorcana");
        expect(button()).toHaveAttribute("aria-expanded", "false");
        expect(button()).toHaveAttribute("aria-haspopup", "listbox");
        expect(button().className).toContain("bg-arrow-down-icon");
        expect(button().className).toContain("rounded-lg");
        expect(button().className).toContain("pointer-coarse:min-h-11");
        expect(screen.queryByRole("listbox")).toBeNull();
    });

    it("shows the name of a game the list does not have, as it was given", () => {
        render(<div><label id="game-label" htmlFor="game">Game</label><GameList id="game" labelId="game-label" value="later-game" valueName="later-game" games={registryOf(2)} onChange={() => {}} /></div>);
        expect(button()).toHaveTextContent("later-game");
    });
});

describe("the game list, open", () => {
    it("lists the own game first with its line, then the games with cards to search by name under their heading", () => {
        render(<Harness list={registryOf(5).reverse()} start="g2" />);
        fireEvent.click(button());
        expect(button()).toHaveAttribute("aria-expanded", "true");
        const names = options().map((option) => option.firstElementChild?.nextElementSibling?.firstElementChild?.textContent);
        expect(names).toEqual(["My own game", "Disney Lorcana", "Flesh and Blood", "Magic: The Gathering", "One Piece Card Game", "Pokémon"]);
        expect(options()[0]).toHaveTextContent("Built from your own pictures");
        const group = screen.getByRole("group", { name: "Card search" });
        expect(within(group).getAllByRole("option")).toHaveLength(5);
        expect(screen.getByRole("listbox", { name: "Game" })).toBeInTheDocument();
    });

    it("marks the game in use with a check and its state, not with colour alone", () => {
        render(<Harness list={registryOf(5)} start="g2" />);
        fireEvent.click(button());
        const chosen = screen.getByRole("option", { name: /Magic: The Gathering/ });
        expect(chosen).toHaveAttribute("aria-selected", "true");
        expect(chosen.querySelector("svg")).not.toBeNull();
        expect(screen.getByRole("option", { name: /Pokémon/ })).toHaveAttribute("aria-selected", "false");
        expect(screen.getByRole("option", { name: /Pokémon/ }).querySelector("svg")).toBeNull();
    });

    it("gives a game's usual size beside it only when it is not the standard one", () => {
        render(<Harness list={registryOf(9)} start="g2" />);
        fireEvent.click(button());
        expect(screen.getByRole("option", { name: /Yu-Gi-Oh!/ })).toHaveTextContent("59 × 86 mm");
        expect(screen.getByRole("option", { name: /Pokémon/ }).textContent).not.toMatch(/mm|in/);
        expect(screen.getByRole("option", { name: /My own game/ }).textContent).not.toMatch(/\d/);
    });

    it("has rows 44 px tall on a touch screen", () => {
        render(<Harness list={registryOf(3)} start="g0" />);
        fireEvent.click(button());
        for (const option of options()) expect(option.className).toContain("pointer-coarse:min-h-11");
    });

    it("chooses a game on click, closes, and gives the focus back to the button", () => {
        const onChange = vi.fn();
        render(<Harness list={registryOf(5)} start="g2" onChange={onChange} />);
        fireEvent.click(button());
        fireEvent.click(screen.getByRole("option", { name: /Pokémon/ }));
        expect(onChange).toHaveBeenCalledWith("g4");
        expect(screen.queryByRole("listbox")).toBeNull();
        expect(button()).toHaveTextContent("Pokémon");
        expect(document.activeElement).toBe(button());
    });

    it("does not call a change when the game in use is chosen again", () => {
        const onChange = vi.fn();
        render(<Harness list={registryOf(5)} start="g2" onChange={onChange} />);
        fireEvent.click(button());
        fireEvent.click(screen.getByRole("option", { name: /Magic/ }));
        expect(onChange).not.toHaveBeenCalled();
        expect(screen.queryByRole("listbox")).toBeNull();
    });

    it("closes on a click outside, without a change", () => {
        const onChange = vi.fn();
        render(<Harness list={registryOf(5)} start="g2" onChange={onChange} />);
        fireEvent.click(button());
        fireEvent.mouseDown(document.body);
        expect(screen.queryByRole("listbox")).toBeNull();
        expect(onChange).not.toHaveBeenCalled();
    });

    it("follows the pointer with the option in view", () => {
        render(<Harness list={registryOf(5)} start="g2" />);
        fireEvent.click(button());
        fireEvent.mouseMove(screen.getByRole("option", { name: /One Piece/ }));
        expect(activeOption()).toHaveTextContent("One Piece Card Game");
    });
});

describe("a game whose pictures this site cannot load", () => {
    const relayed = [{ needsServer: false, relay: [] }];
    const list: GameEntry[] = [
        { id: "own-game", name: "My own game", kind: "own", usualCardSize: null, sources: [] },
        { id: "a", name: "Arcane Tides", kind: "catalogue", usualCardSize: "standard", sources: [{ needsServer: false }, { needsServer: true }] },
        { id: "b", name: "Cinder Crown", kind: "catalogue", usualCardSize: "japanese", sources: relayed },
    ];
    const reason = "Its pictures can't be loaded on this site";

    it("says so under its name, keeps its size, and can still be chosen", () => {
        setServerStatusForTests("unavailable");
        const onChange = vi.fn();
        render(<Harness list={list} start="a" onChange={onChange} />);
        fireEvent.click(button());
        expect(options().map((option) => option.textContent?.includes(reason))).toEqual([false, false, true]);
        expect(options()[2]).toHaveTextContent("Cinder Crown" + reason + "59 × 86 mm");
        fireEvent.click(options()[2]);
        expect(onChange).toHaveBeenCalledWith("b");
    });

    it("says nothing where there is a way to load them, nor of the games of this version anywhere", () => {
        setServerStatusForTests("available");
        const { unmount } = render(<Harness list={list} start="a" />);
        fireEvent.click(button());
        expect(screen.queryByText(reason)).toBeNull();
        unmount();
        setServerStatusForTests("unavailable");
        render(<Harness list={games().filter((game) => !game.sources.every((source) => source.relay))} start="mtg" />);
        fireEvent.click(button());
        expect(screen.queryByText(reason)).toBeNull();
    });
});

describe("the game list with the keyboard", () => {
    it("handles the release of Space on the button too, which some browsers otherwise take as a click that closes the list again", () => {
        render(<Harness list={registryOf(5)} start="g2" />);
        button().focus();
        fireEvent.keyDown(button(), { key: " " });
        expect(button()).toHaveAttribute("aria-expanded", "true");
        // Not left to the browser (false: its default was prevented)
        expect(fireEvent.keyUp(button(), { key: " " })).toBe(false);
        expect(button()).toHaveAttribute("aria-expanded", "true");
        // The release of any other key is
        expect(fireEvent.keyUp(button(), { key: "ArrowDown" })).toBe(true);
    });

    describe("and the scrolling of the column it is in", () => {
        let top = 100;
        const column = () => screen.getByTestId("column");
        const show = (onChange: (game: string) => void) => {
            top = 100;
            render(<div data-testid="column"><Harness list={registryOf(5)} start="g2" onChange={onChange} /></div>);
            vi.spyOn(button(), "getBoundingClientRect").mockImplementation(() => ({ top, bottom: top + 40, left: 0, right: 200, width: 200, height: 40, x: 0, y: top, toJSON: () => "" }));
            button().focus();
            fireEvent.click(button());
        };

        it("stays open when the event of a scroll from before it opened arrives, so the keys pressed next are the list's", () => {
            // The button was scrolled into view and clicked at once: the browser reports the scroll a frame later
            const onChange = vi.fn();
            show(onChange);
            fireEvent.scroll(column());
            expect(button()).toHaveAttribute("aria-expanded", "true");
            fireEvent.keyDown(button(), { key: "ArrowDown" });
            fireEvent.keyDown(button(), { key: "Enter" });
            expect(onChange.mock.calls).toEqual([["g3"]]);
        });

        it("closes when the button moves away from under it", () => {
            show(vi.fn());
            top = 60;
            fireEvent.scroll(column());
            expect(button()).toHaveAttribute("aria-expanded", "false");
        });
    });

    it("opens with the arrows on the game in use, as the button's active option, and moves through the options", () => {
        render(<Harness list={registryOf(5)} start="g2" />);
        button().focus();
        fireEvent.keyDown(button(), { key: "ArrowDown" });
        expect(button()).toHaveAttribute("aria-expanded", "true");
        expect(button()).toHaveAttribute("aria-controls", screen.getByRole("listbox").id);
        expect(activeOption()).toHaveTextContent("Magic: The Gathering");
        fireEvent.keyDown(button(), { key: "ArrowDown" });
        expect(activeOption()).toHaveTextContent("One Piece Card Game");
        fireEvent.keyDown(button(), { key: "ArrowUp" });
        fireEvent.keyDown(button(), { key: "ArrowUp" });
        expect(activeOption()).toHaveTextContent("Flesh and Blood");
        // The focus stays on the button the whole time
        expect(document.activeElement).toBe(button());
    });

    it("goes to the first and last options with Home and End, and stops at the ends", () => {
        render(<Harness list={registryOf(5)} start="g2" />);
        fireEvent.keyDown(button(), { key: "Enter" });
        fireEvent.keyDown(button(), { key: "End" });
        expect(activeOption()).toHaveTextContent("Pokémon");
        fireEvent.keyDown(button(), { key: "ArrowDown" });
        expect(activeOption()).toHaveTextContent("Pokémon");
        fireEvent.keyDown(button(), { key: "Home" });
        expect(activeOption()).toHaveTextContent("My own game");
        fireEvent.keyDown(button(), { key: "ArrowUp" });
        expect(activeOption()).toHaveTextContent("My own game");
    });

    it("opens on Home and End too, there", () => {
        render(<Harness list={registryOf(5)} start="g2" />);
        fireEvent.keyDown(button(), { key: "End" });
        expect(activeOption()).toHaveTextContent("Pokémon");
    });

    it("chooses with Enter and gives the focus back to the button", () => {
        const onChange = vi.fn();
        render(<Harness list={registryOf(5)} start="g2" onChange={onChange} />);
        button().focus();
        fireEvent.keyDown(button(), { key: "ArrowDown" });
        fireEvent.keyDown(button(), { key: "ArrowDown" });
        fireEvent.keyDown(button(), { key: "Enter" });
        expect(onChange).toHaveBeenCalledWith("g3");
        expect(screen.queryByRole("listbox")).toBeNull();
        expect(document.activeElement).toBe(button());
    });

    it("chooses with Space, and with Alt and the up arrow", () => {
        const onChange = vi.fn();
        render(<Harness list={registryOf(5)} start="g2" onChange={onChange} />);
        fireEvent.keyDown(button(), { key: " " });
        fireEvent.keyDown(button(), { key: "ArrowDown" });
        fireEvent.keyDown(button(), { key: " " });
        expect(onChange).toHaveBeenLastCalledWith("g3");
        fireEvent.keyDown(button(), { key: "ArrowDown" });
        fireEvent.keyDown(button(), { key: "ArrowDown" });
        fireEvent.keyDown(button(), { key: "ArrowUp", altKey: true });
        expect(onChange).toHaveBeenLastCalledWith("g4");
    });

    it("closes with Escape, changing nothing, with the focus on the button", () => {
        const onChange = vi.fn();
        render(<Harness list={registryOf(5)} start="g2" onChange={onChange} />);
        button().focus();
        fireEvent.keyDown(button(), { key: "ArrowDown" });
        fireEvent.keyDown(button(), { key: "ArrowDown" });
        fireEvent.keyDown(button(), { key: "Escape" });
        expect(screen.queryByRole("listbox")).toBeNull();
        expect(onChange).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(button());
        expect(button()).toHaveAttribute("aria-expanded", "false");
        expect(button()).not.toHaveAttribute("aria-activedescendant");
    });

    it("closes with Tab without choosing, so the focus moves on", () => {
        const onChange = vi.fn();
        render(<Harness list={registryOf(5)} start="g2" onChange={onChange} />);
        fireEvent.keyDown(button(), { key: "ArrowDown" });
        fireEvent.keyDown(button(), { key: "ArrowDown" });
        fireEvent.keyDown(button(), { key: "Tab" });
        expect(screen.queryByRole("listbox")).toBeNull();
        expect(onChange).not.toHaveBeenCalled();
    });

    it("finds a game by typing the start of its name, open or closed, and goes through games with the same letter", () => {
        vi.useFakeTimers();
        render(<Harness list={registryOf(9)} start="g0" />);
        button().focus();
        fireEvent.keyDown(button(), { key: "p" });
        expect(button()).toHaveAttribute("aria-expanded", "true");
        expect(activeOption()).toHaveTextContent("Pokémon");
        act(() => { vi.advanceTimersByTime(1000); });
        fireEvent.keyDown(button(), { key: "s" });
        expect(activeOption()).toHaveTextContent("Sorcery: Contested Realm");
        fireEvent.keyDown(button(), { key: "s" });
        expect(activeOption()).toHaveTextContent("Star Wars: Unlimited");
        act(() => { vi.advanceTimersByTime(1000); });
        fireEvent.keyDown(button(), { key: "m" });
        fireEvent.keyDown(button(), { key: "y" });
        expect(activeOption()).toHaveTextContent("My own game");
        // A space while typing a name is part of it, not a choice
        act(() => { vi.advanceTimersByTime(1000); });
        fireEvent.keyDown(button(), { key: "o" });
        fireEvent.keyDown(button(), { key: "n" });
        fireEvent.keyDown(button(), { key: "e" });
        fireEvent.keyDown(button(), { key: " " });
        expect(screen.getByRole("listbox")).toBeInTheDocument();
        expect(activeOption()).toHaveTextContent("One Piece Card Game");
    });
});

describe("the game list with many games", () => {
    it(`has a field to find a game from ${FIND_FIELD_FROM} games on, and none before`, () => {
        const { unmount } = render(<Harness list={registryOf(FIND_FIELD_FROM - 2)} start="g0" />);
        fireEvent.click(button());
        expect(screen.queryByRole("combobox", { name: "Find a game" })).toBeNull();
        unmount();
        render(<Harness list={registryOf(FIND_FIELD_FROM - 1)} start="g0" />);
        fireEvent.click(button());
        expect(screen.getByRole("combobox", { name: "Find a game" })).toBeInTheDocument();
    });

    it("puts the focus in the field, which finds games by the start of any word and keeps the own game in view", () => {
        render(<Harness list={registryOf(25)} start="g2" />);
        fireEvent.click(button());
        const find = screen.getByRole("combobox", { name: "Find a game" });
        expect(document.activeElement).toBe(find);
        expect(find).toHaveAttribute("aria-controls", screen.getByRole("listbox").id);
        fireEvent.change(find, { target: { value: "lor" } });
        expect(options().map((option) => option.textContent)).toEqual(["My own gameBuilt from your own pictures", "Disney Lorcana", "Lord of the Rings LCG"]);
        fireEvent.change(find, { target: { value: "card game" } });
        expect(within(screen.getByRole("group", { name: "Card search" })).getAllByRole("option").map((o) => o.textContent))
            .toEqual(["Arkham Horror: The Card Game", "Digimon Card Game", "Dragon Ball Super Card Game", "One Piece Card Game"]);
        fireEvent.change(find, { target: { value: "poke" } });
        expect(screen.getByRole("option", { name: /Pokémon/ })).toBeInTheDocument();
    });

    it("moves through what is found with the arrows and chooses with Enter, giving the focus back to the button", () => {
        const onChange = vi.fn();
        render(<Harness list={registryOf(25)} start="g2" onChange={onChange} />);
        fireEvent.click(button());
        const find = screen.getByRole("combobox", { name: "Find a game" });
        // The first game found is the one Enter takes
        fireEvent.change(find, { target: { value: "s" } });
        expect(activeOption(find)).toHaveTextContent("Battle Spirits Saga");
        fireEvent.keyDown(find, { key: "ArrowDown" });
        expect(activeOption(find)).toHaveTextContent("Dragon Ball Super Card Game");
        fireEvent.keyDown(find, { key: "ArrowUp" });
        fireEvent.keyDown(find, { key: "ArrowUp" });
        expect(activeOption(find)).toHaveTextContent("My own game");
        fireEvent.change(find, { target: { value: "star" } });
        expect(activeOption(find)).toHaveTextContent("Star Wars: Unlimited");
        fireEvent.keyDown(find, { key: "Enter" });
        expect(onChange).toHaveBeenCalledWith("g7");
        expect(screen.queryByRole("listbox")).toBeNull();
        expect(document.activeElement).toBe(button());
    });

    it("says when nothing matches and points to the own game", () => {
        render(<Harness list={registryOf(25)} start="g2" />);
        fireEvent.click(button());
        fireEvent.change(screen.getByRole("combobox", { name: "Find a game" }), { target: { value: "zzq" } });
        expect(screen.getByRole("status")).toHaveTextContent("No game matches “zzq”. For anything else, choose My own game.");
        expect(options()).toHaveLength(1);
        expect(screen.queryByRole("group", { name: "Card search" })).toBeNull();
    });

    it("closes with Escape and with Tab from the field, giving the focus back to the button", () => {
        const onChange = vi.fn();
        render(<Harness list={registryOf(25)} start="g2" onChange={onChange} />);
        fireEvent.click(button());
        fireEvent.keyDown(screen.getByRole("combobox", { name: "Find a game" }), { key: "Escape" });
        expect(screen.queryByRole("listbox")).toBeNull();
        expect(document.activeElement).toBe(button());
        fireEvent.click(button());
        fireEvent.keyDown(screen.getByRole("combobox", { name: "Find a game" }), { key: "Tab" });
        expect(screen.queryByRole("listbox")).toBeNull();
        expect(document.activeElement).toBe(button());
        expect(onChange).not.toHaveBeenCalled();
    });

    it("starts the search with a letter typed on the closed button", () => {
        render(<Harness list={registryOf(25)} start="g2" />);
        fireEvent.keyDown(button(), { key: "w" });
        expect(screen.getByRole("combobox", { name: "Find a game" })).toHaveValue("w");
        expect(within(screen.getByRole("group", { name: "Card search" })).getAllByRole("option").map((o) => o.textContent))
            .toEqual(["Star Wars: Unlimited", "Weiss Schwarz", "Wixoss"]);
    });
});

describe("the game list of this version", () => {
    it("has the own game and the games of the registry", () => {
        render(<Harness list={games()} start="mtg" />);
        fireEvent.click(button());
        expect(options()[0]).toHaveTextContent("My own game");
        expect(screen.getByRole("group", { name: "Card search" })).toBeInTheDocument();
        expect(options().length).toBe(games().length);
        expect(screen.queryByRole("combobox", { name: "Find a game" })).toBeNull();
    });
});

describe("finding by the start of a word", () => {
    it.each([
        ["Disney Lorcana", "lor", true],
        ["Disney Lorcana", "orc", false],
        ["Yu-Gi-Oh!", "oh", true],
        ["Pokémon", "poke", true],
        ["Pokémon", "POKÉ", true],
        ["Sorcery: Contested Realm", "contested r", true],
        ["Magic: The Gathering", "", true],
    ])("%s with %s: %s", (name, typed, found) => {
        expect(matchesWordStart(name, typed)).toBe(found);
    });
});

describe("the usual size beside a game", () => {
    it("is in the unit the size is defined in, and absent for the standard size and for no size", () => {
        expect(usualSizeNote({ id: "a", name: "A", kind: "catalogue", usualCardSize: "japanese" })).toBe("59 × 86 mm");
        expect(usualSizeNote({ id: "a", name: "A", kind: "catalogue", usualCardSize: "poker" })).toBe("2.5 × 3.5 in");
        expect(usualSizeNote({ id: "a", name: "A", kind: "catalogue", usualCardSize: "standard" })).toBeNull();
        expect(usualSizeNote({ id: "a", name: "A", kind: "own", usualCardSize: null })).toBeNull();
    });
});
