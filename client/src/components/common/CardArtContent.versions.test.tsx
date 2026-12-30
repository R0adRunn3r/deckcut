/** What the art window's tiles say of printings whose pictures may be the same: foil and not, two editions. */
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Printing } from "@/games/types";

const found = vi.hoisted(() => ({ prints: [] as unknown[] }));
vi.mock("@/hooks/useCataloguePrintings", () => ({ useCataloguePrintings: () => ({ prints: found.prints, isLoading: false, hasSearched: true }) }));
vi.mock("@/hooks/useCatalogueSearch", () => ({ useCatalogueSearch: () => ({ prints: found.prints, answered: "x", isLoading: false, hasSearched: true, error: null }) }));
vi.mock("@/hooks/useCatalogueSets", () => ({ useCatalogueSets: () => ({ sets: [], byId: new Map(), isLoading: false }) }));
vi.mock("./CardImageSvg", () => ({ CardImageSvg: ({ url }: { url: string }) => <img src={url} alt="" /> }));

import { inventedModule } from "@/games/invented/smallCatalogue.testutil";
import { addGameForTests } from "@/games/registry";
import { CardArtContent } from "./CardArtContent";

const address = (id: string) => `https://pictures.lantern-tide.example/cards/${id}.webp`;
const print = (id: string, number: string, variant?: string, name = "Harbor Watch"): Printing => ({
    ref: { game: inventedModule.id, source: "lanternindex", id }, name, set: "HB1", setName: "High Bells", number, lang: "en",
    ...(variant ? { variant } : {}), pictures: [{ full: address(id) }], attributes: {},
});

describe.each(["prints", "search"] as const)("the tiles of a list of printings (%s)", (mode) => {
    let remove = () => { };
    beforeEach(() => { remove = addGameForTests(inventedModule); });
    afterEach(() => remove());
    const show = (prints: Printing[], selected?: string) => {
        found.prints = prints;
        render(<CardArtContent artSource="scryfall" mode={mode} query="Harbor Watch" game={inventedModule.id} onSelectCard={vi.fn()} selectedArtId={selected} />);
        return screen.getAllByTestId("artwork-card");
    };
    const words = (tile: HTMLElement) => Array.from(tile.querySelectorAll("[data-testid=tile-caption] > div")).map((line) => line.textContent);

    it("say which each is, and its version, where a card's printings are of several versions", () => {
        const tiles = show([print("HB1-001", "001"), print("HB1-001-RF", "001", "Rainbow foil"), print("HB1-002", "002", "First edition")]);
        expect(tiles.map((tile) => tile.getAttribute("aria-label"))).toEqual(["Harbor Watch, High Bells 001", "Harbor Watch, High Bells 001, Rainbow foil", "Harbor Watch, High Bells 002, First edition"]);
        expect(tiles.map(words)).toEqual([["HB1 · 001"], ["HB1 · 001", "Rainbow foil"], ["HB1 · 002", "First edition"]]);
    });

    it("say nothing where they are all of one version", () => {
        const tiles = show([print("HB1-001", "001", "red"), print("HB1-002", "002", "red"), print("HB1-003", "003", "blue", "Yet another")]);
        expect(tiles.map((tile) => tile.getAttribute("aria-label"))).toEqual(["Harbor Watch, High Bells 001", "Harbor Watch, High Bells 002", "Yet another, High Bells 003"]);
        expect(tiles.flatMap(words)).toEqual([]);
    });

    it("have the ring of the one in use around its picture, not around the words", () => {
        const [tile] = show([print("HB1-001", "001"), print("HB1-001-RF", "001", "Rainbow foil")], address("HB1-001"));
        const ring = tile.querySelector(".ring-green-500")!;
        expect(ring.parentElement!.querySelector("img")).toBeTruthy();
        expect(ring.parentElement!.querySelector("[data-testid=tile-caption]")).toBeNull();
    });
});
