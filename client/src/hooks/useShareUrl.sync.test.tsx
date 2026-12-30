/**
 * A share link opened again: the project it made is opened, not copied, as
 * long as nothing was changed in it here. Real database, real import; only
 * the server's and the catalogue's answers are made up.
 */
import "fake-indexeddb/auto";
import { renderHook, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardInfo, CardOption, ScryfallCard } from "../../../shared/types";

vi.mock("@/data/scryfall", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/data/scryfall")>()),
    resolveCards: vi.fn(), fetchCardsMetadata: vi.fn(), getCardBySetAndNumber: vi.fn(),
}));

import { db } from "@/db";
import { fetchCardsMetadata, resolveCards, type ResolveCardsOptions } from "@/data/scryfall";
import { rebalanceCardOrders } from "@/helpers/dbUtils";
import { ImportOrchestrator } from "@/helpers/ImportOrchestrator";
import { serializeCards, type ShareData } from "@/helpers/shareHelper";
import { useProjectStore, flushPendingSettingsSave, openingStartProject } from "@/store/projectStore";
import { setServerStatusForTests } from "@/store/serverStatus";
import { useSettingsStore } from "@/store/settings";
import { useToastStore } from "@/store/toast";
import { useShareUrl } from "./useShareUrl";

const COMMUNITY = "1AbCdEfGhIjKlMnOpQrStUvWxYz012345";
const picture = (set: string) => `https://cards.scryfall.io/png/front/a/b/${set}.png`;
const soon = { timeout: 8000 };

const card = (uuid: string, order: number, more: Partial<CardOption>): CardOption => ({ uuid, name: uuid, order, isUserUpload: false, projectId: "theirs", game: "mtg", source: "mpc", imageId: COMMUNITY, ...more });
const behind = (front: string, order: number, more: Partial<CardOption>): CardOption => card(`${front}-back`, order, { name: "Some back", source: "cardback", linkedFrontId: front, ...more });
const linkOf = (cards: CardOption[], st: ShareData["st"] = { c: 4, r: 2, sb: "name" }): ShareData => {
    const { shareCards, dfc, skipped } = serializeCards(cards);
    return JSON.parse(JSON.stringify({ v: 1, c: shareCards, dfc, st, skipped })) as ShareData;
};

let link: ShareData;
/** Open the link as a page that has just been loaded does. */
async function open(): Promise<string[]> {
    useToastStore.setState({ toasts: [] });
    useProjectStore.setState({ currentProjectId: null });
    window.history.replaceState({}, "", "/?share=abcdefgh");
    const { result, unmount } = renderHook(() => useShareUrl());
    await waitFor(() => expect(result.current.isLoading).toBe(true), soon);
    await waitFor(() => expect(result.current.isLoading).toBe(false), soon);
    unmount();
    // What opening a project does a moment later
    await rebalanceCardOrders(useProjectStore.getState().currentProjectId!);
    await flushPendingSettingsSave();
    return useToastStore.getState().toasts.map((toast) => toast.message);
}
const projects = () => db.projects.count();
const fronts = async () => (await db.cards.where("projectId").equals(useProjectStore.getState().currentProjectId!).toArray()).filter((c) => !c.linkedFrontId).sort((a, b) => a.order - b.order);

