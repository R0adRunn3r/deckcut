import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { PictureSourceHeading } from "./PictureSourceMenu";
import { siteName } from "./format";
import { useSettingsStore } from "@/store/settings";
import { setServerStatusForTests } from "@/store/serverStatus";
import { pictureSourceOf } from "@/games/pictureSource";
import { DEFAULT_GAME, addGameForTests, gameModule, games } from "@/games/registry";
import { inventedModule } from "@/games/invented/smallCatalogue.testutil";

// The real games: the default one has two sources, another one, the own game none
const twoSources = DEFAULT_GAME;
const oneSource = games().find((game) => game.sources.length === 1)!.id;
const noSource = games().find((game) => game.sources.length === 0)!.id;
const [first, second] = gameModule(twoSources).sources;
const only = gameModule(oneSource).sources[0];

function heading(game: string) {
    return render(
        <div>
            <PictureSourceHeading game={game}><h6>Add Cards</h6></PictureSourceHeading>
            <textarea aria-label="After" />
        </div>,
    );
}

const trigger = () => screen.getByRole("button", { name: /Change source$/ });
const radio = (name: string) => screen.getByRole("radio", { name });

beforeEach(() => {
    useSettingsStore.setState({ pictureSourceByGame: {}, activeTcg: twoSources });
});

describe("where the pictures come from, for a game with several sources", () => {
    it("is a button at the right of the heading, named for screen readers, closed at first", () => {
        heading(twoSources);
        expect(trigger()).toHaveAccessibleName(`Pictures from ${first.name}. Change source`);
        expect(trigger()).toHaveTextContent(`Pictures:${first.name}`);
        expect(trigger()).toHaveAttribute("aria-expanded", "false");
        expect(trigger().className).toContain("pointer-coarse:min-h-11");
        expect(screen.queryByRole("group")).toBeNull();
    });

    it("opens the choice: its title, one row per source with its site and what it is good for, the one in use marked, and the footer", () => {
        heading(twoSources);
        fireEvent.click(trigger());
        expect(trigger()).toHaveAttribute("aria-expanded", "true");
        const group = screen.getByRole("group", { name: "Where the pictures come from" });
        expect(trigger()).toHaveAttribute("aria-controls", group.parentElement!.id);
        expect(radio(first.name)).toBeChecked();
        expect(radio(second.name)).not.toBeChecked();
        expect(radio(first.name)).toHaveAccessibleDescription(first.goodFor);
        expect(radio(second.name)).toHaveAccessibleDescription(second.goodFor);
        expect(within(group).getByRole("link", { name: siteName(first.site) })).toHaveAttribute("href", first.site);
        expect(within(group).getByRole("link", { name: siteName(second.site) })).toHaveAttribute("href", second.site);
        expect(screen.getByText("Remembered for this game. A single card can still take its picture from either, in its artwork window.")).toBeInTheDocument();
        // The source in use has its check, not only its colour
        expect(radio(first.name).closest("div")!.querySelector("svg")).not.toBeNull();
        expect(radio(second.name).closest("div")!.querySelector("svg")).toBeNull();
    });

    it("puts the focus on the source in use when it opens", () => {
        heading(twoSources);
        fireEvent.click(trigger());
        expect(document.activeElement).toBe(radio(first.name));
    });

    it("chooses a source with a click on its row, for this game, closes and gives the focus back", () => {
        heading(twoSources);
        fireEvent.click(trigger());
        const row = radio(second.name).closest("label")!;
        fireEvent.pointerDown(row);
        fireEvent.click(row);
        expect(useSettingsStore.getState().pictureSourceByGame[twoSources]).toBe(second.id);
        expect(pictureSourceOf(twoSources)).toBe(second.id);
        expect(screen.queryByRole("group")).toBeNull();
        expect(document.activeElement).toBe(trigger());
        expect(trigger()).toHaveAccessibleName(`Pictures from ${second.name}. Change source`);
    });

    it("closes on a click on the row already chosen, changing nothing", () => {
        heading(twoSources);
        fireEvent.click(trigger());
        const row = radio(first.name).closest("label")!;
        fireEvent.pointerDown(row);
        fireEvent.click(row);
        expect(useSettingsStore.getState().pictureSourceByGame[twoSources]).toBeUndefined();
        expect(screen.queryByRole("group")).toBeNull();
    });

    it("changes the source with the keys and stays open; Enter and Escape close it with the focus on the button", () => {
        heading(twoSources);
        fireEvent.click(trigger());
        // A radio chosen from the keyboard: its click comes with no pointer before it
        fireEvent.click(radio(second.name));
        expect(useSettingsStore.getState().pictureSourceByGame[twoSources]).toBe(second.id);
        expect(screen.getByRole("group")).toBeInTheDocument();
        fireEvent.keyDown(radio(second.name), { key: "Enter" });
        expect(screen.queryByRole("group")).toBeNull();
        expect(document.activeElement).toBe(trigger());
        fireEvent.click(trigger());
        fireEvent.keyDown(radio(second.name), { key: "Escape" });
        expect(screen.queryByRole("group")).toBeNull();
        expect(document.activeElement).toBe(trigger());
    });

    it("closes on a click outside and when the focus leaves it", () => {
        heading(twoSources);
        fireEvent.click(trigger());
        fireEvent.mouseDown(document.body);
        expect(screen.queryByRole("group")).toBeNull();
        fireEvent.click(trigger());
        fireEvent.blur(radio(first.name), { relatedTarget: screen.getByRole("textbox", { name: "After" }) });
        expect(screen.queryByRole("group")).toBeNull();
    });

    it("shows a source that needs the server while none answers as unavailable, with the reason, and uses the other", () => {
        expect(second.needsServer).toBe(true);
        useSettingsStore.setState({ pictureSourceByGame: { [twoSources]: second.id } });
        setServerStatusForTests("unavailable");
        heading(twoSources);
        expect(trigger()).toHaveAccessibleName(`Pictures from ${first.name}. Change source`);
        fireEvent.click(trigger());
        expect(radio(second.name)).toBeDisabled();
        expect(radio(second.name)).toHaveAccessibleDescription("Needs the Deckcut server, which is not available here.");
        expect(radio(first.name)).toBeChecked();
        // Nothing of a card that takes its picture from the other
        expect(screen.getByText("Remembered for this game.")).toBeInTheDocument();
        // The choice is kept for when a server answers again
        expect(useSettingsStore.getState().pictureSourceByGame[twoSources]).toBe(second.id);
    });
});

