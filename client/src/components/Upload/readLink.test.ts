import { beforeEach, describe, expect, it, vi } from "vitest";
import { inventedModule } from "@/games/invented/smallCatalogue.testutil";
import { tideDecks } from "@/games/invented/list.testutil";
import { gameModule } from "@/games/registry";
import { setServerStatusForTests } from "@/store/serverStatus";
import type { GameModule, ListImporter } from "@/games/types";
import { linkProblem, readLink, readPaste } from "./readLink";

const DECK = "https://decks.lantern-tide.example/decks/77";
const API = "https://decks.lantern-tide.example/api/decks/77";
const relayed = (address: string) => `/api/relay?url=${encodeURIComponent(address)}`;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** The invented game with these importers */
const withImporters = (...listImporters: ListImporter[]): GameModule => ({ ...inventedModule, capabilities: { ...inventedModule.capabilities, listImporters } });
/** A site that answers browsers itself */
const plainSite: ListImporter = {
    id: "plain", name: "Plain Site", site: "https://plain.example", needsServer: false,
    matches: (url) => /plain\.example\/list\/\d+/.test(url),
    read: async (url, { fetchText }) => ({ lines: (await fetchText(url)).split("\n").filter(Boolean).map((raw) => ({ raw, asked: raw, quantity: 1, name: raw })), leftOut: [] }),
};

const asked = () => vi.mocked(fetch).mock.calls.map(([address]) => String(address));

beforeEach(() => {
    vi.mocked(fetch).mockReset();
    setServerStatusForTests("available");
});