describe("opening a share link again", () => {
    beforeEach(async () => {
        await flushPendingSettingsSave();
        // The project of the test before is not open any more: its going would be told a second later, in this test
        useProjectStore.setState({ currentProjectId: null });
        localStorage.clear();
        for (const table of [db.cards, db.images, db.projects, db.cardbacks, db.userPreferences]) await table.clear();
        await db.userPreferences.put({ id: "default", settings: {}, favoriteCardbacks: [] });
        useSettingsStore.setState({ activeTcg: "mtg", defaultCardbackId: "cardback_builtin_mtg", sortBy: "manual" });
        setServerStatusForTests("available");
        vi.mocked(fetchCardsMetadata).mockReset().mockResolvedValue(new Map());
        vi.mocked(resolveCards).mockReset().mockImplementation(async (infos: CardInfo[], options: ResolveCardsOptions) => {
            for (const info of infos) await options.onCard({ name: info.name, set: info.set, number: info.number, imageUrls: [picture(info.set!)] } as ScryfallCard, info);
        });
        vi.mocked(fetch).mockReset().mockImplementation(async (url) => (String(url).includes("/api/share/")
            ? new Response(JSON.stringify({ data: link }), { status: 200, headers: { "Content-Type": "application/json" } })
            : new Response(null, { status: 404 })));
    });
    afterEach(async () => {
        await flushPendingSettingsSave();
        window.history.replaceState({}, "", "/");
    });

    const ownUpload = card("mine", 20, { name: "My card", game: "own-game", source: "upload-library", imageId: "ab".repeat(32), isUserUpload: true });
    const cases: [string, () => CardOption[]][] = [
        ["everything in it can be had here", () => [card("a", 10, { linkedBackId: "a-back" }), behind("a", 10, { imageId: "cardback_builtin_blank" })]],
        ["a back is a card back of the sender's own library", () => [card("a", 10, { linkedBackId: "a-back" }), behind("a", 10, { imageId: "cardback_0123456789abcdef", usesDefaultCardback: true })]],
        ["a card of the sender's own pictures was left out", () => [card("a", 10, {}), ownUpload, card("b", 30, { imageId: COMMUNITY.replace("1", "2") })]],
        ["a back is one of the sender's own pictures", () => [card("a", 10, { linkedBackId: "a-back" }), behind("a", 10, { imageId: "cd".repeat(32), isUserUpload: true, source: "upload-library" })]],
        ["the copies of a card have categories of their own", () => [
            card("a", 10, { name: "Sol Ring", source: "scryfall", imageId: picture("eee"), set: "eee", number: "1", category: "Ramp" }),
            card("b", 20, { name: "Sol Ring", source: "scryfall", imageId: picture("eee"), set: "eee", number: "1" }),
        ]],
    ];
    it.each(cases)("opens the project it made, once and again, when %s", async (_what, cards) => {
        link = linkOf(cards());
        expect((await open()).join()).toContain("Imported");
        const made = useProjectStore.getState().currentProjectId;
        const before = await db.cards.toArray();
        for (let again = 0; again < 2; again++) {
            expect(await open()).toEqual([expect.stringContaining("Opened existing project")]);
            expect(useProjectStore.getState().currentProjectId).toBe(made);
            expect(await projects()).toBe(1);
        }
        expect(await db.cards.toArray()).toEqual(before);

        // A change made here is kept: the link then makes another project
        await db.cards.update((await fronts())[0].uuid, { category: "Changed here" });
        expect((await open()).join()).toContain("Imported");
        expect(await projects()).toBe(2);
        expect((await db.cards.where("projectId").equals(made!).toArray()).some((c) => c.category === "Changed here")).toBe(true);
        expect(await open()).toEqual([expect.stringContaining("Opened existing project")]);
        expect(await projects()).toBe(2);
    }, 40_000);

    it("puts the cards in the project it makes, also when the app is still opening the one it starts with", async () => {
        link = linkOf([card("a", 10, { source: "scryfall", imageId: picture("eee"), set: "eee", number: "1" })]);
        await db.projects.add({ id: "start", name: "My Project", createdAt: 1, lastOpenedAt: 1, cardCount: 0, settings: {} });
        useProjectStore.setState({ currentProjectId: null });
        window.history.replaceState({}, "", "/?share=abcdefgh");
        openingStartProject((async () => {
            await new Promise((resolve) => setTimeout(resolve, 300));
            await useProjectStore.getState().switchProject("start");
        })());
        const { result, unmount } = renderHook(() => useShareUrl());
        await waitFor(() => expect(result.current.isLoading).toBe(true), soon);
        await waitFor(() => expect(result.current.isLoading).toBe(false), soon);
        unmount();
        await new Promise((resolve) => setTimeout(resolve, 500));
        const made = (await db.projects.toArray()).find((project) => project.shareId === "abcdefgh")!;
        expect(useProjectStore.getState().currentProjectId).toBe(made.id);
        expect((await db.cards.toArray()).map((c) => c.projectId)).toEqual([made.id, made.id]);
    }, 40_000);

    it("brings the project up to date when the link says something else, also when it could not all be had here", async () => {
        link = linkOf([card("a", 10, { linkedBackId: "a-back" }), behind("a", 10, { imageId: "cardback_0123456789abcdef" })]);
        await open();
        link = linkOf([card("a", 10, { linkedBackId: "a-back" }), behind("a", 10, { imageId: "cardback_0123456789abcdef" }), card("b", 20, { imageId: COMMUNITY.replace("1", "2") })]);
        expect((await open()).join()).toContain("Updated");
        expect([await projects(), (await fronts()).length]).toEqual([1, 2]);
        expect((await open()).join()).toContain("Opened existing project");
        // And a changed setting is a change made here too
        useSettingsStore.getState().setColumns(7);
        await flushPendingSettingsSave();
        await open();
        expect(await projects()).toBe(2);
    }, 40_000);

    // -----------------------------------------------------------------------
    // Nothing of the person's is ever lost to a link that is opened again
    // -----------------------------------------------------------------------

    const OUTAGE = "Could not reach Scryfall. Check your connection.";
    const NOT_FOUND = "Card not found at Scryfall.";
    const solo = (set: string, order: number, more: Partial<CardOption> = {}) => card(set, order, { name: `Solo ${set}`, source: "scryfall", imageId: picture(set), set, number: "1", ...more });
    /** What the catalogue says of each set: a message when there is no card */
    let answers: Record<string, string | undefined> = {};
    const answerBySet = async (infos: CardInfo[], options: ResolveCardsOptions) => {
        for (const info of infos) {
            const message = answers[info.set!];
            if (message) await options.onError(info, message);
            else await options.onCard({ name: info.name, set: info.set, number: info.number, imageUrls: [picture(info.set!)] } as ScryfallCard, info);
        }
    };
    const down = () => vi.mocked(resolveCards).mockImplementation(async (infos, options) => { for (const info of infos) await options.onError(info, OUTAGE); });
    const current = () => useProjectStore.getState().currentProjectId!;
    const everything = async () => ({ cards: (await db.cards.toArray()).sort((a, b) => a.uuid.localeCompare(b.uuid)), projects: (await db.projects.toArray()).map(({ lastOpenedAt: _opened, ...project }) => project).sort((a, b) => a.id.localeCompare(b.id)) });
    const addOwn = async (projectId = current(), uuid = "own-picture") => {
        const own: CardOption = { uuid, name: "My own picture", order: 99, isUserUpload: true, projectId, game: "mtg", source: "upload-library", imageId: "ab".repeat(32) };
        await db.cards.add(own);
        // (the places are put in order when a project is opened)
        await rebalanceCardOrders(projectId);
        return own;
    };
    beforeEach(() => {
        answers = {};
        vi.mocked(resolveCards).mockImplementation(answerBySet);
    });

    describe("the default card back of the project it makes", () => {
        const back = (front: string, order: number, imageId: string, more: Partial<CardOption> = {}) => behind(front, order, { imageId, ...more });
        const backs = async () => Object.fromEntries((await db.cards.toArray()).filter((c) => c.linkedFrontId).map((c) => [c.order, [c.imageId, c.usesDefaultCardback ?? "does not say"]]));

        it("is the one most of its cards have, and those follow it; a back that is another one is a choice", async () => {
            link = linkOf([
                solo("aaa", 10, { linkedBackId: "aaa-back" }), back("aaa", 10, "cardback_builtin_deckcut", { usesDefaultCardback: true }),
                solo("bbb", 20, { linkedBackId: "bbb-back" }), back("bbb", 20, "cardback_builtin_deckcut", { usesDefaultCardback: true }),
                card("ccc", 30, { linkedBackId: "ccc-back" }), back("ccc", 30, "cardback_builtin_deckcut", { usesDefaultCardback: true }),
                solo("ddd", 40, { linkedBackId: "ddd-back" }), back("ddd", 40, "cardback_builtin_blank"),
            ]);
            await open();
            expect(useSettingsStore.getState().defaultCardbackId).toBe("cardback_builtin_deckcut");
            expect(await backs()).toEqual({
                10: ["cardback_builtin_deckcut", true], 20: ["cardback_builtin_deckcut", true], 30: ["cardback_builtin_deckcut", true], 40: ["cardback_builtin_blank", false],
            });
            // The link's hash is what it was: a default card back is not part of what a link says
            expect(await open()).toEqual([expect.stringContaining("Opened existing project")]);
        }, 40_000);

        it("is one of the community's by its name and with its bleed, also behind a card whose own back cannot be had here", async () => {
            const community = `cardback_mpc_${COMMUNITY}`;
            const nice = { name: "Nice back", usesDefaultCardback: true };
            link = linkOf([
                solo("aaa", 10, { linkedBackId: "aaa-back" }), back("aaa", 10, "cardback_0123456789abcdef"),
                solo("bbb", 20, { linkedBackId: "bbb-back" }), back("bbb", 20, community, nice),
                card("ccc", 30, { linkedBackId: "ccc-back" }), back("ccc", 30, community, nice),
            ]);
            await open();
            expect(useSettingsStore.getState().defaultCardbackId).toBe(community);
            const made = (await db.cards.toArray()).filter((c) => c.linkedFrontId).sort((a, b) => a.order - b.order);
            expect(made.map((c) => [c.imageId, c.name, c.hasBuiltInBleed, c.usesDefaultCardback])).toEqual(Array(3).fill([community, "Nice back", true, true]));
        }, 40_000);

        it("stays the person's own when the link shows none, or one of the sender's own library", async () => {
            link = linkOf([
                solo("aaa", 10, { linkedBackId: "aaa-back" }), back("aaa", 10, "cardback_0123456789abcdef", { usesDefaultCardback: true }),
                solo("bbb", 20, { linkedBackId: "bbb-back" }), back("bbb", 20, "cardback_0123456789abcdef", { usesDefaultCardback: true }),
            ]);
            await open();
            expect(useSettingsStore.getState().defaultCardbackId).toBe("cardback_builtin_deckcut");
            expect(await backs()).toEqual({ 10: ["cardback_builtin_deckcut", true], 20: ["cardback_builtin_deckcut", true] });
        }, 40_000);

        describe("when most of its cards have a built-in one without a file", () => {
            const rose = "cardback_builtin_mtg", deckcut = "cardback_builtin_deckcut";
            beforeEach(() => {
                link = linkOf([
                    solo("aaa", 10, { linkedBackId: "aaa-back" }), back("aaa", 10, rose, { usesDefaultCardback: true }),
                    solo("bbb", 20, { linkedBackId: "bbb-back" }), back("bbb", 20, rose, { usesDefaultCardback: true }),
                ]);
            });

            it("is the Deckcut one where the picture is not stored, and the link opens the same project again", async () => {
                await open();
                expect(useSettingsStore.getState().defaultCardbackId).toBe(deckcut);
                expect(await backs()).toEqual({ 10: [deckcut, true], 20: [deckcut, true] });
                expect(await open()).toEqual([expect.stringContaining("Opened existing project")]);
                expect(await projects()).toBe(1);
            }, 40_000);

            it("is that one where the picture is stored", async () => {
                await db.cardbacks.put({ id: rose, originalBlob: new Blob(["rose"]), hasBuiltInBleed: false, source: "cardback" });
                await open();
                expect(useSettingsStore.getState().defaultCardbackId).toBe(rose);
                expect(await backs()).toEqual({ 10: [rose, true], 20: [rose, true] });
            }, 40_000);
        });
    });

    describe("when a card of it does not exist", () => {
        beforeEach(() => {
            answers = { zzz: NOT_FOUND };
            link = linkOf([solo("aaa", 10), solo("bbb", 20), solo("zzz", 30)]);
        });

        it("the import is complete all the same, and a picture of the person's own added since is still there", async () => {
            await open();
            expect((await db.projects.get(current()))?.linkImport).toBeUndefined();
            const own = await addOwn();
            const before = await db.cards.toArray();
            for (let again = 0; again < 2; again++) {
                expect(await open()).toEqual([expect.stringContaining("Opened existing project")]);
                expect(await projects()).toBe(1);
                expect((await db.cards.toArray()).map((c) => ({ ...c, order: 0 }))).toEqual(before.map((c) => ({ ...c, order: 0 })));
            }
            expect(await db.cards.get(own.uuid)).toMatchObject({ imageId: own.imageId, name: own.name });
        }, 40_000);

        it("the catalogue being down when the link is opened again changes nothing", async () => {
            await open();
            const before = await everything();
            down();
            expect(await open()).toEqual([expect.stringContaining("Opened existing project")]);
            expect(await everything()).toEqual(before);
            expect(resolveCards).toHaveBeenCalledTimes(1);
        }, 40_000);
    });

    describe("when the catalogue could not be asked for some of it", () => {
        beforeEach(() => {
            link = linkOf([solo("aaa", 10), solo("bbb", 20), solo("ccc", 30)]);
        });

        it("what is missing is added in its place the next time, and nothing else is touched", async () => {
            answers = { bbb: OUTAGE, ccc: OUTAGE };
            expect((await open()).join()).toContain("2 cards could not be fetched. Open the link again to add them.");
            const own = await addOwn();
            const [aaa] = await fronts();
            await db.cards.update(aaa.uuid, { category: "Mine", existingBleedMm: 2, bleedMode: "existing" });
            const kept = await db.cards.get(aaa.uuid);

            // Still down: nothing changes, no second card for the same one
            down();
            const before = await db.cards.toArray();
            expect((await open()).join()).toContain("2 cards could not be fetched");
            expect(await db.cards.toArray()).toEqual(before);

            answers = { bbb: OUTAGE };
            vi.mocked(resolveCards).mockClear().mockImplementation(answerBySet);
            expect((await open()).join()).toContain("1 card could not be fetched. Open the link again to add it.");
            answers = {};
            expect((await open()).join()).toContain("Added what was missing");
            // Only what was missing was asked for
            expect(vi.mocked(resolveCards).mock.calls.map(([infos]) => infos.map((info) => info.set))).toEqual([["bbb", "ccc"], ["bbb"]]);
            expect(await projects()).toBe(1);
            expect((await fronts()).map((c) => [c.name, c.imageId, c.lookupError])).toEqual([
                ["Solo aaa", picture("aaa"), undefined], ["Solo bbb", picture("bbb"), undefined], ["Solo ccc", picture("ccc"), undefined], [own.name, own.imageId, undefined],
            ]);
            expect(await db.cards.get(aaa.uuid)).toEqual(kept);
        }, 40_000);

        it("a card that waits and was given a picture, changed or removed is not brought in over that", async () => {
            answers = { aaa: OUTAGE, bbb: OUTAGE, ccc: OUTAGE };
            await open();
            const [first, second, third] = await fronts();
            await db.cards.update(first.uuid, { imageId: picture("chosen"), name: "Chosen instead", lookupError: undefined });
            await db.cards.delete(second.uuid);
            await db.cards.update(third.uuid, { category: "Mine" });
            const before = await db.cards.toArray();
            answers = {};
            await open();
            expect((await db.cards.toArray()).map((c) => ({ ...c, order: 0 }))).toEqual(before.map((c) => ({ ...c, order: 0 })));
            expect(await projects()).toBe(1);
        }, 40_000);

        it("an import that fails altogether is made the next time, in the same project", async () => {
            vi.mocked(resolveCards).mockRejectedValueOnce(new Error("offline"));
            await open();
            expect((await open()).join()).toContain("Added what was missing");
            expect([await projects(), (await fronts()).map((c) => c.imageId)]).toEqual([1, [picture("aaa"), picture("bbb"), picture("ccc")]]);
            expect(await open()).toEqual([expect.stringContaining("Opened existing project")]);
        }, 40_000);
    });

    describe("when the sender has changed it", () => {
        const first = () => linkOf([solo("aaa", 10), solo("bbb", 20)]);
        const second = () => linkOf([solo("ccc", 10), solo("bbb", 20), solo("ddd", 30)]);
        beforeEach(async () => {
            link = first();
            await open();
            await useProjectStore.getState().renameProject(current(), "Name of mine");
            link = second();
        });

        it("a project that was not touched is brought up to date: one project, its name kept", async () => {
            // (the app has prepared the pictures since)
            await db.cards.filter((c) => !c.linkedFrontId).modify({ hasBuiltInBleed: false });
            expect((await open()).join()).toContain('Updated "Name of mine"');
            expect((await db.projects.toArray()).map((project) => [project.name, project.shareId, project.linkImport])).toEqual([["Name of mine", "abcdefgh", undefined]]);
            expect((await fronts()).map((c) => c.name)).toEqual(["Solo ccc", "Solo bbb", "Solo ddd"]);
            expect(await db.cards.where("projectId").notEqual(current()).count()).toBe(0);
            expect(await open()).toEqual([expect.stringContaining("Opened existing project")]);
        }, 40_000);

        const changes: [string, () => Promise<unknown>][] = [
            ["a picture of the person's own", () => addOwn()],
            ["a picture said to have no bleed", async () => db.cards.update((await fronts())[0].uuid, { hasBuiltInBleed: false, autoBleed: false })],
            ["a card's own bleed", async () => db.cards.update((await fronts())[0].uuid, { bleedMode: "existing", existingBleedMm: 2 })],
            ["a back", async () => db.cards.update((await fronts())[0].linkedBackId!, { imageId: "cardback_builtin_blank", name: "Blank" })],
            ["a card removed", async () => db.cards.delete((await fronts())[1].uuid)],
            ["the order", async () => db.cards.update((await fronts())[0].uuid, { order: 25 })],
            ["a setting a link does not carry", async () => { useSettingsStore.setState({ pdfImageQuality: "lossless" }); await flushPendingSettingsSave(); }],
        ];
        it.each(changes)("a project with a change here is left exactly as it is, and the new version is another project: %s", async (_what, change) => {
            await change();
            await rebalanceCardOrders(current());
            const mine = current();
            const before = { cards: await db.cards.where("projectId").equals(mine).toArray(), settings: (await db.projects.get(mine))!.settings };
            await open();
            expect(current()).not.toBe(mine);
            expect((await fronts()).map((c) => c.name)).toEqual(["Solo ccc", "Solo bbb", "Solo ddd"]);
            expect({ cards: await db.cards.where("projectId").equals(mine).toArray(), settings: (await db.projects.get(mine))!.settings }).toEqual(before);
            expect(await projects()).toBe(2);
        }, 40_000);

        it.each([
            ["the catalogue is down", async () => down()],
            ["a part of it cannot be fetched", async () => { answers = { ddd: OUTAGE }; }],
            ["it is cancelled halfway", async () => {
                vi.mocked(resolveCards).mockImplementation(async (infos, options) => {
                    await answerBySet(infos.slice(0, 1), options);
                    ImportOrchestrator.cancelActiveStreams();
                });
            }],
            ["the project it is coming into is deleted", async () => {
                vi.mocked(resolveCards).mockImplementation(async (infos, options) => {
                    await answerBySet(infos.slice(0, 1), options);
                    await useProjectStore.getState().deleteProject(current());
                    await answerBySet(infos.slice(1), options);
                });
            }],
            ["the import fails", async () => { vi.mocked(resolveCards).mockRejectedValue(new Error("broken")); }],
        ] as [string, () => Promise<void>][])("and when %s, the project is exactly as it was, and open", async (_what, trouble) => {
            const before = await everything();
            const mine = current();
            await trouble();
            expect((await open()).join()).toContain('The new version of "Name of mine" could not be fetched. The project is as it was.');
            expect(await everything()).toEqual(before);
            expect(current()).toBe(mine);
            // And the next time it works
            answers = {};
            vi.mocked(resolveCards).mockImplementation(answerBySet);
            expect((await open()).join()).toContain("Updated");
            expect(await projects()).toBe(1);
        }, 40_000);
    });

    describe("in the middle of its import", () => {
        /** The first card arrives, the rest is held back */
        function held() {
            let release!: () => void;
            const released = new Promise<void>((resolve) => { release = resolve; });
            vi.mocked(resolveCards).mockImplementationOnce(async (infos, options) => {
                await answerBySet(infos.slice(0, 1), options);
                await released;
                await answerBySet(infos.slice(1), options);
            });
            return release;
        }
        const begin = async (cards: number) => {
            useProjectStore.setState({ currentProjectId: null });
            window.history.replaceState({}, "", "/?share=abcdefgh");
            const hook = renderHook(() => useShareUrl());
            await waitFor(async () => expect((await db.cards.toArray()).filter((c) => !c.linkedFrontId)).toHaveLength(cards), soon);
            return hook;
        };
        const ended = (hook: Awaited<ReturnType<typeof begin>>) => waitFor(() => expect(hook.result.current.isLoading).toBe(false), soon);

        it.each([
            ["a card renamed", async () => db.cards.update((await fronts())[0].uuid, { name: "Renamed" })],
            ["a picture of the person's own", async () => addOwn()],
            ["a setting", async () => useSettingsStore.getState().setColumns(7)],
        ] as [string, () => Promise<unknown>][])("a change is the person's: %s", async (_what, change) => {
            link = linkOf([solo("aaa", 10), solo("bbb", 20)]);
            const release = held();
            const hook = await begin(1);
            await change();
            release();
            await ended(hook);
            hook.unmount();
            const mine = current();
            const before = await db.cards.where("projectId").equals(mine).toArray();
            link = linkOf([solo("ccc", 10)]);
            await open();
            expect(current()).not.toBe(mine);
            expect(await db.cards.where("projectId").equals(mine).toArray()).toEqual(before);
        }, 40_000);

        it("what the app itself does meanwhile is not one: the project is still brought up to date", async () => {
            link = linkOf([solo("aaa", 10), solo("bbb", 30)]);
            const release = held();
            const hook = await begin(1);
            await rebalanceCardOrders(current());
            await db.cards.update((await fronts())[0].uuid, { token_parts: [], needs_token: false, hasBuiltInBleed: false });
            release();
            await ended(hook);
            hook.unmount();
            link = linkOf([solo("ccc", 10)]);
            expect((await open()).join()).toContain("Updated");
            expect(await projects()).toBe(1);
        }, 40_000);

        it("a page loaded again goes on where the other was: one project, every card once", async () => {
            const community = COMMUNITY.replace("1", "7");
            link = linkOf([solo("aaa", 10), solo("bbb", 20), card("late", 30, { imageId: community })]);
            // The community picture is still a card that waits, and so is the second card
            held();
            vi.mocked(fetchCardsMetadata).mockReturnValueOnce(new Promise(() => { }));
            (await begin(2)).unmount();
            const [first] = await fronts();
            expect((await db.projects.toArray()).map((project) => [project.shareId, project.linkImport?.done])).toEqual([["abcdefgh", { 0: first.uuid }]]);
            // The page puts the places of the cards it finds in order: the one still to come has to find its own
            await rebalanceCardOrders(current());
            expect((await fronts()).map((c) => c.order)).toEqual([10, 20]);

            expect((await open()).join()).toContain("Added what was missing");
            expect(await projects()).toBe(1);
            expect((await fronts()).map((c) => [c.name, c.imageId])).toEqual([["Solo aaa", picture("aaa")], ["Solo bbb", picture("bbb")], ["late", community]]);
            expect((await fronts())[0].uuid).toBe(first.uuid);
            expect((await fronts()).every((c) => c.linkedBackId)).toBe(true);
            expect(await open()).toEqual([expect.stringContaining("Opened existing project")]);
            expect(await projects()).toBe(1);
        }, 40_000);

        it("the app started without the link in the middle of an update opens the project as it was", async () => {
            link = linkOf([solo("aaa", 10)]);
            await open();
            const before = await everything();
            const mine = current();
            link = linkOf([solo("bbb", 10), solo("ccc", 20)]);
            held();
            (await begin(2)).unmount();
            expect(current()).not.toBe(mine);

            // As the app does it: the project it was left on is opened once everything is on the page
            const left = current();
            useProjectStore.setState({ currentProjectId: null });
            window.history.replaceState({}, "", "/");
            const { unmount } = renderHook(() => {
                useShareUrl();
                useEffect(() => openingStartProject(useProjectStore.getState().switchProject(left)), []);
            });
            await waitFor(async () => expect(await projects()).toBe(1), soon);
            unmount();
            expect(current()).toBe(mine);
            expect(await everything()).toEqual(before);
        }, 40_000);

        it("a page loaded again in the middle of an update starts it again from the project as it was", async () => {
            link = linkOf([solo("aaa", 10)]);
            await open();
            link = linkOf([solo("bbb", 10), solo("ccc", 20)]);
            held();
            (await begin(2)).unmount();
            expect(await projects()).toBe(2);
            expect((await open()).join()).toContain("Updated");
            expect([await projects(), (await fronts()).map((c) => c.name)]).toEqual([1, ["Solo bbb", "Solo ccc"]]);
            expect(await db.cards.where("projectId").notEqual(current()).count()).toBe(0);
        }, 40_000);
    });
});
