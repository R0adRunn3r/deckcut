/**
 * Choosing among several cards in the art window, with the real window, the
 * real database and the invented game over its own store: what the window
 * lists for a card that waits, which cards a choice is for, and how it is
 * taken back.
 */
import "fake-indexeddb/auto";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardOption } from "../../../../shared/types";

vi.mock("../common/CardImageSvg", () => ({
    CardImageSvg: ({ url }: { url: string }) => <img data-testid="tile-picture" src={url} alt="" />,
}));
vi.mock("@/helpers/tokenImportHelper", () => ({ handleAutoImportTokens: vi.fn() }));

import { db } from "@/db";
import { serveFiles, type ServedFiles } from "@/games/conformance/bulk.testutil";
import { inventedBulkModule as game } from "@/games/invented/catalogue.testutil";
import { inventedFiles } from "@/games/invented/smallCatalogue.testutil";
import { gameFolder } from "@/games/recordedAnswers.testutil";
import { addGameForTests } from "@/games/registry";
import { chooseMessage } from "@/games/shared/failures";
import { inPageForTests, setBulkRunnerForTests } from "@/games/shared/openBulk";
import { BUILTIN_CARDBACKS } from "@/helpers/cardbackLibrary";
import { addRemoteImage, createLinkedBackCard } from "@/helpers/dbUtils";
import { undoableChangeCardback } from "@/helpers/undoableActions";
import { resetCataloguePrintingsForTests } from "@/hooks/useCataloguePrintings";
import { resetCatalogueSearchForTests } from "@/hooks/useCatalogueSearch";
import { useArtworkModalStore } from "@/store/artworkModal";
import { useProjectStore } from "@/store/projectStore";
import { useSelectionStore } from "@/store/selection";
import { setServerStatusForTests } from "@/store/serverStatus";
import { useSettingsStore } from "@/store/settings";
import { useToastStore } from "@/store/toast";
import { useUndoRedoStore } from "@/store/undoRedo";
import { useUserPreferencesStore } from "@/store/userPreferences";
import { resetChoiceOrderForTests } from "./choiceOrder";
import { ArtworkModal } from "./ArtworkModal";

const address = (id: string) => `https://pictures.lantern-tide.example/cards/${id}.webp`;
const NELL = ["HB1-030", "HB1-031", "HB2-005", "PR-001"].map(address);
const WATCH = ["HB1-001", "HB1-002", "HB1-003"].map(address);

let order = 0;
/** A card as an import leaves it, with its default back. */
async function add(uuid: string, fields: Partial<CardOption>): Promise<CardOption> {
    order += 10;
    await db.cards.put({ uuid, name: uuid, order, isUserUpload: false, projectId: "p1", game: game.id, ...fields } as CardOption);
    if (fields.imageId?.startsWith("https:")) await addRemoteImage([fields.imageId], 1, "lanternindex");
    await createLinkedBackCard(uuid, "cardback_builtin_mtg", "Rose", { usesDefaultCardback: true, hasBuiltInBleed: false });
    return (await db.cards.get(uuid))!;
}
const waiting = (uuid: string, name: string, more: Partial<CardOption> = {}) =>
    add(uuid, { name, awaitsChoice: true, lookupError: chooseMessage("same-name", 4), category: "Crew", ...more });
const found = (uuid: string, name: string, id: string, more: Partial<CardOption> = {}) => {
    const [set, number] = id.split("-");
    return add(uuid, { name, set, number, ref: id, imageId: address(id), source: "lanternindex", ...more });
};

const pause = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const stored = async (uuid: string) => (await db.cards.get(uuid))!;
const backOf = async (uuid: string) => (await db.cards.get((await stored(uuid)).linkedBackId!))!;
const soon = { timeout: 4000 };
const tiles = () => screen.queryAllByTestId("artwork-card").filter((tile) => !tile.closest(".hidden"));
/** The addresses the tiles show, as the source gives them (they are loaded through the relay) */
const pictures = () => tiles().map((tile) => decodeURIComponent(tile.querySelector("img")?.getAttribute("src")?.split("url=").pop() ?? ""));
const tileOf = (id: string): HTMLElement => {
    const tile = tiles().find((_, i) => pictures()[i] === address(id));
    if (!tile) throw new Error(`no tile for ${id} among ${pictures().join(", ")}`);
    return tile;
};
const click = (element: Element) => act(async () => { fireEvent.click(element); });
const next = () => act(async () => { await useArtworkModalStore.getState().goToNextCard(); });
const heading = () => screen.getAllByRole("heading")[0].textContent;
const box = () => screen.queryByRole("checkbox", { name: /^Also for the other/ });
const applyToAll = () => screen.queryByRole("checkbox", { name: /^Apply to all cards named/ });
const undo = () => act(async () => { await useUndoRedoStore.getState().undo(); });
const redo = () => act(async () => { await useUndoRedoStore.getState().redo(); });
const history = () => useUndoRedoStore.getState().undoStack.map((step) => step.description);

