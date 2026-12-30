/**
 * A share link and the pages of the app: closed and started again, cut off in
 * the middle, two of them at once. Every page here is the app itself with all
 * of its modules new (as a page that is loaded has them) over the one database
 * they share; only its window, the server and the catalogue are made up.
 *
 * What holds whatever happens: a card a person has added or changed is still
 * there, as they left it, in a project that exists; and the project that is
 * open in a page is one that exists.
 */
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, type Project } from "@/db";
import type { CardInfo, CardOption, ScryfallCard } from "../../../shared/types";
import type { ShareData } from "@/helpers/shareHelper";
import type { ResolveCardsOptions } from "@/data/scryfall";

const OUTAGE = "Could not reach Scryfall. Check your connection.";
const soon = { timeout: 10_000, interval: 10 };
const picture = (set: string) => `https://cards.scryfall.io/png/front/a/b/${set}.png`;
const upload = "ab".repeat(32);

// ---------------------------------------------------------------------------
// The world outside the pages
// ---------------------------------------------------------------------------

let link: ShareData;
/** Sets the catalogue cannot be asked for */
let down: Set<string>;
/** Closed: whoever asks the catalogue waits */
let gate: { opened: Promise<void>; open: () => void } | undefined;
/** Sets whose cards arrive when the test says so, whatever else is held back */
let ownTime: Map<string, Promise<void>>;
/** A list being added to a project */
let listed: Promise<unknown> | undefined;

/** A link of catalogue cards (three letters) and community pictures (one letter), in this order. */
const linkOf = (...cards: string[]): ShareData => ({
    v: 1, st: {}, dfc: [],
    c: cards.map((name, i) => (name.length === 1
        ? ["m", name.repeat(33), (i + 1) * 10, null, null, `Community ${name}`, name.repeat(33)]
        : ["s", `${name}/1`, (i + 1) * 10, null, null, `Solo ${name}`, picture(name)])),
});
const namesOf = (data: ShareData) => data.c.map((card) => card[5]);

function hold(): void {
    let open!: () => void;
    gate = { opened: new Promise<void>((resolve) => { open = resolve; }), open };
}
function release(): void {
    gate?.open();
    gate = undefined;
}
function later(set: string) {
    let arrives!: () => void;
    ownTime.set(set, new Promise<void>((resolve) => { arrives = resolve; }));
    return { arrives };
}

// ---------------------------------------------------------------------------
// The pages
// ---------------------------------------------------------------------------

interface Page {
    db: typeof db;
    useProjectStore: typeof import("@/store/projectStore").useProjectStore;
    useSettingsStore: typeof import("@/store/settings").useSettingsStore;
    undoableAddCards: typeof import("@/helpers/undoableActions").undoableAddCards;
    /** Add a list of one card, of this set, to the project that is open */
    addList(set: string): Promise<unknown>;
    /** What it has told the person */
    said: string[];
    current(): string;
    open(projectId: string): Promise<void>;
    projects(): Promise<Project[]>;
    fronts(projectId?: string): Promise<CardOption[]>;
    /** What the page does to a project a moment after it is opened */
    settle(): Promise<void>;
    saved(): Promise<unknown>;
    /** The page is gone, in the middle of whatever it was doing */
    close(): void;
}
let pages: Page[] = [];

