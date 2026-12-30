import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, type Json } from "../db";
import { applySettingsJournal, flushPendingSettingsSave, useProjectStore } from "./projectStore";
import { previousSizeProblem, useSettingsStore, withoutProjectOnlyKeys } from "./settings";
import { useUndoRedoStore } from "./undoRedo";
import { noticeStillHolds, useGameChangeNoticeStore } from "./gameChangeNotice";
import { dropPendingSettingChanges } from "../helpers/undoableSettings";
import { projectGameOf, storedPictureSource } from "@/games/legacy";
import { changeGame, stampCardsWithoutGame } from "@/games/changeGame";
import { addCards, changeCardArtwork, deleteCard, rebalanceCardOrders } from "@/helpers/dbUtils";
import { pictureSourceOf, setPictureSource } from "@/games/pictureSource";
import { setServerStatusForTests } from "./serverStatus";
import { useUserPreferencesStore } from "./userPreferences";
import type { CardOption } from "../../../shared/types";

/** Where a save of project "p" is noted until the database has it; other places have their own note. */
const JOURNAL = "deckcut:settings-not-yet-saved:p";
const journalOf = (projectId: string) => `deckcut:settings-not-yet-saved:${projectId}`;

/** The names of everything the settings store holds before any project is loaded. */
const keysAtStart = Object.keys(useSettingsStore.getState()).sort();

async function addProject(id: string, settings: Record<string, unknown>) {
    await db.projects.add({ id, name: id, createdAt: 1, lastOpenedAt: 1, cardCount: 0, settings: settings as Json });
}

const savedSettings = async (id: string) => (await db.projects.get(id))!.settings as Record<string, unknown>;

/** Let the save that follows a change by one second happen. */
const waitForSave = () => new Promise((resolve) => setTimeout(resolve, 1250));

async function reset() {
    await flushPendingSettingsSave();
    localStorage.clear();
    await db.cards.clear();
    await db.projects.clear();
    await db.userPreferences.clear();
    await db.userPreferences.put({ id: "default", settings: {}, favoriteCardbacks: [] });
    useProjectStore.setState({ currentProjectId: null, projects: [], isLoading: false });
    useSettingsStore.getState().setHasHydrated(false);
    useSettingsStore.getState().loadProjectSettings({});
    dropPendingSettingChanges();
    useUndoRedoStore.getState().clearHistory();
    useGameChangeNoticeStore.getState().dismiss();
}

