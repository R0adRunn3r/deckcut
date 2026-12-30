/** The cards of an import as one step to undo, with the real database and the real history. */
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { mtgModule } from "@/games/mtg";
import type { ResolveListOptions } from "@/games/types";
import { useProjectStore } from "@/store/projectStore";
import { useSettingsStore } from "@/store/settings";
import { setServerStatusForTests } from "@/store/serverStatus";
import { useUndoRedoStore } from "@/store/undoRedo";
import type { ScryfallCard } from "../../../shared/types";
import { ImportOrchestrator } from "./ImportOrchestrator";
import { parseDeckList, type ImportIntent } from "./importParsers";
import { newImportStep, undoableAddCards } from "./undoableActions";

const history = useUndoRedoStore.getState;
const steps = () => history().undoStack.map(({ description }) => description);
const fronts = async () => (await db.cards.toArray()).filter((card) => !card.linkedFrontId).sort((a, b) => a.order - b.order);
const names = async () => (await fronts()).map(({ name }) => name);
const entries = (text: string, source: ImportIntent["sourcePreference"] = "scryfall") => parseDeckList(text).map((entry) => ({ ...entry, sourcePreference: entry.sourcePreference ?? source }));
const found = (name: string): ScryfallCard => ({ name, set: "c21", number: "1", lang: "en", imageUrls: [`https://cards.scryfall.io/png/front/${name.replace(/\W/g, "")}.png`] });

/** Every name is a card, but for those the catalogue is not reached for and those it does not have. */
const catalogue = (unreached: readonly string[] = [], unknown: readonly string[] = [], meanwhile?: (name: string) => Promise<void>) =>
    vi.spyOn(mtgModule.catalogue!, "resolveList").mockImplementation(async (list, options: ResolveListOptions) => {
        for (const entry of list) {
            await meanwhile?.(entry.name);
            if (unreached.includes(entry.name)) await options.onError(entry, "Could not reach Scryfall. Check your connection.", true);
            else if (unknown.includes(entry.name)) await options.onError(entry, "Card not found at Scryfall.", false);
            else await options.onCard(found(entry.name), entry);
        }
    });