describe("a source that is read through a relay", () => {
    it("is shown as unavailable where there is none, with the reason, and can be chosen where there is one", () => {
        const [relayed] = inventedModule.sources;
        const remove = addGameForTests({ ...inventedModule, sources: [{ ...relayed, id: "direct", name: "Direct Pictures", relay: undefined }, relayed] });
        try {
            setServerStatusForTests("unavailable");
            const { unmount } = heading(inventedModule.id);
            fireEvent.click(trigger());
            expect(radio(relayed.name)).toBeDisabled();
            expect(radio(relayed.name)).toHaveAccessibleDescription("Needs a picture relay, which is not set up here.");
            expect(radio("Direct Pictures")).toBeChecked();
            unmount();
            setServerStatusForTests("available");
            heading(inventedModule.id);
            fireEvent.click(trigger());
            expect(radio(relayed.name)).toBeEnabled();
            expect(radio(relayed.name)).toHaveAccessibleDescription(relayed.goodFor);
        } finally {
            remove();
        }
    });
});

describe("where the pictures come from, for other games", () => {
    it("is a plain link to the site of a game's only source", () => {
        heading(oneSource);
        const link = screen.getByRole("link", { name: `Pictures from ${only.name}, opens its site` });
        expect(link).toHaveAttribute("href", only.site);
        expect(link).toHaveAttribute("target", "_blank");
        expect(link).toHaveTextContent(`Pictures:${only.name}`);
        // Its whole name, wherever there is no room for it
        expect(link).toHaveAttribute("title", only.name);
        expect(screen.queryByRole("button")).toBeNull();
    });

    it("is nothing for a game without sources", () => {
        heading(noSource);
        expect(screen.getByRole("heading", { name: "Add Cards" })).toBeInTheDocument();
        expect(screen.queryByText("Pictures:")).toBeNull();
        expect(screen.queryByRole("link")).toBeNull();
        expect(screen.queryByRole("button")).toBeNull();
    });
});

describe("a site as its link reads", () => {
    it("is the host without www", () => {
        expect(siteName("https://www.example.com/path")).toBe("example.com");
        expect(siteName("https://pictures.example")).toBe("pictures.example");
    });
});
