import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { CardOption } from "../../../../../shared/types";
import { FilterSortSection } from "./FilterSortSection";
import { useSettingsStore } from "@/store/settings";
import { addGameForTests } from "@/games/registry";
import type { GameModule } from "@/games/types";
import { inventedModule } from "@/games/invented/smallCatalogue.testutil";

/** A game that declares its own filters and sorts, and the list's sections */
const game: GameModule = {
    ...inventedModule,
    pageFilters: [
        { id: "categories", label: "List Sections", field: "category", control: "chips", options: "from-results" },
        { id: "kind", label: "Type", field: "type", control: "chips", options: "from-results" },
        { id: "colour", label: "Color", field: "color", control: "chips", options: [{ value: "red", label: "Red" }, { value: "yellow", label: "Yellow" }, { value: "blue", label: "Blue" }] },
        { id: "cost", label: "Cost", field: "cost", control: "chips", options: "from-results" },
        { id: "rank", label: "Rank", field: "rank", control: "chips", options: "from-results" },
    ],
    pageSorts: [
        { id: "manual", label: "Manual", field: "order", firstDirection: "asc" },
        { id: "name", label: "Name", field: "name", firstDirection: "asc" },
        { id: "cost", label: "Cost", field: "cost", firstDirection: "asc" },
    ],
};
let order = 0;
const card = (attributes: CardOption["attributes"], more: Partial<CardOption> = {}): CardOption => ({
    uuid: `c${++order}`, name: `Card ${order}`, order, isUserUpload: false, game: game.id, type_line: String(attributes?.type), attributes, category: "Crew", ...more,
});
const cards: CardOption[] = [
    card({ type: "Place", cost: 10 }, { category: "Places" }),
    card({ type: "Ally", color: "blue", cost: 2 }),
    card({ type: "Ally", color: "red", cost: 1 }),
    // Another game's card, and the back of one: they have nothing to offer here
    card({ type: "Foreign", color: "green" }, { game: "mtg" }),
    card({ type: "Other side" }, { linkedFrontId: "c1" }),
];

const chips = (filter: string) => within(screen.getByRole("group", { name: filter })).getAllByRole("button");
const chip = (filter: string, value: string) => within(screen.getByRole("group", { name: filter })).getByRole("button", { name: value });
const stored = () => useSettingsStore.getState().filterByFacet;

let remove: () => void;
beforeEach(() => {
    remove = addGameForTests(game);
    useSettingsStore.getState().loadProjectSettings({ activeTcg: game.id });
});
afterEach(() => remove());

describe("Filter & Sort of a game that declares its own", () => {
    it("draws each filter with the values its cards have, in their order, and none that has no value", () => {
        render(<FilterSortSection cards={cards} />);
        expect(chips("Type").map((c) => c.textContent)).toEqual(["Ally", "Place"]);
        expect(chips("Color").map((c) => c.textContent)).toEqual(["Red", "Blue"]);
        expect(chips("Cost").map((c) => c.textContent)).toEqual(["1", "2", "10"]);
        expect(screen.queryByText("Rank")).toBeNull();
        // The list's sections keep their control and their place, before the game's own filters
        const headings = screen.getAllByRole("button").map((b) => b.textContent).filter((text) => ["List Sections", "Type", "Color", "Cost"].includes(text ?? ""));
        expect(headings).toEqual(["List Sections", "Type", "Color", "Cost"]);
        // The first two games' controls are not there, nor the types nobody declared
        for (const theirs of ["Card Types", "Mana Value", "Match Type", "Energy Type"]) expect(screen.queryByText(theirs)).toBeNull();
    });

    it("chooses several values, kept for the game under the filter's name, and says which are on in more than colour", () => {
        render(<FilterSortSection cards={cards} />);
        expect(chip("Color", "Red")).toHaveAttribute("aria-pressed", "false");
        fireEvent.click(chip("Color", "Red"));
        fireEvent.click(chip("Color", "Blue"));
        expect(stored()).toEqual({ "lanterntide.colour": ["red", "blue"] });
        expect(chip("Color", "Red")).toHaveAttribute("aria-pressed", "true");
        expect(chip("Color", "Red").querySelector("svg")).not.toBeNull();
        expect(chip("Type", "Ally").querySelector("svg")).toBeNull();
        fireEvent.click(chip("Color", "Red"));
        expect(stored()).toEqual({ "lanterntide.colour": ["blue"] });
        fireEvent.click(chip("Color", "Blue"));
        expect(stored()).toEqual({});
    });

    it("keeps showing a value that is chosen when no card has it any more, so it can be taken away", () => {
        useSettingsStore.setState({ filterByFacet: { "lanterntide.rank": ["Captain"] } });
        render(<FilterSortSection cards={cards} />);
        expect(chips("Rank").map((c) => c.textContent)).toEqual(["Captain"]);
        fireEvent.click(chip("Rank", "Captain"));
        expect(screen.queryByText("Rank")).toBeNull();
    });

    it("clears one filter, or all of them and nothing of another game's", () => {
        useSettingsStore.setState({ filterByFacet: { "lanterntide.colour": ["red"], "lanterntide.kind": ["Ally"], "another.kind": ["Hero"] } });
        render(<FilterSortSection cards={cards} />);
        fireEvent.click(screen.getAllByTitle("Clear filters")[0]);
        expect(stored()).toEqual({ "lanterntide.colour": ["red"], "another.kind": ["Hero"] });
        fireEvent.click(screen.getByRole("button", { name: "Clear Filters" }));
        expect(stored()).toEqual({ "another.kind": ["Hero"] });
        expect(screen.queryByRole("button", { name: "Clear Filters" })).toBeNull();
    });

    it("sorts by what the game declares, and shows the cards' own order for a sort it does not have", () => {
        render(<FilterSortSection cards={cards} />);
        const sort = screen.getByRole("combobox");
        expect(within(sort).getAllByRole("option").map((option) => option.textContent)).toEqual(["Manual", "Name", "Cost"]);
        fireEvent.change(sort, { target: { value: "cost" } });
        expect(useSettingsStore.getState().sortBy).toBe("cost");
        act(() => useSettingsStore.setState({ sortBy: "another game's" }));
        expect(sort).toHaveValue("manual");
    });
});

describe("Filter & Sort of the games there were first", () => {
    it("has no other filter than before, whatever is stored of other games, and shows types nobody declared", () => {
        for (const id of ["mtg", "pokemon", "own-game"]) {
            useSettingsStore.getState().loadProjectSettings({ activeTcg: id, filterByFacet: { "lanterntide.colour": ["red"] } });
            const { unmount } = render(<FilterSortSection cards={[{ ...cards[1], game: id, type_line: "Trainer" }]} />);
            expect(screen.getByText("Card Types"), id).toBeInTheDocument();
            expect(screen.queryAllByRole("group"), id).toEqual([]);
            expect(screen.queryByRole("button", { name: "Clear Filters" }), id).toBeNull();
            unmount();
        }
    });
});