/** Start the app in a page of its own, at the link or without it. */
async function startPage(at: "link" | "start"): Promise<Page> {
    vi.resetModules();
    let closed = false;
    /** Nothing reaches a page that is closed */
    const answer = async (set = "") => {
        await (ownTime.get(set) ?? gate?.opened);
        if (closed) await new Promise(() => { });
    };
    const real = await vi.importActual<typeof import("@/data/scryfall")>("@/data/scryfall");
    vi.doMock("@/data/scryfall", () => ({
        ...real,
        getCardBySetAndNumber: async () => null,
        fetchCardsMetadata: async () => { await answer(); return new Map(); },
        resolveCards: async (infos: CardInfo[], options: ResolveCardsOptions) => {
            for (const info of infos) {
                await answer(info.set);
                if (down.has(info.set!)) await options.onError(info, OUTAGE);
                else await options.onCard({ name: info.name, set: info.set, number: info.number, imageUrls: [picture(info.set!)] } as ScryfallCard, info);
            }
        },
    }));
    vi.doMock("@/components/common", () => ({ Loader: () => null, UpdateNotification: () => null, AboutModal: () => null }));
    vi.doMock("@/pages/ProxyBuilderPage", () => ({ default: () => null }));
    const [{ default: App }, { db: itsDb }, store, { useSettingsStore }, { useToastStore }, { setServerStatusForTests }, { undoableAddCards }, { rebalanceCardOrders }, { ImportOrchestrator }] = await Promise.all([
        import("@/App"), import("@/db"), import("@/store/projectStore"), import("@/store/settings"), import("@/store/toast"),
        import("@/store/serverStatus"), import("@/helpers/undoableActions"), import("@/helpers/dbUtils"), import("@/helpers/ImportOrchestrator"),
    ]);
    setServerStatusForTests("available");
    const { useProjectStore } = store;
    window.history.replaceState({}, "", at === "link" ? "/?share=abcdefgh" : "/");
    const said: string[] = [];
    useToastStore.subscribe(({ toasts }, before) => said.push(...toasts.filter((toast) => !before.toasts.includes(toast)).map((toast) => toast.message)));
    const view = render(<App />);
    const page: Page = {
        db: itsDb, useProjectStore, useSettingsStore, undoableAddCards, said,
        addList: (set) => ImportOrchestrator.process([{ name: `Listed ${set}`, set, number: "1", quantity: 1, isToken: false }]),
        current: () => useProjectStore.getState().currentProjectId!,
        open: (projectId: string) => act(() => useProjectStore.getState().switchProject(projectId)),
        projects: () => itsDb.projects.toArray(),
        fronts: async (projectId = useProjectStore.getState().currentProjectId!) => (await itsDb.cards.where("projectId").equals(projectId).toArray())
            .filter((card) => !card.linkedFrontId).sort((a, b) => a.order - b.order),
        settle: () => rebalanceCardOrders(useProjectStore.getState().currentProjectId!),
        saved: async () => store.flushPendingSettingsSave(),
        close: () => {
            if (closed) return;
            closed = true;
            pages = pages.filter((other) => other !== page);
            view.unmount();
            useProjectStore.setState({ currentProjectId: null });
            itsDb.close();
        },
    };
    pages.push(page);
    await waitFor(() => expect(page.current()).toBeTruthy(), soon);
    return page;
}

/** Open the link in a new page, and wait until it has said what came of it. */
async function openLink(): Promise<Page> {
    const page = await startPage("link");
    await done(page);
    return page;
}
const done = (page: Page) => waitFor(() => expect(page.said.join()).toMatch(/Imported|Opened existing|Added what|Updated|Local changes|has arrived|could not be fetched/), soon)
    .then(() => waitFor(() => expect(window.location.search).toBe(""), soon));

const own = (projectId: string, name = "Mine"): CardOption => ({
    uuid: `own-${name}-${Math.random()}`, name, order: 990, isUserUpload: true, projectId, game: "mtg", source: "upload-library", imageId: upload,
});
beforeEach(async () => {
    for (const table of [db.cards, db.images, db.projects, db.cardbacks, db.userPreferences]) await table.clear();
    localStorage.clear();
    down = new Set();
    gate = undefined;
    ownTime = new Map();
    listed = undefined;
    vi.mocked(fetch).mockReset().mockImplementation(async (url) => (String(url).includes("/api/share/")
        ? new Response(JSON.stringify({ data: link }), { status: 200, headers: { "Content-Type": "application/json" } })
        : new Response(null, { status: 404 })));
});
afterEach(() => {
    release();
    for (const page of [...pages]) page.close();
    cleanup();
    vi.doUnmock("@/data/scryfall");
    vi.doUnmock("@/components/common");
    vi.doUnmock("@/pages/ProxyBuilderPage");
    window.history.replaceState({}, "", "/");
});

