/**
 * What the art window asks of the first game's module beyond a list: the
 * closest card for a name that is none, a printing completed into a card, a
 * card's printings with their faces, and a search that says when it could not
 * ask. (The search itself, by name, set and number, is tested where it is
 * used: hooks/useCatalogueSearch.test.ts.)
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PrintInfo, ScryfallCard } from "../../../../shared/types";

vi.mock("@/data/scryfall", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/data/scryfall")>()),
    fetchCardWithPrints: vi.fn(),
    getCardBySetAndNumber: vi.fn(),
    getPrints: vi.fn(),
    searchCards: vi.fn(),
}));

import { fetchCardWithPrints, getCardBySetAndNumber, getPrints, searchCards } from "@/data/scryfall";
import { ScryfallError } from "@/data/scryfall/http";
import { CatalogueUnavailable } from "../shared/failures";
import { mtgModule } from "./index";

const catalogue = mtgModule.catalogue!;
const context = { lang: "en", options: {}, preferredSets: [] };
const picture = (name: string, side = "front") => `https://cards.scryfall.io/png/${side}/a/b/${name}.png`;
const print = (set: string, number: string, faceName?: string, side = "front"): PrintInfo => ({ imageUrl: picture(`${set}-${number}`, side), set, number, lang: "en", ...(faceName ? { faceName } : {}) });
const card = (name: string, extra: Partial<ScryfallCard> = {}): ScryfallCard => ({ name, set: "tst", number: "1", lang: "en", imageUrls: [picture(name)], ...extra });

describe("the first game's module, as the art window asks it", () => {
    beforeEach(() => {
        for (const mock of [fetchCardWithPrints, getCardBySetAndNumber, getPrints, searchCards]) vi.mocked(mock).mockReset();
    });

    it("the closest card for a name that is no card's is the first printing listed of the card the search finds", async () => {
        vi.mocked(fetchCardWithPrints).mockResolvedValue({ ...card("Sol Ring"), prints: [print("c21", "263"), print("lea", "270")] });
        const guess = await catalogue.closest!("Sol Rign", context);
        expect(vi.mocked(fetchCardWithPrints).mock.calls[0]).toEqual(["Sol Rign", false, true]);
        expect(guess).toMatchObject({ ref: { game: "mtg", source: "scryfall", id: "c21/263" }, name: "Sol Ring", set: "c21", number: "263" });
        expect(mtgModule.sources[0].pictureUrl(guess!, "full")).toBe(picture("c21-263"));

        // No list of printings: the card as the search gave it. Nothing found, or no answer: no guess
        vi.mocked(fetchCardWithPrints).mockResolvedValue(card("Sol Ring", { set: "c19", number: "221" }));
        expect(await catalogue.closest!("Sol Rign", context)).toMatchObject({ name: "Sol Ring", set: "c19", number: "221" });
        vi.mocked(fetchCardWithPrints).mockResolvedValue(null);
        expect(await catalogue.closest!("Xyzzy", context)).toBeNull();
    });

    it("completes a printing from a list into the catalogue's own card of that set and number: faces, colours, tokens", async () => {
        vi.mocked(getPrints).mockResolvedValue([print("mid", "47", "Delver of Secrets"), print("mid", "47", "Insectile Aberration", "back")]);
        const [light] = await catalogue.printings("Delver of Secrets", context);
        expect(mtgModule.toCard(light)).toMatchObject({ colors: undefined, token_parts: undefined });

        vi.mocked(getCardBySetAndNumber).mockResolvedValue(card("Delver of Secrets // Insectile Aberration", {
            set: "mid", number: "47", colors: ["U"], cmc: 1, mana_cost: "{U}", type_line: "Creature — Human Wizard", rarity: "uncommon",
            card_faces: [{ name: "Delver of Secrets", imageUrl: picture("mid-47") }, { name: "Insectile Aberration", imageUrl: picture("mid-47", "back") }],
            token_parts: [{ name: "Insect", id: "t1" }], needs_token: true,
        }));
        const full = await catalogue.complete!(light, context);
        expect(vi.mocked(getCardBySetAndNumber).mock.calls[0].slice(0, 2)).toEqual(["mid", "47"]);
        expect(full.ref).toEqual(light.ref);
        expect(full.faces?.map((face) => face.name)).toEqual(["Delver of Secrets", "Insectile Aberration"]);
        expect(mtgModule.sources[0].pictureUrl(full, "full", 1)).toBe(picture("mid-47", "back"));
        expect(mtgModule.toCard(full)).toMatchObject({
            game: "mtg", source: "scryfall", set: "mid", number: "47", colors: ["U"], cmc: 1, mana_cost: "{U}", rarity: "uncommon",
            token_parts: [{ name: "Insect", id: "t1" }], needs_token: true,
        });

        // The catalogue has no such printing: an error, so nothing half-known is written on a card
        vi.mocked(getCardBySetAndNumber).mockResolvedValue(null);
        await expect(catalogue.complete!(light, context)).rejects.toThrow("Card not found");
    });

    it("lists a card's printings in English whatever language is asked, one per printing", async () => {
        vi.mocked(getPrints).mockResolvedValue([print("c21", "263", "Sol Ring"), print("lea", "270", "Sol Ring")]);
        const prints = await catalogue.printings("Sol Ring", { ...context, lang: "ja" });
        expect(vi.mocked(getPrints).mock.calls[0].slice(0, 2)).toEqual(["Sol Ring", "en"]);
        expect(prints.map((p) => [p.ref.id, p.name, p.faces, p.pictures?.length])).toEqual([["c21/263", "Sol Ring", undefined, 1], ["lea/270", "Sol Ring", undefined, 1]]);
    });

    it.each([
        ["network", "Could not reach Scryfall. Check your connection."],
        ["rate-limited", "Scryfall is busy. Try again in a minute."],
        ["server", "Scryfall had a problem. Try again later."],
    ] as const)("a search that could not ask (%s) rejects with words ready to show", async (kind, words) => {
        vi.mocked(searchCards).mockRejectedValue(new ScryfallError(kind, "x"));
        const error: unknown = await catalogue.search!("Sol Ring", context).catch((reason: unknown) => reason);
        expect(error).toBeInstanceOf(CatalogueUnavailable);
        expect((error as CatalogueUnavailable).message).toBe(words);
    });

    it("any other error of a search means no card; a stopped search stays stopped", async () => {
        vi.mocked(searchCards).mockRejectedValue(new ScryfallError("not-found", "x"));
        expect(await catalogue.search!("Sol Ring", context)).toEqual([]);
        vi.mocked(searchCards).mockRejectedValue(new DOMException("The operation was aborted.", "AbortError"));
        await expect(catalogue.search!("Sol Ring", context)).rejects.toMatchObject({ name: "AbortError" });
    });

    it("says a query is unfinished while a filter has no value yet", () => {
        expect(catalogue.unfinished!("Sol Ring set:")).toBe(true);
        expect(catalogue.unfinished!("Sol Ring set:c21")).toBe(false);
        expect(catalogue.unfinished!("Sol Ring")).toBe(false);
    });
});