async function open(cards: CardOption[], shown = 0, more = {}) {
    useArtworkModalStore.getState().openModal({ card: cards[shown], index: shown, allCards: cards, ...more });
    render(<ArtworkModal />);
}

describe("a card that waits for the person to choose", () => {
    let remove: () => void;
    let backToBefore: () => void;
    let served: ServedFiles;

    beforeEach(async () => {
        remove = addGameForTests(game);
        backToBefore = setBulkRunnerForTests(inPageForTests);
        served = serveFiles(gameFolder("invented"), inventedFiles);
        setServerStatusForTests("available");
        await game.catalogue!.forget!();
        resetCataloguePrintingsForTests();
        resetCatalogueSearchForTests();
        resetChoiceOrderForTests();
        order = 0;
        for (const table of [db.cards, db.images, db.user_images, db.projects]) await table.clear();
        vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:picture");
        vi.spyOn(URL, "revokeObjectURL").mockReturnValue(undefined);
        const picture = new Blob(["x"], { type: "image/png" });
        await db.cardbacks.bulkPut(BUILTIN_CARDBACKS.map((cardback) => ({
            id: cardback.id, sourceUrl: cardback.imageUrl, hasBuiltInBleed: cardback.hasBuiltInBleed, source: "cardback",
            originalBlob: picture, displayBlob: picture, displayBlobDarkened: picture, displayBleedWidth: 0, displayVersion: 100, exportDpi: 1200,
        })));
        useProjectStore.setState({ currentProjectId: "p1" });
        useSettingsStore.setState({ activeTcg: game.id, defaultCardbackId: "cardback_builtin_mtg" });
        useSelectionStore.setState({ selectedCards: new Set(), flippedCards: new Set() });
        useToastStore.setState({ toasts: [], asking: [] });
        useUndoRedoStore.setState({ undoStack: [], redoStack: [] });
        useUserPreferencesStore.setState({ preferences: { id: "default", settings: {}, favoriteCardbacks: [], favoriteMpcSources: [], favoriteMpcTags: [], favoriteMpcDpi: 0, tcgPreferences: {} } as never });
    });
    afterEach(() => {
        act(() => useArtworkModalStore.getState().closeModal());
        remove();
        backToBefore();
        setServerStatusForTests("checking");
        useSettingsStore.setState({ activeTcg: "mtg" });
        vi.restoreAllMocks();
    });

    describe("what the window shows", () => {
        it("one picture for each card it can be, why, and the box for the others that wait, already ticked", async () => {
            const cards = [await waiting("a", "Captain Nell"), await waiting("b", "Captain Nell"), await waiting("c", "Captain Nell")];
            await open(cards);
            await waitFor(() => expect([...pictures()].sort()).toEqual([...NELL].sort()), soon);
            expect(screen.getByText("4 cards have this name. Choose one.")).toBeInTheDocument();
            await waitFor(() => expect(box()).toBeChecked(), soon);
            expect(box()).toHaveAccessibleName("Also for the other 2 cards waiting for “Captain Nell”");
            expect(applyToAll()).toBeNull();
            expect(heading()).toContain("Captain Nell");
            // No search over it, and nothing chosen by itself
            expect(screen.queryByText("Search for a card to preview.")).toBeNull();
            await pause(500);
            expect(await stored("a")).toEqual(cards[0]);
            expect(history()).toEqual([]);
        });

        it("says when no card is exactly what was asked for", async () => {
            await open([await waiting("a", "Fog Bell (red) [HB1-018]", { lookupError: chooseMessage("none-exact", 2) })]);
            await waitFor(() => expect([...pictures()].sort()).toEqual([address("HB1-018"), address("HB2-018")]), soon);
            expect(screen.getByText("No card is exactly “Fog Bell (red) [HB1-018]”. These come closest.")).toBeInTheDocument();
            // Alone: there is no other card to ask about
            expect(box()).toBeNull();
        });

        it("says that there is nothing to choose from when the catalogue has no such card any more, and why when it cannot be had", async () => {
            await open([await waiting("a", "Gone Since")]);
            expect(await screen.findByText("No cards to choose from. Search for a different card.", undefined, soon)).toBeInTheDocument();
        });

        it("says why the list cannot be had when it cannot", async () => {
            vi.spyOn(console, "error").mockImplementation(() => { });
            served.offline = true;
            await open([await waiting("a", "Captain Nell")]);
            expect(await screen.findByText("Could not reach Lantern Index. Check your connection.", undefined, soon)).toBeInTheDocument();
        });

        it("keeps the back's own words and box on the Back tab", async () => {
            await open([await waiting("a", "Captain Nell"), await waiting("b", "Captain Nell")]);
            await waitFor(() => expect(box()).toBeChecked(), soon);
            await click(screen.getByRole("button", { name: "Rose Tab" }));
            await waitFor(() => expect(box()).toBeNull(), soon);
            expect(applyToAll()).not.toBeChecked();
            expect(screen.queryByText(/Choose one\.$/)).toBeNull();
        });
    });

    describe("the pictures of a game with something to say", () => {
        const notice = () => screen.queryAllByText(/Lantern Tide\. Pictures:/).filter((line) => !line.closest(".hidden"));

        it("say it under them, here and in the search, and not under the card backs", async () => {
            await open([await waiting("a", "Captain Nell")]);
            await waitFor(() => expect(pictures()).toHaveLength(4), soon);
            expect(notice()).toHaveLength(1);
            expect(notice()[0].closest("footer")).not.toBeNull();
            await click(screen.getByRole("button", { name: "Rose Tab" }));
            await waitFor(() => expect(notice()).toHaveLength(0), soon);
            await click(screen.getByRole("button", { name: /Search for a different card/ }));
            await waitFor(() => expect(notice()).toHaveLength(1), soon);
        });

        it("all of them, whatever sets the person likes best: a set says nothing of which card it is", async () => {
            const preferences = { id: "default", settings: {}, favoriteCardbacks: [], favoriteMpcSources: [], favoriteMpcTags: [], favoriteMpcDpi: 0, tcgPreferences: { [game.id]: { favoriteSets: ["HB2"] } } };
            useUserPreferencesStore.setState({ preferences: preferences as never });
            await open([await waiting("a", "Captain Nell"), await found("b", "Tide Caller (red)", "HB1-004")]);
            await waitFor(() => expect([...pictures()].sort()).toEqual([...NELL].sort()), soon);
            await pause(200);
            expect(pictures()).toHaveLength(4);
            expect(screen.queryByRole("button", { name: /^Sets?\b/ })).toBeNull();
            // The printings of a card are still narrowed to them
            await next();
            await waitFor(() => expect(pictures()).toEqual([address("HB2-004")]), soon);
        });

        it("says that they have the number, when it is a number that several cards have", async () => {
            const { candidates } = await game.catalogue!.choices!("Harbor Watch", { lang: "en", options: {}, preferredSets: [] });
            vi.spyOn(game.catalogue!, "choices").mockResolvedValue({ why: "same-number", candidates });
            await open([await waiting("a", "001", { lookupError: chooseMessage("same-number", 3) })]);
            await waitFor(() => expect(pictures()).toHaveLength(3), soon);
            expect(screen.getByText("3 cards have this number. Choose one.")).toBeInTheDocument();
        });

        it("says so when the source has no picture of the card, and no filter is blamed", async () => {
            const one = await found("a", "Old Lighthouse", "HB1-010");
            vi.spyOn(game.sources[0], "pictureUrl").mockReturnValue(null);
            await open([one]);
            await waitFor(() => expect(screen.getByText("No picture for this card at Lantern Index.")).toBeInTheDocument(), soon);
            expect(screen.queryByText(/current filters return none/)).toBeNull();
        });

        it("can be narrowed to the values its source declares, and are all there again when the choice is taken away", async () => {
            const filters = game.sources[0].filters;
            const kind = { id: "kind", label: "Kind", field: "type", control: "chips", options: "from-results" } as const;
            (game.sources[0] as { filters: typeof filters }).filters = [...filters, kind];
            try {
                await open([await waiting("a", "Harbor Watch (red) [HB1-020]")]);
                await waitFor(() => expect(pictures()).toHaveLength(2), soon);
                await click(screen.getByText("Kind").closest("button")!);
                const values = within(screen.getByRole("group", { name: "Kind" }));
                expect(values.getAllByRole("checkbox").map((one) => one.closest("label")?.textContent)).toEqual(["Ally", "Leader"]);
                await click(values.getByRole("checkbox", { name: "Leader" }));
                expect(pictures()).toEqual([address("HB1-020")]);
                await click(values.getByRole("checkbox", { name: "Leader" }));
                expect(pictures()).toHaveLength(2);
            } finally {
                (game.sources[0] as { filters: typeof filters }).filters = filters;
            }
        });
    });

    describe("the card that is chosen", () => {
        it("is what every card that waited for the same becomes, with its details; then the window is an ordinary one", async () => {
            const cards = [await waiting("a", "Captain Nell"), await waiting("b", "Captain Nell"), await waiting("c", "Harbor Watch"), await waiting("d", "Captain Nell")];
            await open(cards);
            await waitFor(() => expect(pictures()).toHaveLength(4), soon);
            await waitFor(() => expect(box()).toBeChecked(), soon);
            await click(tileOf("HB2-005"));
            for (const uuid of ["a", "b", "d"]) {
                await waitFor(async () => expect(await stored(uuid)).toMatchObject({
                    name: "Captain Nell (HB2-005)", imageId: address("HB2-005"), set: "HB2", number: "005", ref: "HB2-005", rarity: "rare",
                    type_line: "Ally", attributes: { type: "Ally" }, category: "Crew", source: "lanternindex", game: game.id,
                }), soon);
                expect(await stored(uuid)).not.toHaveProperty("awaitsChoice");
                expect(await stored(uuid)).not.toHaveProperty("lookupError");
                // A card with one face keeps its default back
                expect(await backOf(uuid)).toMatchObject({ imageId: "cardback_builtin_mtg", usesDefaultCardback: true });
            }
            expect(await stored("c")).toEqual(cards[2]);
            expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual(["Art applied to 3 cards"]);
            expect(history()).toEqual(["Choose “Captain Nell (HB2-005)” for 3 cards"]);

            // Now the printings of that card, and the usual box, not ticked
            await waitFor(() => expect(pictures()).toEqual([address("HB2-005")]), soon);
            expect(heading()).toContain("Captain Nell (HB2-005)");
            expect(applyToAll()).not.toBeChecked();
            expect(box()).toBeNull();
            expect(screen.queryByText(/have this name/)).toBeNull();
        });

        it.each([0, 3, 10, 25, 50])("is the last one clicked for every one of them, also %i ms after another", async (gap) => {
            const uuids = ["a", "b", "c", "d"];
            const cards = [];
            for (const uuid of uuids) cards.push(await waiting(uuid, "Captain Nell"));
            await open(cards);
            await waitFor(() => expect(pictures()).toHaveLength(4), soon);
            await waitFor(() => expect(box()).toBeChecked(), soon);
            const [first, second] = [tileOf("HB1-030"), tileOf("HB2-005")];
            // The window is drawn between the two as it is on a page: not held back until both are done
            fireEvent.click(first);
            if (gap) await new Promise((resolve) => setTimeout(resolve, gap));
            // By then it may show the card chosen first, and nothing more to choose from
            const isThere = second.isConnected;
            fireEvent.click(second);
            const last = isThere ? "Captain Nell (HB2-005)" : "Captain Nell (HB1-030)";
            await waitFor(async () => expect(new Set((await db.cards.bulkGet(uuids)).map((card) => card!.name))).toEqual(new Set([last])), soon);
            await pause(100);
            expect(new Set((await db.cards.bulkGet(uuids)).map((card) => card!.name))).toEqual(new Set([last]));
            // Undone, one choice after the other, they all wait as before
            while (history().length > 0) await undo();
            expect((await db.cards.bulkGet(uuids)).map((card) => ({ ...card, isFlipped: undefined }))).toEqual(cards.map((card) => ({ ...card, isFlipped: undefined })));
            expect(await db.images.count()).toBe(0);
        });

        it("is for this card alone when the box is unticked, and the box is ticked again for the next card", async () => {
            await open([await waiting("a", "Captain Nell"), await waiting("b", "Captain Nell"), await waiting("c", "Captain Nell")]);
            await waitFor(() => expect(box()).toBeChecked(), soon);
            await waitFor(() => expect(pictures()).toHaveLength(4), soon);
            await click(box()!);
            await click(tileOf("PR-001"));
            await waitFor(async () => expect((await stored("a")).name).toBe("Captain Nell (PR-001)"), soon);
            await pause(100);
            expect((await stored("b")).awaitsChoice).toBe(true);
            expect(history()).toEqual(["Choose “Captain Nell (PR-001)”"]);

            await next();
            await waitFor(() => expect(box()).toBeChecked(), soon);
            expect(box()).toHaveAccessibleName("Also for the other card waiting for “Captain Nell”");
            await waitFor(() => expect(pictures()).toHaveLength(4), soon);
        });

        it("leaves alone every card of the name that does not wait for the same", async () => {
            const upload = "a".repeat(64);
            await db.user_images.put({ hash: upload, data: new Blob(["mine"]), type: "image/png", createdAt: 0 } as never);
            const others = [
                await add("upload", { name: "Captain Nell", imageId: upload, isUserUpload: true, source: "upload-library" }),
                await found("chosen", "Captain Nell", "HB1-030"),
                await add("othergame", { name: "Captain Nell", game: "mtg", awaitsChoice: true, lookupError: "?" }),
                await waiting("otherproject", "Captain Nell", { projectId: "p2" }),
                await waiting("othertext", "Captain Nell [HB9-999]"),
                await add("notfound", { name: "Captain Nell", lookupError: "Card not found at Lantern Index." }),
            ];
            await open([await waiting("a", "Captain Nell"), await waiting("b", "Captain Nell")]);
            await waitFor(() => expect(box()).toHaveAccessibleName("Also for the other card waiting for “Captain Nell”"), soon);
            await waitFor(() => expect(pictures()).toHaveLength(4), soon);
            await click(tileOf("HB1-031"));
            await waitFor(async () => expect((await stored("b")).name).toBe("Captain Nell (HB1-031)"), soon);
            await pause(100);
            for (const card of others) expect(await stored(card.uuid), card.uuid).toEqual(card);
        });

        it("brings its other face as the back, on each of them", async () => {
            // The two cards a line can name, one of them with two faces
            await open([await waiting("a", "Harbor Watch (red) [HB1-020]"), await waiting("b", "Harbor Watch (red) [HB1-020]")]);
            await waitFor(() => expect([...pictures()].sort()).toEqual([address("HB1-001"), address("HB1-020")]), soon);
            await waitFor(() => expect(box()).toBeChecked(), soon);
            await click(tileOf("HB1-020"));
            for (const uuid of ["a", "b"]) {
                await waitFor(async () => expect((await stored(uuid)).name).toBe("Keeper of the Lamp"), soon);
                expect(await backOf(uuid)).toMatchObject({ name: "The Lamp Unbound", imageId: address("HB1-020_back"), usesDefaultCardback: false });
            }
            await undo();
            for (const uuid of ["a", "b"]) {
                expect(await stored(uuid)).toMatchObject({ name: "Harbor Watch (red) [HB1-020]", awaitsChoice: true });
                expect(await backOf(uuid)).toMatchObject({ name: "Rose", imageId: "cardback_builtin_mtg", usesDefaultCardback: true });
            }
            expect(await db.images.count()).toBe(0);
        });

        it("can come from the search for a different card, for the others too", async () => {
            await open([await waiting("a", "Captain Nell"), await waiting("b", "Captain Nell")]);
            await waitFor(() => expect(box()).toBeChecked(), soon);
            await click(screen.getByRole("button", { name: /Search for a different card/ }));
            fireEvent.change(await screen.findByPlaceholderText(/Search/), { target: { value: "Night Market" } });
            await waitFor(() => expect(pictures()).toContain(address("HB1-013")), soon);
            await click(tileOf("HB1-013"));
            for (const uuid of ["a", "b"]) await waitFor(async () => expect(await stored(uuid)).toMatchObject({ name: "Night Market", ref: "HB1-013" }), soon);
            expect(history()).toEqual(["Choose “Night Market” for 2 cards"]);
        });

        it("is for the selected cards when several are selected, and the box is not there to say otherwise", async () => {
            const cards = [await waiting("a", "Captain Nell"), await waiting("b", "Captain Nell"), await waiting("c", "Harbor Watch"), await waiting("d", "Captain Nell")];
            useSelectionStore.setState({ selectedCards: new Set(["a", "c"]) });
            await open(cards);
            await waitFor(() => expect(pictures()).toHaveLength(4), soon);
            expect(box()).toBeNull();
            await click(tileOf("HB1-030"));
            for (const uuid of ["a", "c"]) await waitFor(async () => expect((await stored(uuid)).name).toBe("Captain Nell (HB1-030)"), soon);
            await pause(100);
            for (const uuid of ["b", "d"]) expect((await stored(uuid)).awaitsChoice).toBe(true);
            await undo();
            for (const card of cards) expect({ ...await stored(card.uuid), isFlipped: undefined }).toEqual({ ...card, isFlipped: undefined });
        });

        it("with the keyboard: a tile is chosen with Enter, and the keyboard stays in the window", async () => {
            await open([await waiting("a", "Harbor Watch"), await waiting("b", "Harbor Watch")]);
            await waitFor(() => expect(pictures()).toHaveLength(3), soon);
            await waitFor(() => expect(box()).toBeChecked(), soon);
            act(() => tileOf("HB1-002").focus());
            await act(async () => { fireEvent.keyDown(document.activeElement!, { key: "Enter" }); });
            await waitFor(async () => expect((await stored("b")).name).toBe("Harbor Watch (yellow)"), soon);
            await waitFor(() => expect(pictures()).toEqual([address("HB1-002")]), soon);
            await waitFor(() => expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true), soon);
            expect(document.activeElement).toBe(tileOf("HB1-002"));
        });
    });

    describe("from card to card", () => {
        it("each has its own cards to choose from, and a choice on its way stays with the card it was made for", async () => {
            const cards = [await waiting("a", "Captain Nell"), await waiting("b", "Harbor Watch"), await found("c", "Night Market", "HB1-013")];
            await open(cards);
            await waitFor(() => expect(pictures()).toHaveLength(4), soon);
            const chosen = tileOf("HB1-031");
            await act(async () => { fireEvent.click(chosen); void useArtworkModalStore.getState().goToNextCard(); });
            await waitFor(() => expect([...pictures()].sort()).toEqual([...WATCH].sort()), soon);
            await waitFor(async () => expect((await stored("a")).name).toBe("Captain Nell (HB1-031)"), soon);
            expect(screen.getByText("3 cards have this name. Choose one.")).toBeInTheDocument();
            expect(heading()).toContain("Harbor Watch");
            expect(await stored("b")).toEqual(cards[1]);
            await next();
            await waitFor(() => expect(pictures()).toEqual([address("HB1-013")]), soon);
            expect(applyToAll()).not.toBeNull();
            expect(await stored("c")).toMatchObject({ name: "Night Market", imageId: address("HB1-013") });
            // Back to the first one: it is what was chosen
            await next();
            await waitFor(() => expect(pictures()).toEqual([address("HB1-031")]), soon);
        });

        it("the cards beside it have their lists ready, asked for once each and by what is known of them", async () => {
            const [choices, printings] = [vi.spyOn(game.catalogue!, "choices"), vi.spyOn(game.catalogue!, "printings")];
            await open([await waiting("a", "Captain Nell"), await waiting("b", "Harbor Watch"), await found("c", "My lighthouse", "HB1-010")]);
            await waitFor(() => expect([...choices.mock.calls.map(([name]) => name)].sort()).toEqual(["Captain Nell", "Harbor Watch"]), soon);
            await waitFor(() => expect(printings.mock.calls.map(([name, , known]) => [name, known?.ref])).toEqual([["My lighthouse", "HB1-010"]]), soon);
            await waitFor(() => expect(pictures()).toHaveLength(4), soon);
            await next();
            await waitFor(() => expect(pictures()).toHaveLength(3), soon);
            await next();
            await waitFor(() => expect(pictures()).toContain(address("HB1-010")), soon);
            await pause(200);
            expect(choices).toHaveBeenCalledTimes(2);
            expect(printings).toHaveBeenCalledTimes(1);
        });

        it("looking at them changes none, however long", async () => {
            const cards = [await waiting("a", "Captain Nell"), await waiting("b", "Harbor Watch"), await waiting("c", "Fog Bell (red) [HB1-018]")];
            await open(cards);
            for (let i = 0; i < 4; i++) {
                await waitFor(() => expect(pictures().length).toBeGreaterThan(1), soon);
                await pause(150);
                await next();
            }
            for (const card of cards) expect(await stored(card.uuid)).toEqual(card);
            expect(history()).toEqual([]);
        });
    });

    describe("undoing a choice", () => {
        const choose = async (id: string) => {
            await waitFor(() => expect(pictures()).toContain(address(id)), soon);
            await click(tileOf(id));
        };

        it("takes it back on every card in one step, pictures and all, and redoing gives it again", async () => {
            const cards = [await waiting("a", "Captain Nell"), await waiting("b", "Captain Nell")];
            await open(cards);
            await waitFor(() => expect(box()).toBeChecked(), soon);
            await choose("HB1-030");
            await waitFor(async () => expect((await stored("b")).imageId).toBe(address("HB1-030")), soon);
            await pause(50);
            expect((await db.images.get(address("HB1-030")))?.refCount).toBe(2);
            act(() => useArtworkModalStore.getState().closeModal());

            await undo();
            for (const card of cards) expect({ ...await stored(card.uuid), isFlipped: undefined }).toEqual({ ...card, isFlipped: undefined });
            expect(await db.images.get(address("HB1-030"))).toBeUndefined();

            await redo();
            for (const uuid of ["a", "b"]) expect(await stored(uuid)).toMatchObject({ name: "Captain Nell (HB1-030)", imageId: address("HB1-030"), attributes: { type: "Ally" } });
            expect(await db.images.get(address("HB1-030"))).toMatchObject({ refCount: 2, sourceUrl: address("HB1-030"), source: "lanternindex" });

            await undo();
            expect(await stored("a")).toMatchObject({ name: "Captain Nell", awaitsChoice: true });
            expect(history()).toEqual([]);
        });

        it("leaves a card alone that was changed since, and the uses of its picture", async () => {
            await open([await waiting("a", "Captain Nell"), await waiting("b", "Captain Nell")]);
            await waitFor(() => expect(box()).toBeChecked(), soon);
            await choose("HB1-030");
            await waitFor(async () => expect((await stored("b")).imageId).toBe(address("HB1-030")), soon);
            await db.cards.update("b", { name: "My captain" });
            await undo();
            expect(await stored("a")).toMatchObject({ name: "Captain Nell", awaitsChoice: true });
            expect(await stored("b")).toMatchObject({ name: "My captain", imageId: address("HB1-030") });
            expect((await db.images.get(address("HB1-030")))?.refCount).toBeGreaterThan(0);

            // And what is redone is only what was undone
            await db.cards.update("b", { name: "My first captain" });
            await redo();
            expect(await stored("a")).toMatchObject({ name: "Captain Nell (HB1-030)" });
            expect((await stored("b")).name).toBe("My first captain");
        });

        it("gives back the back it had: a card back of the person's, and one that is changed later stays", async () => {
            const a = await waiting("a", "Harbor Watch (red) [HB1-020]");
            await waiting("b", "Harbor Watch (red) [HB1-020]");
            await undoableChangeCardback(["b"], "cardback_builtin_blank", "Blank");
            await open([a, await stored("b")]);
            await waitFor(() => expect(box()).toBeChecked(), soon);
            await choose("HB1-020");
            await waitFor(async () => expect((await stored("b")).name).toBe("Keeper of the Lamp"), soon);
            // On the other card a card back that was put there on purpose stays
            expect((await backOf("a")).imageId).toBe(address("HB1-020_back"));
            expect((await backOf("b")).imageId).toBe("cardback_builtin_blank");

            await undoableChangeCardback(["a"], "cardback_builtin_blank", "Blank");
            await undo();
            expect((await backOf("a")).imageId).toBe(address("HB1-020_back"));
            await undo();
            expect(await backOf("a")).toMatchObject({ imageId: "cardback_builtin_mtg", usesDefaultCardback: true });
            expect((await backOf("b")).imageId).toBe("cardback_builtin_blank");
            expect((await db.images.toArray()).filter(({ id }) => id.startsWith("https:"))).toEqual([]);
            expect(history()).toEqual(["Change cardback for \"Harbor Watch (red) [HB1-020]\""]);
        });
    });
});

