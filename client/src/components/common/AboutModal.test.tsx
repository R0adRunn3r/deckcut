import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "fs";
import { gameIdentities } from "@/games/descriptions";
import { AboutModal } from "./AboutModal";

describe("the About window", () => {
    afterEach(() => { delete window.electronAPI; });

    it("says something of every game that has a catalogue, under its name", () => {
        render(<AboutModal isOpen onClose={vi.fn()} />);
        for (const { name } of gameIdentities().filter((game) => game.kind === "catalogue")) {
            expect(screen.getByText(name, { selector: "dt" }).nextElementSibling?.textContent).not.toBe("");
        }
    });

    it("names no publisher in its own lines, and links to the licence that is published with the site", () => {
        render(<AboutModal isOpen onClose={vi.fn()} />);
        expect(screen.getByText("Not affiliated with proxxied.com or with the publisher of any game.")).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "AGPL-3.0 license" })).toHaveAttribute("href", expect.stringMatching(/\/LICENSE\.txt$/));
        expect(screen.getByRole("link", { name: "source code" })).toHaveAttribute("href", "https://github.com/R0adRunn3r/deckcut");
        expect(screen.getByText("Community fork of Proxxied (proxies-at-home).")).toBeInTheDocument();
    });

    it("offers a donation and the author's other tools", () => {
        render(<AboutModal isOpen onClose={vi.fn()} />);
        expect(screen.getByRole("link", { name: "Buy me a coffee" })).toHaveAttribute("href", "https://ko-fi.com/r0adrunn3r");
        expect(screen.getByRole("link", { name: "More tools at punktomato.com" })).toHaveAttribute("href", "https://punktomato.com/");
    });

    it("shows the version of the root package.json on the web, with no update channel", () => {
        const { version } = JSON.parse(readFileSync("../package.json", "utf8")) as { version: string };
        render(<AboutModal isOpen onClose={vi.fn()} />);
        expect(screen.getByText(`Version ${version}`)).toBeInTheDocument();
        expect(screen.queryByText("Update Channel")).toBeNull();
    });
});