describe("what the app takes away by itself", () => {
    it("is not a project whose import was not complete and that was worked on since, opened from the list another day", async () => {
        link = linkOf("aaa", "bbb");
        down = new Set(["bbb"]);
        const one = await openLink();
        const shared = one.current();
        const other = await one.useProjectStore.getState().createProject("Other");
        await one.open(other);
        one.close();

        // Another day the app starts on another project; the one of the link is opened from the list
        const two = await startPage("start");
        expect(two.current()).toBe(other);
        await two.open(shared);
        await two.settle();
        await two.db.cards.where("name").equals("Solo aaa").modify({ name: "Renamed" });
        await two.db.cards.add(own(shared));
        const before = await two.db.cards.where("projectId").equals(shared).toArray();
        two.close();

        // The sender changes the link
        down = new Set();
        link = linkOf("aaa", "bbb", "ccc");
        const three = await openLink();
        expect(three.current()).not.toBe(shared);
        expect((await three.fronts()).map((card) => card.name)).toEqual(namesOf(link));
        expect(await three.db.cards.where("projectId").equals(shared).toArray()).toEqual(before);
        expect(three.said.join()).toContain("Local changes detected");
    }, 60_000);

    it("is a project whose import was not complete, when nobody has touched it", async () => {
        link = linkOf("aaa", "bbb");
        down = new Set(["bbb"]);
        const one = await openLink();
        const shared = one.current();
        await one.settle();
        one.close();
        down = new Set();
        link = linkOf("aaa", "bbb", "ccc");
        const two = await openLink();
        expect(two.said.join()).toContain("Updated");
        expect(await two.db.projects.get(shared)).toBeUndefined();
        expect((await two.fronts()).map((card) => card.name)).toEqual(namesOf(link));
    }, 60_000);

    it("is not what an update that was cut off has left, once somebody has put a card in it", async () => {
        link = linkOf("aaa", "bbb");
        const one = await openLink();
        const other = await one.useProjectStore.getState().createProject("Other");
        one.close();

        link = linkOf("aaa", "bbb", "ccc");
        hold();
        const two = await startPage("link");
        await waitFor(async () => expect((await two.projects()).some((project) => project.linkImport?.replaces)).toBe(true), soon);
        const left = (await two.projects()).find((project) => project.linkImport?.replaces)!.id;
        await waitFor(() => expect(two.current()).toBe(left), soon);
        await two.open(other);
        two.close();
        release();

        const three = await startPage("start");
        expect(three.current()).toBe(other);
        await three.open(left);
        await three.db.cards.add(own(left));
        three.close();

        const four = await openLink();
        expect(four.said.join()).toContain("Updated");
        expect((await four.fronts()).map((card) => card.name)).toEqual(namesOf(link));
        expect((await four.fronts(left)).map((card) => card.name)).toEqual(["Mine"]);
        expect((await four.db.projects.get(left))?.linkImport).toBeUndefined();
    }, 60_000);

    it("is not what an update that was cut off has left, once somebody has given it a title, also when the link has changed again", async () => {
        link = linkOf("aaa");
        (await openLink()).close();
        link = linkOf("aaa", "bbb");
        hold();
        const two = await startPage("link");
        await waitFor(async () => expect((await db.projects.get(two.current()))?.linkImport?.replaces).toBeDefined(), soon);
        const left = two.current();
        await two.useProjectStore.getState().renameProject(left, "My own title");
        two.close();
        release();
        link = linkOf("aaa", "bbb", "ccc");
        const three = await openLink();
        expect(three.said.join()).toContain("Updated");
        expect(await db.projects.get(left)).toMatchObject({ name: "My own title" });
        expect((await three.projects()).map((project) => project.name).sort()).toEqual(["My Project", "My own title", "Solo aaa (Shared)"]);
    }, 60_000);

    it("is not the project an update is for, when that was given a title and so was the update", async () => {
        link = linkOf("aaa");
        (await openLink()).close();
        link = linkOf("aaa", "bbb");
        hold();
        const page = await startPage("link");
        await waitFor(async () => expect((await db.projects.get(page.current()))?.linkImport?.replaces).toBeDefined(), soon);
        const before = (await page.projects()).find((project) => project.shareId)!.id;
        await page.useProjectStore.getState().renameProject(before, "Title of the old one");
        await page.useProjectStore.getState().renameProject(page.current(), "Title of the new one");
        release();
        await done(page);
        expect((await page.projects()).map((project) => project.name).sort()).toEqual(["My Project", "Title of the new one", "Title of the old one"]);
        expect((await page.fronts()).map((card) => card.name)).toEqual(namesOf(link));
    }, 60_000);

    it.each([
        ["a card added", async (page: Page, projectId: string) => { await page.db.cards.add(own(projectId)); }],
        ["a card's own bleed", async (page: Page, projectId: string) => { await page.db.cards.update((await page.fronts(projectId))[0].uuid, { bleedMode: "existing", existingBleedMm: 2 }); }],
        ["the order", async (page: Page, projectId: string) => { await page.db.cards.update((await page.fronts(projectId))[0].uuid, { order: 995 }); }],
        ["a setting", async (page: Page) => { page.useSettingsStore.getState().setColumns(7); await page.saved(); }],
    ])("is not a project that is changed in another page while its update arrives: %s", async (_what, change) => {
        link = linkOf("aaa", "bbb");
        const one = await openLink();
        const mine = one.current();
        link = linkOf("ccc", "D");
        hold();
        const two = await startPage("link");
        await waitFor(async () => expect((await two.fronts()).map((card) => card.name)).toEqual(["Community D"]), soon);
        await change(one, mine);
        const before = { cards: await one.db.cards.where("projectId").equals(mine).toArray(), settings: (await one.db.projects.get(mine))!.settings };
        release();
        await done(two);
        expect(two.said.join()).toContain("Local changes detected");
        expect((await two.fronts()).map((card) => card.name)).toEqual(namesOf(link));
        expect({ cards: await two.db.cards.where("projectId").equals(mine).toArray(), settings: (await two.db.projects.get(mine))!.settings }).toEqual(before);
        expect(one.current()).toBe(mine);
    }, 60_000);
});