describe("a card that does not wait, in a game where names are shared", () => {
    let remove: () => void;
    let backToBefore: () => void;
    beforeEach(async () => {
        remove = addGameForTests(game);
        backToBefore = setBulkRunnerForTests(inPageForTests);
        vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:picture");
        vi.spyOn(URL, "revokeObjectURL").mockReturnValue(undefined);
        serveFiles(gameFolder("invented"), inventedFiles);
        setServerStatusForTests("available");
        await game.catalogue!.forget!();
        resetCataloguePrintingsForTests();
        resetChoiceOrderForTests();
        for (const table of [db.cards, db.images, db.user_images]) await table.clear();
        useProjectStore.setState({ currentProjectId: "p1" });
        useSettingsStore.setState({ activeTcg: game.id, defaultCardbackId: "cardback_builtin_mtg" });
        useSelectionStore.setState({ selectedCards: new Set(), flippedCards: new Set() });
        useUndoRedoStore.setState({ undoStack: [], redoStack: [] });
    });
    afterEach(() => {
        act(() => useArtworkModalStore.getState().closeModal());
        remove();
        backToBefore();
        useSettingsStore.setState({ activeTcg: "mtg" });
        vi.restoreAllMocks();
    });

    it.each([
        ["named in another language", "Nachtmarkt", "HB1-013", ["HB1-013"]],
        ["renamed by the person", "My favourite", "HB1-004", ["HB1-004", "HB1-004-A", "HB2-004"]],
        ["renamed to another card's name", "Night Market", "HB2-004", ["HB1-004", "HB1-004-A", "HB2-004"]],
    ])("has its own printings when it is %s, and keeps its name with another of them", async (_what, name, id, ids) => {
        const card = await found("a", name, id);
        await open([card]);
        // (a card in another language has its pictures in that language)
        await waitFor(() => expect(pictures().map((picture) => picture.replace("/de/", "/")).sort()).toEqual(ids.map(address).sort()), soon);
        expect(screen.queryByText(/have this name/)).toBeNull();
        if (ids.length === 1) return;
        const other = ids.find((one) => one !== id)!;
        await click(tileOf(other));
        await waitFor(async () => expect((await stored("a")).ref).toBe(other), soon);
        expect(await stored("a")).toMatchObject({ name, attributes: { type: "Ally", color: "red" } });
        // The list stays where it is: the card is another printing of itself
        expect(pictures()).toHaveLength(ids.length);
        expect(history()).toEqual([]);
    });

    it("counts one use of the picture it is given, however often it changes, and keeps one that another card shows", async () => {
        const card = await found("a", "Night Market", "HB1-004");
        await found("b", "Night Market", "HB1-004");
        const uses = async () => Object.fromEntries((await db.images.toArray()).filter(({ id }) => id.startsWith("https:")).map(({ id, refCount }) => [id, refCount]));
        await open([card]);
        for (const id of ["HB2-004", "HB1-004-A", "HB1-004", "HB2-004"]) {
            await waitFor(() => expect(pictures()).toContain(address(id)), soon);
            await click(tileOf(id));
            await waitFor(async () => expect((await stored("a")).ref).toBe(id), soon);
            await pause(50);
            expect(await uses()).toEqual(id === "HB1-004" ? { [address(id)]: 2 } : { [address("HB1-004")]: 1, [address(id)]: 1 });
        }
    });

    it("is asked about when it is an upload called by a name several cards have, and becomes the card that is chosen", async () => {
        const upload = "b".repeat(64);
        await db.user_images.put({ hash: upload, data: new Blob(["mine"]), type: "image/png", createdAt: 0 } as never);
        const card = await add("a", { name: "Captain Nell", imageId: upload, isUserUpload: true, source: "upload-library" });
        await open([card], 0, { initialArtSource: "scryfall" });
        await waitFor(() => expect(pictures()).toHaveLength(4), soon);
        expect(screen.getByText("4 cards have this name. Choose one.")).toBeInTheDocument();
        // It has a picture: the usual box, and no step to undo, as for any picture that is changed
        expect(applyToAll()).not.toBeChecked();
        await click(tileOf("HB1-031"));
        await waitFor(async () => expect(await stored("a")).toMatchObject({ name: "Captain Nell (HB1-031)", isUserUpload: false, ref: "HB1-031" }), soon);
        expect(history()).toEqual([]);
    });
});