describe("opening a project saved before this version", () => {
    beforeEach(reset);
    afterEach(async () => { await flushPendingSettingsSave(); });

    it("a project without a game is of the default game, also when a project of another game was open before", async () => {
        await addProject("old", { columns: 3, rows: 3 });
        await addProject("other", { activeTcg: "pokemon" });

        await useProjectStore.getState().switchProject("other");
        expect(useSettingsStore.getState().activeTcg).toBe("pokemon");

        await useProjectStore.getState().switchProject("old");
        expect(useSettingsStore.getState().activeTcg).toBe("mtg");
        expect(projectGameOf(useSettingsStore.getState())).toBe("mtg");

        await waitForSave();
        expect((await savedSettings("old")).activeTcg).toBe("mtg");
        expect((await savedSettings("other")).activeTcg).toBe("pokemon");
    });

    it("nothing of the project that was open before is left in the next one: not a setting it lacks, not a key this version has no name for", async () => {
        await addProject("a", { activeTcg: "pokemon", pictureSourceByGame: { mtg: "mpc" }, preferredArtSource: "mpc", fromALaterVersion: { deep: [1, 2] }, columns: 5 });
        await addProject("b", {});

        await useProjectStore.getState().switchProject("a");
        const a = useSettingsStore.getState() as unknown as Record<string, unknown>;
        expect(a.fromALaterVersion).toEqual({ deep: [1, 2] });
        expect(a.preferredArtSource).toBe("mpc");
        expect(a.columns).toBe(5);

        await useProjectStore.getState().switchProject("b");
        const b = useSettingsStore.getState() as unknown as Record<string, unknown>;
        expect(b).not.toHaveProperty("fromALaterVersion");
        expect(b).not.toHaveProperty("preferredArtSource");
        expect(b.pictureSourceByGame).toEqual({});
        expect(b.activeTcg).toBe("mtg");
        expect(b.columns).toBe(3);
        // The actions are all still there
        expect(typeof b.setGame).toBe("function");
        expect(typeof b.setColumns).toBe("function");
        expect(typeof b.loadProjectSettings).toBe("function");
        // And so is every setting the store starts with: a project that stores nothing gets a value for each
        expect(Object.keys(b).sort()).toEqual(keysAtStart);

        await waitForSave();
        expect(await savedSettings("b")).not.toHaveProperty("fromALaterVersion");
        expect(await savedSettings("b")).not.toHaveProperty("preferredArtSource");
    });

    it("keeps what the project stores that this version has no name for, and saves it back untouched", async () => {
        await addProject("later", { activeTcg: "mtg", fromALaterVersion: { deep: [1, 2] }, columns: 4 });
        await useProjectStore.getState().switchProject("later");
        useSettingsStore.getState().setColumns(2);
        await waitForSave();
        const saved = await savedSettings("later");
        expect(saved.fromALaterVersion).toEqual({ deep: [1, 2] });
        expect(saved.columns).toBe(2);
    });

    it("a game this version does not know stays the project's game, in the settings and when saved", async () => {
        await addProject("future", { activeTcg: "a-later-game", cardWidthMm: 59, cardHeightMm: 86, cardCornerRadiusMm: 3 });
        await useProjectStore.getState().switchProject("future");
        expect(useSettingsStore.getState().activeTcg).toBe("a-later-game");
        expect(useSettingsStore.getState().cardWidthMm).toBe(59);
        await waitForSave();
        expect((await savedSettings("future")).activeTcg).toBe("a-later-game");
    });

    it("the single picture-source preference of an old project is still its choice for the first game, and stays in the project as it was", async () => {
        await addProject("old", { preferredArtSource: "mpc" });
        await useProjectStore.getState().switchProject("old");
        const state = useSettingsStore.getState();
        expect(storedPictureSource(state as never, "mtg")).toBe("mpc");
        expect(storedPictureSource(state as never, "pokemon")).toBeUndefined();
        await waitForSave();
        const saved = await savedSettings("old");
        expect(saved.preferredArtSource).toBe("mpc");
        expect(saved.pictureSourceByGame).toEqual({});

        // Choosing again writes the new place; the old key is left alone and no longer read
        useSettingsStore.getState().setPictureSource("mtg", "scryfall");
        expect(storedPictureSource(useSettingsStore.getState() as never, "mtg")).toBe("scryfall");
        await waitForSave();
        expect((await savedSettings("old")).pictureSourceByGame).toEqual({ mtg: "scryfall" });
        expect((await savedSettings("old")).preferredArtSource).toBe("mpc");
    });

    it("\"Reset to My Defaults\" leaves the project's game, its picture sources and its old single preference as they are", async () => {
        await addProject("p", { activeTcg: "mtg", pictureSourceByGame: { mtg: "mpc" }, preferredArtSource: "mpc", columns: 5 });
        await useProjectStore.getState().switchProject("p");
        // Defaults saved while another game was chosen, by the version before (they carry all three)
        const defaults = { activeTcg: "pokemon", pictureSourceByGame: { mtg: "scryfall", pokemon: "tcgdex" }, preferredArtSource: "scryfall", columns: 4, rows: 2 };

        expect(withoutProjectOnlyKeys(defaults)).toEqual({ columns: 4, rows: 2 });
        // The saved defaults themselves are not changed by deciding what to apply
        expect(Object.keys(defaults)).toHaveLength(5);

        // What the button does
        useSettingsStore.getState().resetSettings();
        useSettingsStore.getState().setAllSettings(defaults as never);

        const state = useSettingsStore.getState() as unknown as Record<string, unknown>;
        expect(state.columns).toBe(4);
        expect(state.rows).toBe(2);
        expect(state.activeTcg).toBe("mtg");
        expect(state.pictureSourceByGame).toEqual({ mtg: "mpc" });
        expect(state.preferredArtSource).toBe("mpc");
    });

    it("a new project does not take the old single preference from saved defaults, so it uses what this device last chose", async () => {
        await db.userPreferences.put({ id: "default", settings: { preferredArtSource: "scryfall", activeTcg: "mtg", columns: 4 } as Json, favoriteCardbacks: [], tcgPreferences: {} });
        await useUserPreferencesStore.getState().load();
        setServerStatusForTests("available");

        const a = await useProjectStore.getState().createProject("A");
        expect(await savedSettings(a)).toEqual({ activeTcg: "mtg", columns: 4, defaultCardbackId: "cardback_builtin_deckcut" });
        // The saved defaults are left as they were
        expect((await db.userPreferences.get("default"))!.settings).toHaveProperty("preferredArtSource", "scryfall");

        await useProjectStore.getState().switchProject(a);
        setPictureSource("mtg", "mpc");
        await expect.poll(() => useUserPreferencesStore.getState().preferences?.tcgPreferences?.mtg?.pictureSource).toBe("mpc");

        const b = await useProjectStore.getState().createProject("B");
        await useProjectStore.getState().switchProject(b);
        expect(useSettingsStore.getState().pictureSourceByGame).toEqual({});
        expect(pictureSourceOf("mtg")).toBe("mpc");
    });

    it("saving the current settings as defaults leaves the old single preference out", async () => {
        await useUserPreferencesStore.getState().load();
        await addProject("old", { preferredArtSource: "mpc", columns: 4 });
        await useProjectStore.getState().switchProject("old");
        await useUserPreferencesStore.getState().saveCurrentAsDefaults();
        const saved = (await db.userPreferences.get("default"))!.settings as Record<string, unknown>;
        expect(saved.columns).toBe(4);
        expect(saved).not.toHaveProperty("preferredArtSource");
        expect(saved).not.toHaveProperty("pictureSourceByGame");
        // The project itself keeps it: it is still its choice
        expect((useSettingsStore.getState() as unknown as Record<string, unknown>).preferredArtSource).toBe("mpc");
    });

    describe("a project whose stored game was taken from another project", () => {
        const SCRYFALL = "https://cards.scryfall.io/png/front/4/c/4cbc6901.png";
        const UPLOAD = `${"a3f5".repeat(16)}-std`;
        const card = (uuid: string, extra: Partial<CardOption>): CardOption => ({ uuid, name: uuid, order: 10, isUserUpload: false, projectId: "leaked", ...extra });
        const leakedMagic = [
            card("m1", { imageId: SCRYFALL, source: "scryfall" }),
            card("m2", { imageId: "1AbCdEfGhIjKlMnOpQrStUvWxYz012345", source: "mpc" }),
            card("u1", { imageId: UPLOAD, isUserUpload: true, source: "upload-library", needsEnrichment: true }),
            card("e1", { lookupError: "Card not found on Scryfall." }),
        ];

        it("opens as the game its cards show; opening writes nothing on the cards and leaves the stored game what it was", async () => {
            await addProject("leaked", { activeTcg: "pokemon", columns: 4 });
            await db.cards.bulkAdd(leakedMagic);
            const before = await db.cards.where("projectId").equals("leaked").toArray();

            await useProjectStore.getState().switchProject("leaked");

            expect(useSettingsStore.getState().activeTcg).toBe("mtg");
            expect(useSettingsStore.getState().columns).toBe(4);
            expect(await db.cards.where("projectId").equals("leaked").toArray()).toEqual(before);
            await waitForSave();
            expect((await savedSettings("leaked")).activeTcg).toBe("pokemon");
            expect(await db.cards.where("projectId").equals("leaked").toArray()).toEqual(before);

            // Opened again later it reads the same way, and still stores what it stored
            await addProject("elsewhere", {});
            await useProjectStore.getState().switchProject("elsewhere");
            await useProjectStore.getState().switchProject("leaked");
            expect(useSettingsStore.getState().activeTcg).toBe("mtg");
            await waitForSave();
            expect((await savedSettings("leaked")).activeTcg).toBe("pokemon");
        });

        it("tidying the places of its cards, as opening does, is not a reason to save another game", async () => {
            await addProject("leaked", { activeTcg: "pokemon" });
            await db.cards.bulkAdd(leakedMagic.map((card, index) => ({ ...card, order: index * 7 + 1 })));
            await useProjectStore.getState().switchProject("leaked");
            await rebalanceCardOrders("leaked");
            await waitForSave();
            expect((await savedSettings("leaked")).activeTcg).toBe("pokemon");
        });

        const newPicture = "https://cards.scryfall.io/png/front/9/9/99999999-0000-0000-0000-000000000000.png";
        const life: [what: string, write: () => Promise<unknown>][] = [
            ["a setting is changed", async () => { useSettingsStore.getState().setColumns(2); }],
            ["a setting is changed within the second after opening", async () => { useSettingsStore.getState().setRows(1); }],
            ["a card is added", () => addCards([{ name: "New", isUserUpload: false, projectId: "leaked", imageId: newPicture, source: "scryfall" } as never])],
            ["its cards get new pictures", async () => {
                for (const card of await db.cards.where("projectId").equals("leaked").toArray()) await changeCardArtwork(card.imageId, newPicture, card, false, card.name);
            }],
            ["its cards are deleted one by one", async () => {
                for (const card of leakedMagic) await deleteCard(card.uuid);
            }],
            ["its cards are deleted together", () => db.cards.where("projectId").equals("leaked").delete()],
            ["its cards are replaced by new ones that say their game", async () => {
                await db.cards.where("projectId").equals("leaked").delete();
                await db.cards.bulkAdd(leakedMagic.map((card) => ({ ...card, uuid: `${card.uuid}-new`, game: "mtg" })));
            }],
            ["its cards are made to say their game", () => stampCardsWithoutGame("leaked", "mtg")],
            ["the game is changed and the change undone at once", async () => {
                await changeGame("own-game");
                await useUndoRedoStore.getState().undo();
            }],
        ];
        for (const [what, write] of life) {
            it(`stays the game it shows for the rest of its life: ${what}, its old cards go, and it is opened again`, async () => {
                await addProject("leaked", { activeTcg: "pokemon", columns: 4 });
                await addProject("elsewhere", { activeTcg: "pokemon" });
                await db.cards.bulkAdd(leakedMagic);
                await useProjectStore.getState().switchProject("leaked");
                expect(useSettingsStore.getState().activeTcg).toBe("mtg");

                await write();
                // The person moves on at once, before the save a second later
                await useProjectStore.getState().switchProject("elsewhere");
                expect((await savedSettings("leaked")).activeTcg).toBe("mtg");
                expect(useSettingsStore.getState().activeTcg).toBe("pokemon");
                expect((await savedSettings("elsewhere")).activeTcg).toBe("pokemon");

                // Nothing of what showed its game is left
                await db.cards.where("projectId").equals("leaked").delete();
                await useProjectStore.getState().switchProject("leaked");
                expect(useSettingsStore.getState().activeTcg).toBe("mtg");
                await waitForSave();
                expect((await savedSettings("leaked")).activeTcg).toBe("mtg");
            });
        }

        it("a write to another project's cards is not a write to it", async () => {
            await addProject("leaked", { activeTcg: "pokemon" });
            await db.cards.bulkAdd(leakedMagic);
            await useProjectStore.getState().switchProject("leaked");
            await db.cards.add({ ...leakedMagic[0], uuid: "other", projectId: "other" });
            await db.cards.update("other", { name: "Renamed" });
            await db.cards.delete("other");
            await waitForSave();
            expect((await savedSettings("leaked")).activeTcg).toBe("pokemon");
        });

        it("a page that goes away right after its cards were written keeps the game it showed", async () => {
            await addProject("leaked", { activeTcg: "pokemon" });
            await db.cards.bulkAdd(leakedMagic);
            await useProjectStore.getState().switchProject("leaked");
            await db.cards.where("projectId").equals("leaked").delete();
            // No timer of the page runs any more: what is in the database now is what the next start finds
            await vi.waitFor(async () => expect((await savedSettings("leaked")).activeTcg).toBe("mtg"), { timeout: 500 });
        });

        it("stores the game it shows once the person changes the game, also back to the one the cards showed", async () => {
            await addProject("leaked", { activeTcg: "pokemon" });
            await db.cards.bulkAdd(leakedMagic);
            await useProjectStore.getState().switchProject("leaked");

            await changeGame("own-game");
            await waitForSave();
            expect((await savedSettings("leaked")).activeTcg).toBe("own-game");

            await changeGame("mtg");
            await waitForSave();
            expect((await savedSettings("leaked")).activeTcg).toBe("mtg");
        });

        it("the game kept out of the save is this project's only: another project opened after it saves its own game", async () => {
            await addProject("leaked", { activeTcg: "pokemon" });
            await db.cards.bulkAdd(leakedMagic);
            await addProject("plain", { activeTcg: "mtg", columns: 5 });
            await useProjectStore.getState().switchProject("leaked");
            await useProjectStore.getState().switchProject("plain");
            useSettingsStore.getState().setColumns(2);
            await waitForSave();
            expect(await savedSettings("plain")).toMatchObject({ activeTcg: "mtg", columns: 2 });
            expect((await savedSettings("leaked")).activeTcg).toBe("pokemon");
        });

        it("its uploads and failed lookups are stamped as the game the cards show at the next change of game", async () => {
            await addProject("leaked", { activeTcg: "pokemon" });
            await db.cards.bulkAdd(leakedMagic);
            await useProjectStore.getState().switchProject("leaked");

            await changeGame("own-game");

            const games = Object.fromEntries((await db.cards.where("projectId").equals("leaked").toArray()).map((c) => [c.uuid, c.game]));
            expect(games).toEqual({ m1: "mtg", m2: "mtg", u1: "mtg", e1: "mtg" });
            expect(useSettingsStore.getState().activeTcg).toBe("own-game");
        });

        it("a game chosen on purpose in this version is kept, also when every card is of another game", async () => {
            await addProject("leaked", { activeTcg: "mtg" });
            await db.cards.bulkAdd(leakedMagic);
            await useProjectStore.getState().switchProject("leaked");
            await changeGame("pokemon");
            await waitForSave();
            await addProject("elsewhere", {});
            await useProjectStore.getState().switchProject("elsewhere");

            await useProjectStore.getState().switchProject("leaked");
            expect(useSettingsStore.getState().activeTcg).toBe("pokemon");
        });
    });

    it("\"Reset\" leaves the project's game and picture sources as they are", async () => {
        await addProject("p", { activeTcg: "pokemon", pictureSourceByGame: { mtg: "mpc" }, columns: 5 });
        await useProjectStore.getState().switchProject("p");
        useSettingsStore.getState().resetSettings();
        expect(useSettingsStore.getState().columns).toBe(3);
        expect(useSettingsStore.getState().activeTcg).toBe("pokemon");
        expect(useSettingsStore.getState().pictureSourceByGame).toEqual({ mtg: "mpc" });
    });
});