describe("the project that is open", () => {
    /** The link opened again after the sender has changed it, the new version held back; and the person goes back to the project as it was */
    async function backDuringUpdate() {
        link = linkOf("A");
        (await openLink()).close();
        link = linkOf("A", "B");
        hold();
        const page = await startPage("link");
        await waitFor(async () => expect((await page.fronts()).length).toBe(2), soon);
        const before = (await page.projects()).find((project) => project.shareId)!.id;
        await page.open(before);
        expect(page.current()).toBe(before);
        return { page, before };
    }

    it.each([
        ["changed nothing in it", async () => { }, ["Community A"]],
        ["changed it", async (page: Page, before: string) => { await page.db.cards.add(own(before)); }, ["Community A", "Mine"]],
        // (its card is still on its way when the update is complete)
        ["added a list to it", async (page: Page) => { listed = page.addList("qqq"); }, ["Community A", "Listed qqq"]],
    ])("stays the one before, and both are kept, when the person has gone back to it during an update and %s", async (_what, change, inIt) => {
        const { page, before } = await backDuringUpdate();
        const list = later("qqq");
        await change(page, before);
        release();
        await done(page);
        list.arrives();
        await listed;
        expect(page.said.join()).toContain('The new version of "Community A (Shared)" has arrived. It is in the list of projects');
        expect(page.current()).toBe(before);
        expect((await page.fronts()).map((card) => card.name)).toEqual(inIt);
        const [made] = (await page.projects()).filter((project) => project.shareId);
        expect((await page.fronts(made.id)).map((card) => card.name)).toEqual(namesOf(link));
    }, 60_000);

    it("gets the cards of a list that arrive when the project they were for has been replaced in another page", async () => {
        link = linkOf("aaa");
        const one = await openLink();
        const before = one.current();
        const list = later("qqq");
        const adding = one.addList("qqq");
        link = linkOf("aaa", "bbb");
        const two = await openLink();
        expect(two.said.join()).toContain("Updated");
        await waitFor(() => expect(one.current()).toBe(two.current()), soon);
        list.arrives();
        await adding;
        // (the list took its place before the other page added a card there: which of the two is first is not said)
        expect((await one.fronts()).map((card) => card.name).sort()).toEqual([...namesOf(link), "Listed qqq"].sort());
        expect(await db.cards.where("projectId").equals(before).count()).toBe(0);
    }, 60_000);

    it("is what has arrived of the new version when the one before is deleted meanwhile; the rest is added the next time", async () => {
        link = linkOf("aaa");
        const one = await openLink();
        const before = one.current();
        link = linkOf("aaa", "bbb");
        down = new Set(["bbb"]);
        hold();
        const two = await startPage("link");
        await waitFor(async () => expect((await db.projects.get(two.current()))?.linkImport?.settings).toBeDefined(), soon);
        await one.useProjectStore.getState().deleteProject(before);
        release();
        await done(two);
        expect(two.said.join()).toContain("1 card could not be fetched");
        const made = two.current();
        one.close();
        two.close();
        down = new Set();
        const three = await openLink();
        expect(three.current()).toBe(made);
        expect((await three.fronts()).map((card) => card.name)).toEqual(namesOf(link));
        expect((await db.projects.get(made))?.linkImport).toBeUndefined();
    }, 60_000);

    it("is another one when it is deleted in another page; what was added before that was noticed is in it", async () => {
        const one = await startPage("start");
        const first = one.current();
        const second = await one.useProjectStore.getState().createProject("Second");
        await one.open(second);
        const two = await startPage("start");
        expect(two.current()).toBe(second);
        await one.open(first);
        await one.useProjectStore.getState().deleteProject(second);
        const late = own(second, "Late");
        await Promise.all([
            two.db.cards.add(late),
            two.undoableAddCards([{ name: "Listed", isUserUpload: true, projectId: second, imageId: upload, source: "upload-library" }]),
        ]);
        await waitFor(() => expect(two.current()).toBe(first), soon);
        await waitFor(async () => expect((await two.fronts(first)).map((card) => card.name).sort()).toEqual(["Late", "Listed"]), soon);
        expect(await db.cards.where("projectId").equals(second).count()).toBe(0);
        expect(two.said.join()).toContain('"Second" was deleted in another window. "My Project" is open now.');
        expect(one.current()).toBe(first);
    }, 60_000);

    it("is one new project in both pages when the last one is deleted in one of them", async () => {
        const one = await startPage("start");
        const only = one.current();
        const two = await startPage("start");
        await one.useProjectStore.getState().deleteProject(only);
        await waitFor(() => expect(two.current()).not.toBe(only), soon);
        expect((await two.projects()).map((project) => project.id)).toEqual([one.current()]);
        expect(two.current()).toBe(one.current());
    }, 60_000);

    it("keeps what was chosen for it in one page when something else is chosen in another", async () => {
        const one = await startPage("start");
        const two = await startPage("start");
        expect(two.current()).toBe(one.current());
        one.useSettingsStore.getState().setColumns(6);
        await one.saved();
        two.useSettingsStore.getState().setSortBy("name");
        await two.saved();
        expect((await db.projects.get(one.current()))!.settings).toMatchObject({ columns: 6, sortBy: "name" });
    }, 60_000);

    it("does not change when the person picks one from a list that is out of date", async () => {
        const one = await startPage("start");
        const first = one.current();
        const gone = await one.useProjectStore.getState().createProject("Gone");
        const two = await startPage("start");
        await one.useProjectStore.getState().deleteProject(gone);
        await two.db.images.put({ id: "kept", refCount: 1 });
        await two.open(gone);
        expect(two.current()).toBe(first);
        expect(two.useProjectStore.getState().projects.map((project) => project.id)).toEqual([first]);
        expect(await two.db.images.count()).toBe(1);
    }, 60_000);
});