describe("a list read from a link, through its site's importer", () => {
    it("is asked for by the importer's relay rules, and never at the site itself", async () => {
        vi.mocked(fetch).mockResolvedValue(json({ deck: [{ count: 3, card: "HB1-001" }, { count: 1, card: "HB1-020" }] }));
        const { lines } = await readLink(tideDecks, DECK);
        expect(lines.map(({ quantity, ref }) => [quantity, ref])).toEqual([[3, "HB1-001"], [1, "HB1-020"]]);
        expect(asked()).toEqual([relayed(API)]);
    });

    it("waits for the answer whether there is a server to ask through", async () => {
        setServerStatusForTests("checking");
        vi.mocked(fetch).mockImplementation(async (address) => (String(address).endsWith("/api/health") ? json({ ok: true, service: "deckcut" }) : json({ deck: [{ count: 1, card: "HB1-001" }] })));
        expect((await readLink(tideDecks, DECK)).lines).toHaveLength(1);
        expect(asked()).toEqual(["/api/health", relayed(API)]);
    });

    it("is asked for directly where no rule is about the site", async () => {
        vi.mocked(fetch).mockResolvedValue(new Response("One\nTwo"));
        expect((await readLink(plainSite, "https://plain.example/list/1")).lines.map(({ name }) => name)).toEqual(["One", "Two"]);
        expect(asked()).toEqual(["https://plain.example/list/1"]);
    });

    it("falls back to the site itself where a rule says that it answers browsers too", async () => {
        const site: ListImporter = { ...tideDecks, relay: tideDecks.relay!.map((rule) => ({ ...rule, orDirect: true as const })) };
        vi.mocked(fetch).mockResolvedValueOnce(json({}, 502)).mockResolvedValueOnce(json({ deck: [{ count: 1, card: "HB1-001" }] }));
        expect((await readLink(site, DECK)).lines).toHaveLength(1);
        expect(asked()).toEqual([relayed(API), API]);
    });

    it.each([
        ["not there", () => json({}, 404), "The list was not found at Tide Decks. It may be private or deleted."],
        ["busy", () => json({}, 429), "Tide Decks is busy. Try again in a minute."],
        ["broken", () => json({}, 503), "Tide Decks had a problem. Try again later."],
        ["not a list", () => new Response("<html>"), "Tide Decks had a problem. Try again later."],
        ["out of reach", () => { throw new TypeError("Failed to fetch"); }, "Could not reach Tide Decks. Check your connection."],
        ["empty", () => json({ deck: [] }), "No cards found in deck. The deck may be empty."],
    ])("says why there is none: %s", async (_what, answer, message) => {
        vi.mocked(fetch).mockImplementation(async () => answer());
        const error: unknown = await readLink(tideDecks, DECK).catch((reason: unknown) => reason);
        expect(linkProblem(error)).toBe(message);
    });

    it("stops when it is told to", async () => {
        const controller = new AbortController();
        vi.mocked(fetch).mockImplementation((_address, init) => new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }));
        const reading = readLink(tideDecks, DECK, controller.signal);
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
        controller.abort();
        await expect(reading).rejects.toMatchObject({ name: "AbortError" });
        await expect(readLink(tideDecks, DECK, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("has words for an error that has none", () => {
        expect(linkProblem("Unknown string error")).toBe("Failed to fetch deck");
    });
});

describe("a paste", () => {
    it("that is a text is read by its game, and nothing is asked for", async () => {
        const onAsking = vi.fn();
        const text = "3x Harbor Watch (red)\nhttps://decks.lantern-tide.example/decks/77";
        expect(await readPaste(text, inventedModule, onAsking)).toEqual(inventedModule.list!.read(text));
        expect(onAsking).not.toHaveBeenCalled();
        expect(fetch).not.toHaveBeenCalled();
    });

    it("that is a link of a site the game knows is the list there, with or without its https://", async () => {
        vi.mocked(fetch).mockImplementation(async () => new Response("One\nTwo"));
        const onAsking = vi.fn();
        for (const link of ["https://plain.example/list/1", "plain.example/list/1"]) {
            expect(await readPaste(link, withImporters(plainSite), onAsking)).toMatchObject({ lines: [{ name: "One" }, { name: "Two" }] });
        }
        expect(onAsking).toHaveBeenCalledTimes(2);
    });

    it("that is a link the game's own reader knows is the list in it", async () => {
        const list: GameModule["list"] = {
            ...inventedModule.list!,
            read: (text) => (text.startsWith("https://codes.example/") ? { lines: [{ raw: "HB1-001", asked: "HB1-001", quantity: 2, name: "", ref: "HB1-001" }], leftOut: [] } : inventedModule.list!.read(text)),
        };
        expect(await readPaste("https://codes.example/?deck=HB1-001", { ...inventedModule, list })).toMatchObject({ lines: [{ ref: "HB1-001", quantity: 2 }] });
        expect(fetch).not.toHaveBeenCalled();
    });

    it("that is a link nobody knows is no card: it says where lists can be imported from here", async () => {
        const link = "https://example.org/decks/1";
        expect(await readPaste(link, inventedModule)).toEqual({ problem: "Lists can't be read from this link. Paste the list itself, or a list link from Tide Decks." });
        expect(await readPaste(link, withImporters(tideDecks, plainSite))).toEqual({ problem: "Lists can't be read from this link. Paste the list itself, or a list link from Tide Decks or Plain Site." });
        expect(await readPaste("www.example.org/decks/1", withImporters())).toEqual({ problem: "Lists can't be read from this link. Paste the list itself." });
        // The reader of the first two games takes any line for a card: an address still is none
        for (const game of ["mtg", "pokemon"]) expect(await readPaste(link, gameModule(game))).toEqual({ problem: expect.stringContaining("Lists can't be read from this link.") });
        expect(fetch).not.toHaveBeenCalled();
    });

    it("that is a link of a site that cannot be reached here says so, and does not send there for others", async () => {
        setServerStatusForTests("unavailable");
        expect(await readPaste(DECK, inventedModule)).toEqual({ problem: "Lists from Tide Decks can't be read here. Paste the list itself." });
        expect(await readPaste("https://example.org/1", withImporters(tideDecks, plainSite))).toEqual({ problem: "Lists can't be read from this link. Paste the list itself, or a list link from Plain Site." });
        expect(await readPaste("https://archidekt.com/decks/123456/a-deck", gameModule("mtg"))).toEqual({ problem: "Lists from Archidekt can't be read here. Paste the list itself." });
        expect(fetch).not.toHaveBeenCalled();
    });

    it("gives the reason a site's list could not be had", async () => {
        vi.mocked(fetch).mockImplementation(async () => json({}, 404));
        expect(await readPaste(DECK, inventedModule)).toEqual({ problem: "The list was not found at Tide Decks. It may be private or deleted." });
    });
});