describe("a change made in the last second before the page goes away", () => {
    beforeEach(reset);
    afterEach(async () => { await flushPendingSettingsSave(); });

    it("is written at once when the page is hidden", async () => {
        await addProject("p", {});
        await useProjectStore.getState().switchProject("p");
        await waitForSave();
        useSettingsStore.getState().setColumns(4);
        expect((await savedSettings("p")).columns).not.toBe(4);

        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
        document.dispatchEvent(new Event("visibilitychange"));
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
        await vi.waitFor(async () => expect((await savedSettings("p")).columns).toBe(4), { timeout: 800 });
        // Written to the database: the note is gone
        expect(localStorage.getItem(JOURNAL)).toBeNull();
    });

    it("is noted where a write is immediate when the page is left, and written to the database the next time the project opens", async () => {
        await addProject("p", {});
        await useProjectStore.getState().switchProject("p");
        await waitForSave();
        useSettingsStore.getState().setColumns(4);

        window.dispatchEvent(new Event("pagehide"));
        // At once, before any database write can have finished
        const noted = JSON.parse(localStorage.getItem(JOURNAL)!) as { projectId: string; settings: Record<string, unknown> };
        expect(noted.projectId).toBe("p");
        expect(noted.settings.columns).toBe(4);

        // The page dies before its database write: the project still has the old value...
        await db.projects.update("p", { settings: { columns: 3 } as Json });
        localStorage.setItem(JOURNAL, JSON.stringify(noted));
        // ...and the app starts again
        useProjectStore.setState({ currentProjectId: null });
        await useProjectStore.getState().switchProject("p");
        expect(useSettingsStore.getState().columns).toBe(4);
        expect((await savedSettings("p")).columns).toBe(4);
        expect(localStorage.getItem(JOURNAL)).toBeNull();
    });

    it("does nothing when no save is waiting, and a note that cannot be read is dropped without harm", async () => {
        await addProject("p", { columns: 5 });
        await useProjectStore.getState().switchProject("p");
        await waitForSave();
        expect(flushPendingSettingsSave()).toBeUndefined();
        expect(localStorage.getItem(JOURNAL)).toBeNull();

        localStorage.setItem(JOURNAL, "{not json");
        await applySettingsJournal();
        expect(localStorage.getItem(JOURNAL)).toBeNull();
        localStorage.setItem(JOURNAL, JSON.stringify({ projectId: 7, settings: "x" }));
        await applySettingsJournal();
        expect(localStorage.getItem(JOURNAL)).toBeNull();
        // A note filed under one project that names another is not written anywhere
        localStorage.setItem(journalOf("somewhere-else"), JSON.stringify({ projectId: "p", settings: { columns: 2 }, at: 1 }));
        await applySettingsJournal();
        expect(localStorage.getItem(journalOf("somewhere-else"))).toBeNull();
        expect((await savedSettings("p")).columns).toBe(5);
    });

    it("a later save of the same project replaces an older note left by a page that went away", async () => {
        await addProject("p", {});
        await useProjectStore.getState().switchProject("p");
        await waitForSave();
        localStorage.setItem(JOURNAL, JSON.stringify({ projectId: "p", settings: { columns: 6 }, at: Date.now() - 5000 }));

        useSettingsStore.getState().setColumns(4);
        await waitForSave();

        expect(localStorage.getItem(JOURNAL)).toBeNull();
        expect((await savedSettings("p")).columns).toBe(4);
        await addProject("q", {});
        await useProjectStore.getState().switchProject("q");
        await useProjectStore.getState().switchProject("p");
        expect(useSettingsStore.getState().columns).toBe(4);
    });

    it("a note for another project is left alone by a save here, and is written when a project next opens", async () => {
        await addProject("p", {});
        await addProject("q", { columns: 2 });
        await addProject("r", { columns: 2 });
        await useProjectStore.getState().switchProject("p");
        await waitForSave();

        const ofQ = JSON.stringify({ projectId: "q", settings: { columns: 5 }, at: Date.now() - 5000 });
        const ofR = JSON.stringify({ projectId: "r", settings: { columns: 6 }, at: Date.now() - 4000 });
        localStorage.setItem(journalOf("q"), ofQ);
        localStorage.setItem(journalOf("r"), ofR);
        useSettingsStore.getState().setColumns(4);
        await waitForSave();
        expect(localStorage.getItem(journalOf("q"))).toBe(ofQ);
        expect(localStorage.getItem(journalOf("r"))).toBe(ofR);
        expect(localStorage.getItem(JOURNAL)).toBeNull();

        await useProjectStore.getState().switchProject("q");
        expect(useSettingsStore.getState().columns).toBe(5);
        expect((await savedSettings("r")).columns).toBe(6);
        expect((await savedSettings("p")).columns).toBe(4);
        expect(localStorage.getItem(journalOf("q"))).toBeNull();
        expect(localStorage.getItem(journalOf("r"))).toBeNull();
    });

    it("a save that finishes after a later one was noted leaves the later note in place", async () => {
        await addProject("p", {});
        await useProjectStore.getState().switchProject("p");
        await waitForSave();
        const update = vi.spyOn(db.projects, "update");
        let later: string | null = null;
        update.mockImplementationOnce(((...args: Parameters<typeof db.projects.update>) => {
            // While this write is on its way, a later save of the same project is noted
            later = JSON.stringify({ projectId: "p", settings: { columns: 6 }, at: Date.now() + 10 });
            localStorage.setItem(JOURNAL, later);
            update.mockRestore();
            return db.projects.update(...args);
        }) as never);

        useSettingsStore.getState().setColumns(4);
        await waitForSave();

        expect(later).not.toBeNull();
        expect(localStorage.getItem(JOURNAL)).toBe(later);
    });

    it("every save is noted before it is written, so a page that goes away while the database is writing loses nothing", async () => {
        await addProject("p", {});
        await useProjectStore.getState().switchProject("p");
        await waitForSave();
        const update = vi.spyOn(db.projects, "update");
        let notedWhenWritten: string | null = null;
        update.mockImplementationOnce(((...args: Parameters<typeof db.projects.update>) => {
            notedWhenWritten = localStorage.getItem(JOURNAL);
            update.mockRestore();
            return db.projects.update(...args);
        }) as never);

        useSettingsStore.getState().setColumns(4);
        await waitForSave();

        expect(JSON.parse(notedWhenWritten!)).toMatchObject({ projectId: "p", settings: { columns: 4 } });
        expect(localStorage.getItem(JOURNAL)).toBeNull();
        expect((await savedSettings("p")).columns).toBe(4);
    });

    it("a page that goes away between two saves loses neither: the later note says what the earlier one said too", async () => {
        await addProject("p", {});
        await useProjectStore.getState().switchProject("p");
        await waitForSave();
        const before = (await db.projects.get("p"))!.settings;
        // The first save is still waiting for the table when the second is noted
        const busy = db.transaction("rw", db.projects, async () => { for (let i = 0; i < 30; i++) await db.projects.count(); });
        useSettingsStore.getState().setColumns(2);
        const first = flushPendingSettingsSave();
        useSettingsStore.getState().setRows(1);
        const second = flushPendingSettingsSave();
        const note = localStorage.getItem(JOURNAL)!;
        await Promise.all([busy, first]);
        // (the first one's write does not take the note of the second away)
        await Promise.all([first, second]);
        expect(localStorage.getItem(JOURNAL)).toBeNull();
        expect(await savedSettings("p")).toMatchObject({ columns: 2, rows: 1 });

        // Had the page gone away then, this is what the next start would have found
        await db.projects.update("p", { settings: before });
        localStorage.setItem(JOURNAL, note);
        useProjectStore.setState({ currentProjectId: null });
        await useProjectStore.getState().switchProject("p");
        expect(useSettingsStore.getState()).toMatchObject({ columns: 2, rows: 1 });
    });

    it("what a page that went away had noted is written with the next save of the same project", async () => {
        await addProject("p", {});
        await useProjectStore.getState().switchProject("p");
        await waitForSave();
        localStorage.setItem(JOURNAL, JSON.stringify({ projectId: "p", settings: { columns: 6, rows: 5, dpi: 900 }, changed: ["columns", "rows"], at: Date.now() - 5000 }));
        const { dpi } = await savedSettings("p");
        useSettingsStore.getState().setColumns(4);
        await waitForSave();
        expect(localStorage.getItem(JOURNAL)).toBeNull();
        expect(await savedSettings("p")).toMatchObject({ columns: 4, rows: 5, dpi });
    });

    it("belongs to the project being left when another one is opened within that second", async () => {
        await addProject("a", {});
        await addProject("b", { columns: 2 });
        await useProjectStore.getState().switchProject("a");
        await waitForSave();
        useSettingsStore.getState().setColumns(6);
        await useProjectStore.getState().switchProject("b");
        expect(useSettingsStore.getState().columns).toBe(2);
        expect((await savedSettings("a")).columns).toBe(6);
        await waitForSave();
        expect((await savedSettings("b")).columns).toBe(2);
        expect((await savedSettings("a")).columns).toBe(6);
    });
});