describe("an import, for the history", () => {
    beforeEach(async () => {
        vi.restoreAllMocks();
        for (const table of [db.cards, db.images, db.projects, db.cardbacks]) await table.clear();
        await db.projects.add({ id: "p", name: "P", createdAt: 0, lastOpenedAt: 0, cardCount: 0, settings: {} });
        useProjectStore.setState({ currentProjectId: "p" });
        useSettingsStore.setState({ activeTcg: "mtg" });
        useUndoRedoStore.setState({ undoStack: [], redoStack: [], isPerformingAction: false });
        setServerStatusForTests("unavailable");
    });

    it("is one step, however many lines it has: taken back and brought again at once", async () => {
        catalogue();
        await ImportOrchestrator.process(entries("4 Sol Ring\n1 Opt\n2 Shock"));
        expect(steps()).toEqual(["Add 7 cards"]);
        const before = await names();
        expect(before).toHaveLength(7);
        const images = (await db.images.toArray()).map(({ id, refCount }) => [id, refCount]);

        await history().undo();
        expect(await db.cards.count()).toBe(0);
        expect(await db.images.count()).toBe(0);
        await history().redo();
        expect(await names()).toEqual(before);
        expect((await db.images.toArray()).map(({ id }) => id).sort()).toEqual(images.map(([id]) => id).sort());
        await history().undo();
        expect(await db.cards.count()).toBe(0);
        expect(steps()).toEqual([]);
    });

    it("counts one use of a back's picture for each copy, and leaves no picture when it is taken back", async () => {
        const back = "https://cards.scryfall.io/png/back/Moon.png";
        const asked = "https://cards.scryfall.io/png/front/Asked.png";
        vi.spyOn(mtgModule.catalogue!, "resolveList").mockImplementation(async (list, options: ResolveListOptions) => {
            for (const entry of list) {
                await options.onCard({ ...found(entry.name), card_faces: [{ name: entry.name, imageUrl: found(entry.name).imageUrls[0] }, { name: "Moon", imageUrl: back }] }, entry);
            }
        });
        const [sun, star] = entries("2 Sun\n2 Star");
        await ImportOrchestrator.process([sun, { ...star, linkedBackImageId: asked, linkedBackName: "Asked" }]);
        expect((await db.images.get(back))?.refCount).toBe(2);
        expect((await db.images.get(asked))?.refCount).toBe(2);

        const before = { cards: await db.cards.toArray(), images: await db.images.toArray() };

        await history().undo();
        expect(await db.images.count()).toBe(0);
        await history().redo();
        expect({ cards: await db.cards.toArray(), images: await db.images.toArray() }).toEqual(before);
        await history().undo();
        expect([await db.cards.count(), await db.images.count()]).toEqual([0, 0]);
    });

    it("counts one use for each copy of a community picture and of the backs that come with it", async () => {
        const FILE = (letter: string) => letter.repeat(33);
        const second = "https://cards.scryfall.io/png/back/Moon.png";
        vi.spyOn(mtgModule.catalogue!, "cardData").mockResolvedValue(new Map([["sun", { ...found("Sun"), card_faces: [{ name: "Sun" }, { name: "Moon", imageUrl: second }] }]]));
        const intent = { isToken: false, quantity: 2, sourcePreference: "mpc" as const };
        const { finished } = await ImportOrchestrator.process([
            { ...intent, name: "Sun", mpcId: FILE("a") },
            { ...intent, name: "Star", mpcId: FILE("b"), linkedBackImageId: FILE("c"), linkedBackName: "Asked" },
        ]);
        await finished;

        const shown = (await db.cards.toArray()).map(({ imageId }) => imageId);
        const images = await db.images.toArray();
        expect(images).toHaveLength(4);
        for (const { id, refCount } of images) expect([id, refCount]).toEqual([id, shown.filter((one) => one === id).length]);
        await history().undo();
        expect(await db.images.count()).toBe(0);
        await history().redo();
        expect((await db.cards.toArray()).map(({ imageId }) => imageId).sort()).toEqual(shown.sort());
    });

    it("a community picture found for a card, and its back, count no use until a card has them", async () => {
        vi.spyOn(mtgModule.catalogue!, "cardData").mockResolvedValue(new Map([["sun", { ...found("Sun"), card_faces: [{ name: "Sun" }, { name: "Moon", imageUrl: "https://cards.scryfall.io/png/back/Moon.png" }] }]]));
        await ImportOrchestrator.resolveCommunityPicture({ name: "Sun", mpcId: "a".repeat(33), quantity: 1, isToken: false }, "p");
        expect((await db.images.toArray()).map(({ refCount }) => refCount)).toEqual([0, 0]);
    });

    it("is called by its card's name when it is one", async () => {
        catalogue();
        await ImportOrchestrator.process(entries("Opt"));
        expect(steps()).toEqual(['Add "Opt"']);
    });

    it("leaves the steps in the order they were made when something else is done meanwhile", async () => {
        catalogue([], [], async (name) => {
            if (name === "Shock") history().pushAction({ type: "CHANGE_SETTING", description: "Change margins", undo: async () => { }, redo: async () => { } });
        });
        await ImportOrchestrator.process(entries("Sol Ring\nOpt\nShock\nDuress"));
        expect(steps()).toEqual(["Add 2 cards", "Change margins", "Add 2 cards"]);
        await history().undo();
        expect(await names()).toEqual(["Sol Ring", "Opt"]);
    });

    it("goes on as a new step when it is undone before its end", async () => {
        catalogue([], [], async (name) => { if (name === "Shock") await history().undo(); });
        await ImportOrchestrator.process(entries("Sol Ring\nOpt\nShock"));
        expect(steps()).toEqual(['Add "Shock"']);
        expect(history().redoStack).toEqual([]);
        expect(await names()).toEqual(["Shock"]);
    });

    describe("whose catalogue cannot be reached", () => {
        const run = async (text: string, source?: ImportIntent["sourcePreference"]) => {
            const back: string[] = [];
            const why: string[] = [];
            const counts = { notFound: 0 };
            await ImportOrchestrator.process(entries(text, source), {
                onUnreached: (list, message) => { back.push(...list.map(({ name }) => name)); why.push(message); },
                onNotFound: (copies) => { counts.notFound += copies; },
            });
            return { back, why: [...new Set(why)], ...counts };
        };

        it("makes no card of the lines that got no answer, and hands them back", async () => {
            catalogue(["Opt", "Shock"], ["Xyzzy"]);
            expect(await run("Sol Ring\n2 Opt\n3 Xyzzy\nShock")).toEqual({ back: ["Opt", "Opt", "Shock"], why: ["Could not reach Scryfall. Check your connection."], notFound: 3 });
            expect(await names()).toEqual(["Sol Ring", "Xyzzy", "Xyzzy", "Xyzzy"]);
            expect(steps()).toEqual(['Add "Sol Ring"']);
        });

        it("takes away the cards that stood for them while a community's pictures were looked for", async () => {
            catalogue(["Opt", "Shock"]);
            expect((await run("Sol Ring\n2 Opt\nShock\nDuress", "mpc")).back).toEqual(["Opt", "Opt", "Shock"]);
            expect(await names()).toEqual(["Sol Ring", "Duress"]);
            expect(await db.cards.count()).toBe(4);
            expect(steps()).toEqual(["Add 2 cards"]);
            await history().undo();
            expect(await db.cards.count()).toBe(0);
            await history().redo();
            expect(await names()).toEqual(["Sol Ring", "Duress"]);
        });

        it("leaves no step when there is no card", async () => {
            catalogue(["Opt", "Shock"]);
            await run("Opt\nShock", "mpc");
            expect(await db.cards.count()).toBe(0);
            expect([history().undoStack, history().redoStack]).toEqual([[], []]);
        });

        it("says so on the cards where nobody takes the lines back", async () => {
            catalogue(["Opt"]);
            await ImportOrchestrator.process(entries("Opt"));
            expect(await fronts()).toMatchObject([{ name: "Opt", lookupError: "Could not reach Scryfall. Check your connection." }]);
        });
    });

    it("cards added by themselves are a step each", async () => {
        const card = { name: "Opt", isUserUpload: false, projectId: "p" };
        await undoableAddCards([card]);
        await undoableAddCards([card]);
        expect(steps()).toEqual(['Add "Opt"', 'Add "Opt"']);
        const step = newImportStep();
        await undoableAddCards([card], { step });
        await undoableAddCards([card, card], { step });
        expect(steps()).toEqual(['Add "Opt"', 'Add "Opt"', "Add 3 cards"]);
    });
});