describe("the same link in two pages", () => {
    const linkProjects = async (page: Page) => (await page.projects()).filter((project) => project.name !== "My Project");

    it("adds every card once when the second opens it while the first is importing", async () => {
        link = { ...linkOf("aaa", "bbb", "C", "ddd", "E"), st: { c: 5, r: 2 } };
        down = new Set(["ddd"]);
        hold();
        const one = await startPage("link");
        await waitFor(async () => expect((await one.fronts()).length).toBe(2), soon);
        const two = await startPage("link");
        await waitFor(() => expect(two.current()).toBe(one.current()), soon);
        await new Promise((resolve) => setTimeout(resolve, 200));
        // One card that waits for each community picture, whoever is at it
        expect((await two.fronts()).map((card) => card.name)).toEqual(["Community C", "Community E"]);
        release();
        await Promise.all([done(one), done(two)]);
        expect((await two.fronts()).map((card) => [card.name, !!card.imageId])).toEqual([["Solo aaa", true], ["Solo bbb", true], ["Community C", true], ["Solo ddd", false], ["Community E", true]]);
        // (a card that has not come has no back)
        expect((await two.db.cards.toArray()).length).toBe(9);
        const [made, ...more] = await linkProjects(two);
        expect(more).toEqual([]);
        // Both show the link's settings, and neither has written the ones from before over them
        expect([one, two].map((page) => page.useSettingsStore.getState().columns)).toEqual([5, 5]);
        await Promise.all([one.saved(), two.saved()]);
        expect((await two.db.projects.get(made.id))!.settings).toMatchObject({ columns: 5, rows: 2 });

        // Nobody has touched it: it is complete, and up to date, like one that was made in one page
        down = new Set();
        one.close();
        two.close();
        const three = await openLink();
        expect(three.said.join()).toContain("Added what was missing");
        expect((await three.fronts()).map((card) => [card.name, !!card.imageId])).toEqual(namesOf(link).map((name) => [name, true]));
        three.close();
        link = linkOf("aaa");
        const four = await openLink();
        expect(four.said.join()).toContain("Updated");
        expect((await linkProjects(four)).length).toBe(1);
    }, 60_000);

    it("makes one project when both open it in the same moment", async () => {
        link = linkOf("aaa", "B");
        (await startPage("start")).close();
        // The two ask the server, and are answered together
        let answer!: () => void;
        const answered = new Promise<void>((resolve) => { answer = resolve; });
        const server = vi.mocked(fetch).getMockImplementation()!;
        vi.mocked(fetch).mockImplementation(async (...asked) => { if (String(asked[0]).includes("/api/share/")) await answered; return server(...asked); });
        const one = await startPage("link");
        const two = await startPage("link");
        await new Promise((resolve) => setTimeout(resolve, 200));
        answer();
        await Promise.all([done(one), done(two)]);
        expect((await linkProjects(two)).length).toBe(1);
        expect((await two.fronts()).map((card) => card.name)).toEqual(namesOf(link));
        expect(one.current()).toBe(two.current());
    }, 60_000);

    it("brings a project up to date once", async () => {
        link = linkOf("aaa");
        (await openLink()).close();
        link = linkOf("aaa", "bbb", "C");
        hold();
        const one = await startPage("link");
        await waitFor(async () => expect((await one.fronts()).length).toBe(1), soon);
        const two = await startPage("link");
        await waitFor(() => expect(two.current()).toBe(one.current()), soon);
        await new Promise((resolve) => setTimeout(resolve, 200));
        release();
        await Promise.all([done(one), done(two)]);
        expect([one.said.join(), two.said.join()]).toEqual([expect.stringContaining("Updated"), expect.stringContaining("Updated")]);
        const [made, ...more] = await linkProjects(two);
        expect([more, (await two.fronts(made.id)).map((card) => card.name)]).toEqual([[], namesOf(link)]);
        expect([one.current(), two.current()]).toEqual([made.id, made.id]);
    }, 60_000);

    it("leaves an update alone that another page is at when the app is started a second time", async () => {
        // What the browser keeps of the pages' locks
        const held: { name: string }[] = [];
        const locks = {
            query: async () => ({ held: [...held] }),
            request: async (name: string, _how: unknown, work: () => Promise<unknown>) => {
                const lock = { name };
                held.push(lock);
                try { return await work(); } finally { held.splice(held.indexOf(lock), 1); }
            },
        };
        Object.defineProperty(window.navigator, "locks", { configurable: true, value: locks });
        try {
            link = linkOf("aaa");
            (await openLink()).close();
            link = linkOf("aaa", "bbb");
            hold();
            const one = await startPage("link");
            await waitFor(() => expect(held).toHaveLength(1), soon);
            const update = one.current();
            const two = await startPage("start");
            expect(two.current()).toBe(update);
            await new Promise((resolve) => setTimeout(resolve, 200));
            expect(await two.db.projects.get(update)).toBeDefined();
            release();
            await done(one);
            expect(one.said.join()).toContain("Updated");
            expect([one.current(), two.current()]).toEqual([update, update]);
        } finally {
            Reflect.deleteProperty(window.navigator, "locks");
        }
    }, 60_000);
});