describe("changing the game of a project", () => {
    const size = () => {
        const s = useSettingsStore.getState();
        return { preset: s.cardSizePreset, w: s.cardWidthMm, h: s.cardHeightMm, r: s.cardCornerRadiusMm, columns: s.columns, rows: s.rows };
    };
    const undo = () => useUndoRedoStore.getState().undo();
    const redo = () => useUndoRedoStore.getState().redo();
    const steps = () => useUndoRedoStore.getState().undoStack.length;
    /** Let a change that is still being gathered become its undo step. */
    const settle = () => new Promise((resolve) => setTimeout(resolve, 600));
    const notice = () => {
        const current = useGameChangeNoticeStore.getState().notice;
        return noticeStillHolds(current, useSettingsStore.getState()) ? current : null;
    };

    beforeEach(async () => {
        await reset();
        await addProject("p", { pageSizePreset: "A4", pageWidth: 210, pageHeight: 297, pageSizeUnit: "mm" });
        await useProjectStore.getState().switchProject("p");
        useUndoRedoStore.getState().clearHistory();
    });
    afterEach(async () => {
        dropPendingSettingChanges();
        await flushPendingSettingsSave();
    });

    it("to a game with the same usual size: the game changes, the size stays, there is nothing to tell", async () => {
        const before = size();
        useSettingsStore.getState().setGame("pokemon");
        expect(useSettingsStore.getState().activeTcg).toBe("pokemon");
        expect(size()).toEqual(before);
        expect(notice()).toBeNull();
    });

    it("is one undo step that brings the game back, and redo changes it again", async () => {
        useSettingsStore.getState().setGame("pokemon");
        await settle();
        expect(steps()).toBe(1);
        await undo();
        expect(useSettingsStore.getState().activeTcg).toBe("mtg");
        await redo();
        expect(useSettingsStore.getState().activeTcg).toBe("pokemon");
        expect(steps()).toBe(1);
    });

    it("does nothing for the game it already is, or for no game", async () => {
        useSettingsStore.getState().setGame("mtg");
        useSettingsStore.getState().setGame("");
        await settle();
        expect(useSettingsStore.getState().activeTcg).toBe("mtg");
        expect(steps()).toBe(0);
    });

    it("to a game without a usual size (the own game, a game this version does not know): the size is left alone", async () => {
        const before = size();
        useSettingsStore.getState().setGame("own-game");
        expect(useSettingsStore.getState().activeTcg).toBe("own-game");
        expect(size()).toEqual(before);
        expect(notice()).toBeNull();
        useSettingsStore.getState().setGame("a-later-game");
        expect(size()).toEqual(before);
        // And coming back from it does not move the size either: it was the person's own there
        useSettingsStore.getState().setCardSizePreset("japanese");
        useSettingsStore.getState().setGame("mtg");
        expect(size().preset).toBe("japanese");
        expect(notice()).toBeNull();
    });

    describe("to a game whose cards usually have another size", () => {
        // The games of this version share one usual size: for these tests the second game's is another
        let restore: () => void;
        beforeEach(async () => {
            const descriptions = await import("@/games/descriptions");
            const identity = descriptions.gameIdentity("pokemon") as { usualCardSize: string | null };
            const usual = identity.usualCardSize;
            identity.usualCardSize = "japanese";
            restore = () => { identity.usualCardSize = usual; };
        });
        afterEach(() => restore());

        it("the size follows when it was the old game's usual size, the grid moves by the card-size rule, and a notice says what was there", async () => {
            const before = size();
            expect(before).toMatchObject({ preset: "standard", w: 63, h: 88, columns: 3, rows: 3 });

            useSettingsStore.getState().setGame("pokemon");
            expect(useSettingsStore.getState().activeTcg).toBe("pokemon");
            expect(size()).toMatchObject({ preset: "japanese", w: 59, h: 86, r: 1.5, columns: 3, rows: 3 });
            expect(notice()).toEqual({
                kind: "size-changed",
                game: "pokemon",
                size: { widthMm: 59, heightMm: 86, cornerRadiusMm: 1.5 },
                previous: { widthMm: 63, heightMm: 88, cornerRadiusMm: 2.5, preset: "standard", columns: 3, rows: 3, gridAdjustedForCardSize: null },
            });
        });

        it("game, size and grid are one undo step; undoing hides the notice, redoing shows it again", async () => {
            const before = size();
            useSettingsStore.getState().setGame("pokemon");
            await settle();
            expect(steps()).toBe(1);

            await undo();
            expect(useSettingsStore.getState().activeTcg).toBe("mtg");
            expect(size()).toEqual(before);
            expect(notice()).toBeNull();

            await redo();
            expect(useSettingsStore.getState().activeTcg).toBe("pokemon");
            expect(size().preset).toBe("japanese");
            expect(notice()?.kind).toBe("size-changed");
        });

        it("a grid that was the most that fit follows the new size", async () => {
            // On A4 with 1 mm of bleed, 3 x 3 is the most 63 x 88 cards that fit; of 44 x 68 cards more do
            const identity = (await import("@/games/descriptions")).gameIdentity("pokemon") as { usualCardSize: string | null };
            identity.usualCardSize = "mini-european";
            useSettingsStore.getState().setGame("pokemon");
            expect(size()).toMatchObject({ preset: "mini-european", columns: 4, rows: 4 });
            const previous = notice();
            expect(previous?.kind === "size-changed" && previous.previous).toMatchObject({ columns: 3, rows: 3 });
            await settle();
            await undo();
            expect(size()).toMatchObject({ preset: "standard", columns: 3, rows: 3 });
        });

        it("\"Keep\" puts the size and the grid back as a card-size undo step, and the notice goes", async () => {
            const before = size();
            useSettingsStore.getState().setGame("pokemon");
            await settle();
            useSettingsStore.getState().keepPreviousSize();
            expect(useSettingsStore.getState().activeTcg).toBe("pokemon");
            expect(size()).toEqual(before);
            expect(useGameChangeNoticeStore.getState().notice).toBeNull();
            await settle();
            expect(steps()).toBe(2);

            // Undo takes back the keeping, then the change of game
            await undo();
            expect(size().preset).toBe("japanese");
            expect(useSettingsStore.getState().activeTcg).toBe("pokemon");
            await undo();
            expect(size()).toEqual(before);
            expect(useSettingsStore.getState().activeTcg).toBe("mtg");
        });

        it("\"Keep\" pressed right after the change is still its own step", async () => {
            const before = size();
            useSettingsStore.getState().setGame("pokemon");
            useSettingsStore.getState().keepPreviousSize();
            await settle();
            expect(steps()).toBe(2);
            await undo();
            expect(size().preset).toBe("japanese");
            await undo();
            expect(size()).toEqual(before);
        });

        it("\"Keep\" checks the page as it is now: an earlier size that no longer fits is not put back, and says why", async () => {
            const identity = (await import("@/games/descriptions")).gameIdentity("pokemon") as { usualCardSize: string | null };
            identity.usualCardSize = "mini-european";
            useSettingsStore.getState().setGame("pokemon");
            await settle();
            expect(size().preset).toBe("mini-european");
            expect(previousSizeProblem(useGameChangeNoticeStore.getState().notice, useSettingsStore.getState())).toBeNull();

            // The person makes the page smaller than a standard card
            useSettingsStore.setState({ pageSizePreset: "Custom", pageWidth: 60, pageHeight: 80, pageSizeUnit: "mm" });
            const before = size();
            expect(previousSizeProblem(useGameChangeNoticeStore.getState().notice, useSettingsStore.getState())).not.toBeNull();

            const problem = useSettingsStore.getState().keepPreviousSize();
            expect(problem).not.toBeNull();
            expect(size()).toEqual(before);
            await settle();
            expect(steps()).toBe(1);
        });

        it("\"Keep\" brings an earlier grid that no longer fits down to the most that does", async () => {
            const before = size();
            expect(before).toMatchObject({ columns: 3, rows: 3 });
            useSettingsStore.getState().setGame("pokemon");
            await settle();
            // A5 takes two columns and two rows of standard cards, not three
            useSettingsStore.setState({ pageSizePreset: "Custom", pageWidth: 148, pageHeight: 210, pageSizeUnit: "mm" });

            expect(useSettingsStore.getState().keepPreviousSize()).toBeNull();
            expect(size()).toMatchObject({ preset: "standard", w: 63, h: 88, columns: 2, rows: 2 });
            expect(useSettingsStore.getState().gridAdjustedForCardSize).toEqual({ columns: 2, rows: 2 });
            expect(useGameChangeNoticeStore.getState().notice).toBeNull();
        });

        it("a size changed by hand is left alone: no notice", async () => {
            useSettingsStore.getState().setCardSizePreset("poker");
            await settle();
            const byHand = size();
            useSettingsStore.getState().setGame("pokemon");
            expect(size()).toEqual(byHand);
            expect(notice()).toBeNull();
        });

        it("a card-size change still being gathered is its own step, before the change of game", async () => {
            useSettingsStore.getState().setCardSizePreset("poker");
            useSettingsStore.getState().setCardSizePreset("standard");
            // Within the half second in which card-size changes are gathered into one step
            useSettingsStore.getState().setGame("pokemon");
            await settle();
            expect(size().preset).toBe("japanese");
            await undo();
            expect(useSettingsStore.getState().activeTcg).toBe("mtg");
            expect(size().preset).toBe("standard");
        });

        it("a usual size the page cannot take is not set, and the notice says why", async () => {
            const identity = (await import("@/games/descriptions")).gameIdentity("pokemon") as { usualCardSize: string | null };
            identity.usualCardSize = "tarot";
            useSettingsStore.setState({ pageSizePreset: "Custom", pageWidth: 100, pageHeight: 100, pageSizeUnit: "mm" });
            const before = size();
            useSettingsStore.getState().setGame("pokemon");
            expect(useSettingsStore.getState().activeTcg).toBe("pokemon");
            expect(size()).toEqual(before);
            expect(notice()).toMatchObject({ kind: "does-not-fit", game: "pokemon", wanted: "tarot", problem: { reason: "too-tall" } });
            // There is nothing to keep
            useSettingsStore.getState().keepPreviousSize();
            expect(size()).toEqual(before);
        });

        it("the notice goes when the size is changed afterwards, when it is dismissed, and when another project opens", async () => {
            useSettingsStore.getState().setGame("pokemon");
            expect(notice()).not.toBeNull();
            useSettingsStore.getState().setCardSizePreset("poker");
            expect(notice()).toBeNull();

            useSettingsStore.getState().setGame("mtg");
            useSettingsStore.getState().setCardSizePreset("standard");
            useSettingsStore.getState().setGame("pokemon");
            expect(notice()).not.toBeNull();
            useGameChangeNoticeStore.getState().dismiss();
            expect(notice()).toBeNull();

            useSettingsStore.getState().setGame("mtg");
            useSettingsStore.getState().setCardSizePreset("standard");
            useSettingsStore.getState().setGame("pokemon");
            await addProject("q", {});
            await useProjectStore.getState().switchProject("q");
            expect(useGameChangeNoticeStore.getState().notice).toBeNull();
        });

        it("is not saved with the project: neither the notice nor anything about it", async () => {
            useSettingsStore.getState().setGame("pokemon");
            await waitForSave();
            const saved = await savedSettings("p");
            expect(saved.activeTcg).toBe("pokemon");
            expect(saved.cardSizePreset).toBe("japanese");
            expect(JSON.stringify(saved)).not.toContain("size-changed");
            expect(Object.keys(saved).filter((key) => /notice/i.test(key))).toEqual([]);
        });
    });

    describe("and the cards already in it", () => {
        const card = (uuid: string, extra: Partial<CardOption>): CardOption => ({ uuid, name: uuid, order: 10, isUserUpload: false, projectId: "p", ...extra });
        const SCRYFALL = "https://cards.scryfall.io/png/front/4/c/4cbc6901.png";
        const TCGDEX = "https://assets.tcgdex.net/en/base/base1/58/high.webp";
        const UPLOAD = `${"a3f5".repeat(16)}-std`;

        it("cards saved before games were stored are made to say what they were, and stay that", async () => {
            await db.cards.bulkAdd([
                card("magic", { imageId: SCRYFALL, source: "scryfall", set: "c21", number: "263" }),
                card("second", { imageId: TCGDEX, source: "scryfall" }),
                card("upload", { imageId: UPLOAD, isUserUpload: true, source: "upload-library" }),
                card("failed", { lookupError: "Card not found on Scryfall." }),
                card("back", { imageId: "cardback_builtin_mtg", source: "cardback", linkedFrontId: "upload" }),
                card("already", { imageId: TCGDEX, game: "pokemon", source: "tcgdex" }),
                card("elsewhere", { imageId: SCRYFALL, source: "scryfall", projectId: "another-project" }),
            ]);
            const before = Object.fromEntries((await db.cards.toArray()).map((c) => [c.uuid, c]));

            await changeGame("pokemon");
            expect(useSettingsStore.getState().activeTcg).toBe("pokemon");

            const after = Object.fromEntries((await db.cards.toArray()).map((c) => [c.uuid, c]));
            expect(after.magic).toEqual({ ...before.magic, game: "mtg" });
            expect(after.second).toEqual({ ...before.second, game: "pokemon", source: "tcgdex" });
            expect(after.upload).toEqual({ ...before.upload, game: "mtg" });
            expect(after.failed).toEqual({ ...before.failed, game: "mtg" });
            expect(after.back).toEqual({ ...before.back, game: "mtg" });
            expect(after.already).toEqual(before.already);
            // A card of another project is not touched
            expect(after.elsewhere).toEqual(before.elsewhere);

            // Undoing the change of game brings the game back; the cards say the same as before the undo
            await settle();
            await undo();
            expect(useSettingsStore.getState().activeTcg).toBe("mtg");
            expect(Object.fromEntries((await db.cards.toArray()).map((c) => [c.uuid, c]))).toEqual(after);

            // Changing again writes nothing more
            expect(await stampCardsWithoutGame("p", "mtg")).toBe(0);
        });

        it("two changes in quick succession happen in the order asked: the last one asked is the game", async () => {
            await db.cards.bulkAdd(Array.from({ length: 300 }, (_, i) => card(`u${i}`, { imageId: UPLOAD, isUserUpload: true, source: "upload-library" })));
            const first = changeGame("pokemon");
            const second = changeGame("mtg");
            await Promise.all([first, second]);
            expect(useSettingsStore.getState().activeTcg).toBe("mtg");
            // The cards were written once, as what they were before the first change
            expect((await db.cards.get("u0"))?.game).toBe("mtg");

            await Promise.all([changeGame("pokemon"), changeGame("own-game"), changeGame("pokemon")]);
            expect(useSettingsStore.getState().activeTcg).toBe("pokemon");
        });

        it("a project opened while the cards are being written does not get the game meant for the one before", async () => {
            await db.cards.bulkAdd(Array.from({ length: 300 }, (_, i) => card(`u${i}`, { imageId: UPLOAD, isUserUpload: true, source: "upload-library" })));
            await addProject("q", { activeTcg: "mtg" });
            await db.cards.add({ ...card("q1", { imageId: UPLOAD, isUserUpload: true, source: "upload-library" }), projectId: "q" });

            const change = changeGame("pokemon");
            const open = useProjectStore.getState().switchProject("q");
            await Promise.all([change, open]);
            await flushPendingSettingsSave();

            expect(useProjectStore.getState().currentProjectId).toBe("q");
            expect(useSettingsStore.getState().activeTcg).toBe("mtg");
            expect((await savedSettings("q")).activeTcg).toBe("mtg");
            expect(await db.cards.get("q1")).not.toHaveProperty("game");
            // The project that was open either got the change whole or not at all
            expect(["mtg", "pokemon"]).toContain((await savedSettings("p")).activeTcg);
        });

        it("a change that fails does not stop the ones asked after it", async () => {
            const bulkUpdate = vi.spyOn(db.cards, "bulkUpdate").mockRejectedValueOnce(new Error("no space"));
            const error = vi.spyOn(console, "error").mockImplementation(() => { });
            await db.cards.add(card("upload", { imageId: UPLOAD, isUserUpload: true, source: "upload-library" }));
            await changeGame("pokemon");
            await changeGame("mtg");
            expect(useSettingsStore.getState().activeTcg).toBe("mtg");
            bulkUpdate.mockRestore();
            error.mockRestore();
        });

        it("changing to the game it already is writes nothing", async () => {
            await db.cards.add(card("upload", { imageId: UPLOAD, isUserUpload: true, source: "upload-library" }));
            await changeGame("mtg");
            expect((await db.cards.get("upload"))).not.toHaveProperty("game");
        });

        it("a new card made after the change is of the new game, the old ones are not", async () => {
            const { addCards } = await import("@/helpers/dbUtils");
            await addCards([{ name: "Before", isUserUpload: true, imageId: UPLOAD, source: "upload-library", projectId: "p" }]);
            await changeGame("pokemon");
            await addCards([{ name: "After", isUserUpload: true, imageId: UPLOAD, source: "upload-library", projectId: "p" }]);
            const cards = await db.cards.toArray();
            expect(cards.find((c) => c.name === "Before")?.game).toBe("mtg");
            expect(cards.find((c) => c.name === "After")?.game).toBe("pokemon");
        });
    });
});