describe("an import that was cut off before the project had the link's settings", () => {
    it.each([
        ["gives them the next time", async () => { }, 5],
        ["leaves the ones the person has chosen since", async (page: Page) => { page.useSettingsStore.getState().setColumns(7); await page.saved(); }, 7],
    ])("%s", async (_what, meanwhile, columns) => {
        link = { ...linkOf("aaa", "bbb"), st: { c: 5, r: 2 } };
        const one = await startPage("start");
        const { projectForLink } = await import("@/helpers/linkImport");
        const { linkHash } = await import("@/helpers/shareSync");
        const intents = link.c.map((_card, entry) => ({ name: "", quantity: 1, isToken: false, entry, order: entry }));
        const made = (await projectForLink("abcdefgh", "Cut off", { link: await linkHash(link), intents, applySettings: () => { } }))!;
        await one.open(made);
        await meanwhile(one);
        one.close();
        const two = await openLink();
        expect(two.current()).toBe(made);
        expect((await two.fronts()).map((card) => card.name)).toEqual(namesOf(link));
        expect(two.useSettingsStore.getState()).toMatchObject({ columns, rows: 2 });
        expect((await db.projects.get(made))!.settings).toMatchObject({ columns, rows: 2 });
    }, 60_000);
});

describe("a link's cards that arrive when another project is open", () => {
    it("are cards of their own project: its default card back, its order, nothing to undo in the one that is open", async () => {
        link = linkOf("aaa", "bbb");
        hold();
        const page = await startPage("link");
        await waitFor(async () => expect((await page.projects()).some((project) => project.linkImport?.settings)).toBe(true), soon);
        const made = page.current();
        const [other] = (await page.projects()).filter((project) => project.id !== made);
        await page.open(other.id);
        page.useSettingsStore.setState({ defaultCardbackId: "cardback_builtin_blank", sortBy: "name" });
        const { useUndoRedoStore } = await import("@/store/undoRedo");
        const steps = useUndoRedoStore.getState().undoStack.length;
        release();
        await done(page);
        expect((await page.fronts(made)).map((card) => card.name)).toEqual(namesOf(link));
        const ofTheLink = (await page.db.projects.get(made))!.settings as { defaultCardbackId: string };
        expect((await page.db.cards.toArray()).filter((card) => card.linkedFrontId).map((card) => card.imageId)).toEqual([ofTheLink.defaultCardbackId, ofTheLink.defaultCardbackId]);
        expect(ofTheLink.defaultCardbackId).not.toBe("cardback_builtin_blank");
        expect(page.useSettingsStore.getState().sortBy).toBe("name");
        expect(useUndoRedoStore.getState().undoStack.length).toBe(steps);
        page.close();
        // And it is as its import left it
        link = linkOf("ccc");
        expect((await openLink()).said.join()).toContain("Updated");
    }, 60_000);
});

describe("a page started over a project whose card back has no file", () => {
    const rose = "cardback_builtin_mtg", deckcut = "cardback_builtin_deckcut";
    it.each([["is stored", true, rose], ["is not stored", false, deckcut]])("opens it with the card back it prints when the picture %s", async (_what, isStored, shown) => {
        if (isStored) await db.cardbacks.put({ id: rose, originalBlob: new Blob(["rose"]), hasBuiltInBleed: false, source: "cardback" });
        const settings = { defaultCardbackId: rose };
        await db.projects.add({ id: "p", name: "Before", createdAt: 1, lastOpenedAt: 1, cardCount: 1, settings });
        await db.userPreferences.add({ id: "default", settings, favoriteCardbacks: [], lastProjectId: "p" });
        await db.cards.add({ uuid: "k", name: "Rose", order: 10, isUserUpload: false, projectId: "p", source: "cardback", hasBuiltInBleed: false, linkedFrontId: "f", imageId: rose, usesDefaultCardback: true });
        const page = await startPage("start");
        expect(page.current()).toBe("p");
        expect(page.useSettingsStore.getState().defaultCardbackId).toBe(shown);
        expect(await page.db.cards.get("k")).toMatchObject({ imageId: shown, hasBuiltInBleed: !isStored, usesDefaultCardback: true });
        // The user's defaults, which "Reset to My Defaults" takes from memory
        const { useUserPreferencesStore } = await import("@/store/userPreferences");
        expect(useUserPreferencesStore.getState().preferences?.settings).toMatchObject({ defaultCardbackId: shown });
    });
});

describe("whatever happens to a link's projects, in whatever order", () => {
    /** Numbers that look like chance, the same for the same seed */
    const chance = (seed: number) => () => {
        seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0;
        return ((seed ^ (seed >>> 13)) >>> 0) / 2 ** 32;
    };

    async function walk(seed: number, steps: number): Promise<void> {
        const random = chance(seed + 1);
        const pick = <T,>(from: readonly T[]): T | undefined => from[Math.floor(random() * from.length)];
        const someOf = (names: string[], share: number) => names.filter(() => random() < share);
        const newLink = () => {
            const cards = someOf(["aaa", "bbb", "ccc", "ddd", "A", "B", "C"], 0.6);
            return linkOf(...(cards.length > 0 ? cards : ["eee"]).sort(() => random() - 0.5));
        };
        /** What the person has done: cards, with what was added or changed of them; and projects given a setting */
        const theirs = new Map<string, Partial<CardOption>>();
        const chosen = new Map<string, number>();
        /** Lists whose card has arrived, and the titles given to projects */
        const arrived = new Set<string>(), renamed = new Set<string>(), titles = new Set<string>();
        const isTheirs = (card: CardOption) => theirs.has(card.uuid) || theirs.has(card.linkedBackId!) || card.name.startsWith("Listed");
        const past: string[] = [];
        let count = 0;

        const change = async (page: Page, uuid: string | undefined, what: Partial<CardOption>) => {
            const name = uuid && (await page.db.cards.get(uuid))?.name;
            if (!uuid || !name || !await page.db.cards.update(uuid, what)) return;
            theirs.set(uuid, { ...theirs.get(uuid), ...what });
            // (from now on it is looked for as the card it is, not by the name in the list)
            if (what.name) renamed.add(name);
        };
        const moves: [what: string, times: number, move: (page: Page) => Promise<unknown>][] = [
            ["the link is opened in one more page", 3, () => startPage("link")],
            ["the app is started in one more page", 1, () => startPage("start")],
            ["a page is loaded again", 2, async (page) => { page.close(); await startPage(random() < 0.5 ? "link" : "start"); }],
            ["a page is closed", 1, async (page) => { if (pages.length > 1) page.close(); }],
            ["the sender changes the link", 3, async () => { link = newLink(); }],
            ["the catalogue cannot be asked for some cards", 1, async () => { down = new Set(someOf(["aaa", "bbb", "ccc", "ddd"], 0.5)); }],
            ["the catalogue can be asked for all of them", 1, async () => { down = new Set(); }],
            ["answers are held back", 2, async () => { if (!gate) hold(); }],
            ["answers arrive", 3, async () => release()],
            ["another project is opened", 3, async (page) => { const project = pick(await page.projects()); if (project) await page.open(project.id); }],
            ["a card is changed", 2, async (page) => change(page, pick(await page.fronts())?.uuid, pick([
                { name: `Renamed ${count}` }, { category: `Pile ${count}` }, { bleedMode: "existing", existingBleedMm: count }, { overrides: { brightness: count } }, { imageId: picture(`own${count}`) },
            ] satisfies Partial<CardOption>[])!)],
            ["a card's back is changed", 1, async (page) => change(page, pick(await page.fronts())?.linkedBackId, { name: `Back ${count}`, imageId: "cardback_builtin_blank" })],
            ["a picture is uploaded", 2, async (page) => {
                const card = own(page.current(), `Mine ${count}`);
                await page.db.cards.add(card);
                theirs.set(card.uuid, { name: card.name, imageId: card.imageId });
            }],
            ["a list is added", 2, async (page) => {
                const set = `q${count}`;
                void page.addList(set).then(() => { if (pages.includes(page)) arrived.add(`Listed ${set}`); });
            }],
            ["a project is renamed", 1, async (page) => {
                const project = await page.db.projects.get(page.current());
                if (!project || !await page.db.projects.update(project.id, { name: `Title ${count}` })) return;
                titles.delete(project.name);
                titles.add(`Title ${count}`);
            }],
            ["a setting is changed", 1, async (page) => {
                const projectId = page.current();
                page.useSettingsStore.getState().setColumns(6 + count % 4);
                await page.saved();
                if (((await db.projects.get(projectId))?.settings as { columns?: number } | undefined)?.columns === 6 + count % 4) chosen.set(projectId, 6);
            }],
        ];
        const all = moves.flatMap((move) => Array<typeof move>(move[1]).fill(move));

        const holds = () => waitFor(async () => {
            const [cards, projects] = await db.transaction("r", db.cards, db.projects, () => Promise.all([db.cards.toArray(), db.projects.toArray()]));
            const exists = new Set(projects.map((project) => project.id));
            const lost = [...theirs].filter(([uuid, what]) => {
                const card = cards.find((one) => one.uuid === uuid);
                return !card || !exists.has(card.projectId!) || Object.entries(what).some(([field, value]) => JSON.stringify(card[field as keyof CardOption]) !== JSON.stringify(value));
            });
            const twice = projects.flatMap((project) => cards.filter((card, i) => card.projectId === project.id && !card.linkedFrontId && !theirs.has(card.uuid)
                && cards.findIndex((other) => other.projectId === project.id && !other.linkedFrontId && !theirs.has(other.uuid) && other.name === card.name) !== i).map((card) => card.name));
            lost.push(...[...arrived].filter((name) => !renamed.has(name) && !cards.some((card) => card.name === name && exists.has(card.projectId!))).map((name): [string, object] => [name, {}]));
            lost.push(...[...titles].filter((title) => !projects.some((project) => project.name === title)).map((title): [string, object] => [title, {}]));
            const nowhere = pages.filter((page) => !exists.has(page.current())).length;
            const unset = [...chosen].filter(([id]) => ((projects.find((project) => project.id === id)?.settings as { columns?: number } | undefined)?.columns ?? 0) < 6);
            expect({ lost, twice, nowhere, unset }, `seed ${seed}: ${past.join("; ")}`).toEqual({ lost: [], twice: [], nowhere: 0, unset: [] });
        // Long enough for a machine busy with the whole suite: what is checked is the state, not the speed
        }, { timeout: 15_000, interval: 20 });

        link = newLink();
        await startPage("link");
        for (count = 1; count <= steps; count++) {
            const [what, , move] = pick(all)!;
            past.push(what);
            if (pages.length > 2) pages[0].close();
            await move(pick(pages)!);
            await new Promise((resolve) => setTimeout(resolve, pick([0, 0, 10, 60, 250])));
            await holds();
        }

        // Everything arrives, and the link is opened once more
        down = new Set();
        release();
        past.push("everything arrives");
        await new Promise((resolve) => setTimeout(resolve, 400));
        await holds();
        for (const page of [...pages]) page.close();
        past.push("the link is opened");
        const last = await openLink();
        await holds();
        const [its, ...more] = (await last.projects()).filter((project) => project.shareId);
        expect(more, `seed ${seed}: one project is the link's: ${past.join("; ")}`).toEqual([]);
        const cards = await last.fronts(its.id);
        if (!cards.some(isTheirs) && cards.length !== link.c.length) {
            expect(cards.map((card) => card.name), `seed ${seed}: ${past.join("; ")}`).toEqual(namesOf(link));
        }
        for (const page of [...pages]) page.close();
    }

    const from = Number(process.env.LINK_WALKS_FROM ?? 0);
    const walks = Array.from({ length: Number(process.env.LINK_WALKS ?? 6) }, (_, i) => from + i);
    it.each(walks)("nothing a person has added or changed is lost, no card comes twice, and what is open exists: walk %i", (seed) => walk(seed, 20), 120_000);
});
