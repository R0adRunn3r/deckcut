import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { db } from "@/db";
import { useMissingPartStore } from "@/helpers/missingPart";
import type { RelayRule } from "../../../../shared/relay/types";
import { gameFolder } from "../recordedAnswers.testutil";
import type { BulkRules, BulkState } from "../types";
import {
    DAY, MAX_ALL_BYTES, RECORDS_PER_PART, forgetCatalogue, isDue, readStoredCopy, refreshCatalogue, touchCatalogue,
    type Refreshing, type StoredCatalogue,
} from "./bulkStore";
import { CatalogueUnavailable } from "./failures";
import { inPageForTests, openBulk, setBulkRunnerForTests, type BulkReport, type BulkRequest } from "./openBulk";

interface Rec { id: number; name: string }

const DATA = "https://data.example.test/cards.json";
const SETS = "https://data.example.test/sets.json";
const VERSION = "https://data.example.test/version.txt";
const START = Date.UTC(2026, 0, 10);
const MINUTE = 60_000;

const recordsOf = (count: number, version = "1"): Rec[] => Array.from({ length: count }, (_, id) => ({ id, name: `Card ${id} of ${version}` }));
const file = (records: readonly unknown[]) => JSON.stringify({ cards: records });

const rules = (extra: Partial<BulkRules<Rec>> = {}): BulkRules<Rec> => ({
    game: "test-game",
    shape: 1,
    version: { ask: (fetchText) => fetchText(VERSION) },
    addresses: () => [DATA, SETS],
    bytes: 100_000,
    read: ([cards, sets]) => {
        if (!Array.isArray(JSON.parse(sets))) throw new Error("not the sets");
        return (JSON.parse(cards) as { cards: Rec[] }).cards;
    },
    isRecord: (record): record is Rec => typeof (record as Rec | null)?.id === "number" && typeof (record as Rec).name === "string",
    minRecords: 1_000,
    maxBytes: 1_000_000,
    ...extra,
});

type Answer = string | (() => Response | Promise<Response>);
/** What each address answers; one that is not here cannot be reached */
let answers: Record<string, Answer>;
let requests: string[];
let now: number;

const json = (text: string, init?: ResponseInit) => new Response(text, { headers: { "Content-Type": "application/json" }, ...init });
/** An answer that breaks off after some of it has come */
const breaksOff = (text: string) => () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode(text)); },
    pull(controller) { controller.error(new TypeError("network error")); },
}), { headers: { "Content-Type": "application/json" } });

const serve = (count: number, version = "1") => {
    answers = { [VERSION]: version, [DATA]: file(recordsOf(count, version)), [SETS]: "[]" };
};
const options = (extra: Partial<Refreshing> = {}): Refreshing => ({ relayRules: [], relayUrl: null, now: () => now, ...extra });
const look = (of = rules(), extra: Partial<Refreshing> = {}) => refreshCatalogue(of, options(extra));
const stored = async (of: BulkRules<Rec> = rules()) => {
    const read = await readStoredCopy(of);
    return read && "records" in read ? read.records as Rec[] : read;
};
const row = async () => (await db.catalogues.get("test-game"))!;
const partKeys = () => db.catalogueParts.toCollection().primaryKeys();

beforeEach(async () => {
    await Promise.all([db.catalogues.clear(), db.catalogueParts.clear()]);
    now = START;
    requests = [];
    serve(2_500);
    vi.mocked(fetch).mockReset();
    vi.mocked(fetch).mockImplementation(async (address) => {
        requests.push(String(address));
        const answer = answers[String(address)];
        if (answer === undefined) throw new TypeError("Failed to fetch");
        return typeof answer === "string" ? json(answer) : answer();
    });
    vi.spyOn(console, "error").mockImplementation(() => { });
});

afterEach(() => {
    const untidy = vi.mocked(console.error).mock.calls.filter(([text]) => String(text).includes("Old parts"));
    vi.restoreAllMocks();
    setBulkRunnerForTests();
    expect(untidy).toEqual([]);
});

describe("a first copy", () => {
    it("is fetched file by file, checked, and kept in parts", async () => {
        const percents: number[] = [];
        expect(await look(rules({ bytes: file(recordsOf(2_500)).length + 2 }), { onProgress: (percent) => percents.push(percent) })).toBeUndefined();
        expect(requests).toEqual([VERSION, DATA, SETS]);
        expect(await stored()).toEqual(recordsOf(2_500));
        expect(await partKeys()).toHaveLength(3);
        const { copy, refused, lookedAt } = await row();
        expect(copy).toMatchObject({ shape: 1, version: "1", parts: 3, records: 2_500, fetchedAt: START });
        expect(copy!.bytes).toBeGreaterThan(50_000);
        expect(refused).toBeUndefined();
        expect(lookedAt).toBe(START);
        expect(percents.at(-1)).toBe(99);
        expect([...percents].sort((a, b) => a - b)).toEqual(percents);
        expect((await db.catalogueParts.toArray()).map(({ records }) => records.length)).toEqual([RECORDS_PER_PART, RECORDS_PER_PART, 500]);
    });

    it("says how many records it left out, when its reading counts them", async () => {
        const counting = rules({ read: ([cards], leaveOut) => { leaveOut?.(3); leaveOut?.(1); return (JSON.parse(cards) as { cards: Rec[] }).cards; } });
        await look(counting);
        expect((await row()).copy).toMatchObject({ records: 2_500, leftOut: 4 });
        await forgetCatalogue("test-game");
        await look();
        expect((await row()).copy).not.toHaveProperty("leftOut");
    });

    it("can be of files that the first one names", async () => {
        const pages = [1, 2, 3].map((page) => `https://data.example.test/page-${page}`);
        answers = Object.fromEntries(pages.map((address, i) => [address, JSON.stringify({ pages: 3, cards: recordsOf(1_000, String(i)) })]));
        const paged = rules({
            version: { fixed: "a" },
            addresses: () => [pages[0]],
            more: (first) => pages.slice(1, (JSON.parse(first) as { pages: number }).pages),
            read: (texts) => texts.flatMap((text) => (JSON.parse(text) as { cards: Rec[] }).cards),
        });
        expect(await look(paged)).toBeUndefined();
        expect(requests).toEqual(pages);
        expect(await stored(paged)).toHaveLength(3_000);
    });

    it("asks for a few of those files at a time, and keeps them in their order", async () => {
        const pages = [1, 2, 3, 4, 5, 6, 7].map((page) => `https://data.example.test/page-${page}`);
        const text = (i: number) => JSON.stringify({ pages: 7, cards: recordsOf(400, String(i)) });
        let open = 0;
        let most = 0;
        // The later a page, the sooner its answer: the order kept is the pages', not the answers'
        const slow = (i: number) => async () => {
            most = Math.max(most, ++open);
            await new Promise((done) => setTimeout(done, (pages.length - i) * 5));
            open--;
            return json(text(i));
        };
        answers = { [pages[0]]: text(0), ...Object.fromEntries(pages.slice(1).map((address, i) => [address, slow(i + 1)])) };
        const paged = rules({
            version: { fixed: "a" },
            addresses: () => [pages[0]],
            more: (first) => pages.slice(1, (JSON.parse(first) as { pages: number }).pages),
            read: (texts) => texts.flatMap((page) => (JSON.parse(page) as { cards: Rec[] }).cards),
        });
        expect(await look(paged)).toBeUndefined();
        expect(most).toBe(3);
        expect([...requests].sort()).toEqual(pages);
        expect((await stored(paged) as Rec[]).filter(({ id }) => id === 0).map(({ name }) => name)).toEqual(pages.map((_, i) => `Card 0 of ${i}`));
    });

    it("gives up on the whole list when one of those files fails", async () => {
        const pages = [1, 2, 3, 4, 5, 6, 7].map((page) => `https://data.example.test/page-${page}`);
        answers = Object.fromEntries(pages.filter((_, i) => i !== 2).map((address, i) => [address, JSON.stringify({ pages: 7, cards: recordsOf(400, String(i)) })]));
        const paged = rules({
            version: { fixed: "a" },
            addresses: () => [pages[0]],
            more: (first) => pages.slice(1, (JSON.parse(first) as { pages: number }).pages),
            read: (texts) => texts.flatMap((page) => (JSON.parse(page) as { cards: Rec[] }).cards),
        });
        expect(await look(paged)).toBe("network");
        expect(await stored(paged)).toBeFalsy();
    });

    it("asks past the browser's own cache, and sends nothing of the person", async () => {
        await look();
        for (const [, init] of vi.mocked(fetch).mock.calls) expect(init).toMatchObject({ cache: "no-store", credentials: "omit" });
    });
});

describe("a newer copy", () => {
    beforeEach(async () => {
        await look();
        requests = [];
    });

    it("is not looked for again within a day", async () => {
        now += DAY - 1;
        serve(2_600, "2");
        expect(await look()).toBeUndefined();
        expect(requests).toEqual([]);
        expect(await stored()).toHaveLength(2_500);
    });

    it("is not fetched while the version is the same, and the next look is a day later", async () => {
        now += DAY;
        await look();
        expect(requests).toEqual([VERSION]);
        now += DAY - 1;
        await look();
        expect(requests).toEqual([VERSION]);
        now += 1;
        await look();
        expect(requests).toEqual([VERSION, VERSION]);
        expect((await row()).copy!.fetchedAt).toBe(START);
    });

    it("takes the old one's place, whose parts stay for a day more", async () => {
        const old = (await row()).copy!.id;
        now += 3 * DAY;
        serve(2_600, "2");
        await look();
        expect(await stored()).toEqual(recordsOf(2_600, "2"));
        expect((await partKeys()).filter(([, copy]) => copy === old)).toHaveLength(3);
        now += DAY;
        await look();
        expect((await partKeys()).filter(([, copy]) => copy === old)).toEqual([]);
        expect(await stored()).toHaveLength(2_600);
    });

    it("is not the old one: a record of another form is read again under a new shape", async () => {
        const reshaped = rules({ shape: 2 });
        expect(await readStoredCopy(reshaped)).toBeNull();
        expect(isDue(reshaped, await row(), now)).toBe(true);
        await look(reshaped);
        expect(requests).toEqual([VERSION, DATA, SETS]);
        expect(await stored(reshaped)).toHaveLength(2_500);
    });
});

describe("over time", () => {
    it("a copy good for a week is fetched again when it is a week old, not before", async () => {
        const weekly = rules({ version: { days: 7 } });
        await look(weekly);
        expect(requests).toEqual([DATA, SETS]);
        for (let day = 1; day < 7; day++) {
            now = START + day * DAY;
            await look(weekly);
        }
        now = START + 7 * DAY - 1;
        await look(weekly);
        expect(requests).toHaveLength(2);
        now = START + 7 * DAY;
        await look(weekly);
        expect(requests).toHaveLength(4);
        expect((await row()).copy!.fetchedAt).toBe(now);
        now += 6 * DAY;
        await look(weekly);
        expect(requests).toHaveLength(4);
    });

    it("a fixed copy is fetched again only when the app names another", async () => {
        await look(rules({ version: { fixed: "a" } }));
        now += 1_000 * DAY;
        await look(rules({ version: { fixed: "a" } }));
        expect(requests).toHaveLength(2);
        await look(rules({ version: { fixed: "b" } }));
        expect(requests).toHaveLength(4);
        expect((await row()).copy!.version).toBe("b");
    });

    it("a clock set back does not stop it", async () => {
        await look();
        now = START - 400 * DAY;
        await look();
        expect(requests.filter((address) => address === VERSION)).toHaveLength(2);
        expect((await row()).lookedAt).toBe(now);
    });
});

/** What can come in place of a good copy of 2,500 records, and what it is refused as. */
const DAMAGE: [what: string, reason: string, broken: () => Partial<Record<string, Answer | undefined>>, extra?: Partial<BulkRules<Rec>>][] = [
    ["a copy cut short", "broken", () => ({ [DATA]: file(recordsOf(2_600, "2")).slice(0, 60_000) })],
    ["a copy with nothing in it", "broken", () => ({ [DATA]: "" })],
    ["half the records", "shrunk", () => ({ [DATA]: file(recordsOf(1_250, "2")) })],
    ["fewer records than there can be", "too-few", () => ({ [DATA]: file(recordsOf(900, "2")) })],
    ["no records", "too-few", () => ({ [DATA]: file([]) })],
    ["a web page", "broken", () => ({ [DATA]: () => new Response("<!DOCTYPE html><html></html>", { headers: { "Content-Type": "text/html; charset=utf-8" } }) })],
    ["a web page labelled as data", "broken", () => ({ [DATA]: "<!DOCTYPE html><html></html>" })],
    ["another file's data", "broken", () => ({ [DATA]: "{\"error\":\"none\"}" })],
    ["one record of another form", "wrong-form", () => ({ [DATA]: file([...recordsOf(2_599, "2"), { id: "x" }]) })],
    ["a record that is nothing", "wrong-form", () => ({ [DATA]: file([...recordsOf(2_599, "2"), null]) })],
    ["records that are too large", "too-large", () => ({ [DATA]: file(recordsOf(2_600, "2".repeat(200))) }), { maxBytes: 200_000, bytes: 1_000_000 }],
    ["an answer that does not end", "too-large", () => ({ [DATA]: () => new Response("x".repeat(2_000_000)) })],
    ["a download that fails half-way", "network", () => ({ [DATA]: breaksOff(file(recordsOf(2_600, "2")).slice(0, 60_000)) })],
    ["a file that is missing", "server", () => ({ [SETS]: () => new Response("", { status: 404 }) })],
    ["a source that is down", "server", () => ({ [DATA]: () => new Response("", { status: 503 }) })],
    ["a source that asks to wait", "busy", () => ({ [DATA]: () => new Response("", { status: 429 }) })],
    ["no connection", "network", () => ({ [VERSION]: undefined, [DATA]: undefined, [SETS]: undefined })],
    ["a web page for the version", "broken", () => ({ [VERSION]: () => new Response("<html></html>", { headers: { "Content-Type": "text/html" } }) })],
    ["no version", "broken", () => ({ [VERSION]: "" })],
];

describe("whatever comes in place of a good copy", () => {
    it.each(DAMAGE)("%s: the copy that worked is still there, and is mended by the next good one", async (_what, reason, broken, extra) => {
        const strict = rules(extra);
        await look(strict);
        const before = await row();

        now += 2 * DAY;
        serve(2_600, "2");
        Object.assign(answers, broken());
        expect(await look(strict)).toBe(reason);
        const after = await row();
        expect(after.copy).toEqual(before.copy);
        expect(after.refused).toMatchObject({ reason, since: now, last: now });
        expect(await stored(strict)).toEqual(recordsOf(2_500));
        // Nothing of the refused copy is left behind
        expect(new Set((await partKeys()).map(([, copy]) => copy))).toEqual(new Set([before.copy!.id]));

        // It is not asked for again and again
        requests = [];
        now += DAY - 1;
        expect(await look(strict)).toBe(reason);
        expect(await look(strict, { force: true })).toBe(reason);
        expect(requests).toEqual([]);

        now += 1;
        serve(2_600, "2");
        expect(await look(strict)).toBeUndefined();
        expect(await stored(strict)).toEqual(recordsOf(2_600, "2"));
        expect((await row()).refused).toBeUndefined();
    });

    it.each(DAMAGE.filter(([, reason]) => reason === "network"))("%s, with no copy before: there is none, and the next try is as soon as somebody asks", async (_what, reason, broken, extra) => {
        const strict = rules(extra);
        Object.assign(answers, broken());
        expect(await look(strict)).toBe(reason);
        expect(await readStoredCopy(strict)).toBeNull();

        requests = [];
        now += 1;
        expect(await look(strict)).toBe(reason);
        expect(requests.length).toBeGreaterThan(0);
        serve(2_600, "2");
        expect(await look(strict)).toBeUndefined();
        expect(await stored(strict)).toHaveLength(2_600);
    });

    it.each(DAMAGE.filter(([, reason]) => reason !== "shrunk" && reason !== "network"))("%s, with no copy before: there is none, and the next try waits ten minutes unless the person asks", async (_what, reason, broken, extra) => {
        const strict = rules(extra);
        Object.assign(answers, broken());
        expect(await look(strict)).toBe(reason);
        expect(await readStoredCopy(strict)).toBeNull();
        expect(await partKeys()).toEqual([]);

        requests = [];
        now += 10 * MINUTE - 1;
        expect(await look(strict)).toBe(reason);
        expect(requests).toEqual([]);
        expect(await look(strict, { force: true })).toBe(reason);
        expect(requests.length).toBeGreaterThan(0);
        expect((await row()).refused).toMatchObject({ since: START, last: now });

        now += 10 * MINUTE;
        serve(2_600, "2");
        expect(await look(strict)).toBeUndefined();
        expect(await stored(strict)).toHaveLength(2_600);
    });

    it("a module that fails to read a file does not take the copy with it", async () => {
        await look();
        now += DAY;
        serve(2_600, "2");
        expect(await look(rules({ read: () => { throw new RangeError("Maximum call stack size exceeded"); } }))).toBe("broken");
        expect(await look(rules({ read: () => ({ length: 5_000 }) as unknown as Rec[] }), { now: () => now + DAY })).toBe("broken");
        expect(await stored()).toHaveLength(2_500);
    });

    it("a full disk leaves the copy that worked, and no half of the new one", async () => {
        await look();
        now += DAY;
        serve(2_600, "2");
        const put = db.catalogueParts.put.bind(db.catalogueParts);
        let written = 0;
        vi.spyOn(db.catalogueParts, "put").mockImplementation(((part: never) => (++written > 2 ? Promise.reject(new DOMException("full", "QuotaExceededError")) : put(part))) as never);
        expect(await look()).toBe("storage");
        expect(written).toBe(3);
        expect(await stored()).toEqual(recordsOf(2_500));
        expect(await partKeys()).toHaveLength(3);
    });
});

describe("a source that gives far fewer records", () => {
    const small = () => serve(2_000, "2");
    beforeEach(async () => { await look(); });

    it("is believed after two weeks of it", async () => {
        small();
        for (let day = 1; day < 15; day++) {
            now = START + day * DAY;
            expect(await look(), `day ${day}`).toBe("shrunk");
        }
        expect((await row()).refused).toMatchObject({ reason: "shrunk", records: 2_000, since: START + DAY });
        now = START + 15 * DAY;
        expect(await look()).toBeUndefined();
        expect(await stored()).toHaveLength(2_000);
        expect((await row()).shrunk).toBeUndefined();
    });

    it("also when the connection failed in between", async () => {
        small();
        now += DAY;
        await look();
        answers = {};
        now += 5 * DAY;
        expect(await look()).toBe("network");
        small();
        now += 9 * DAY;
        expect(await look()).toBeUndefined();
        expect(await stored()).toHaveLength(2_000);
    });

    it("not when it had them all again meanwhile", async () => {
        small();
        now += DAY;
        await look();
        serve(2_500, "1");
        now += DAY;
        expect(await look()).toBeUndefined();
        small();
        now += 13 * DAY;
        expect(await look()).toBe("shrunk");
    });

    it("not when it has fewer still", async () => {
        small();
        now += DAY;
        await look();
        serve(1_200, "3");
        now += 14 * DAY;
        expect(await look()).toBe("shrunk");
        expect((await row()).shrunk).toEqual({ since: now, records: 1_200 });
        expect(await stored()).toHaveLength(2_500);
    });

    it("and a few records fewer are nothing to wait for", async () => {
        serve(2_400, "2");
        now += DAY;
        expect(await look()).toBeUndefined();
        expect(await stored()).toHaveLength(2_400);
    });
});

describe("through a relay", () => {
    const RELAY = "https://relay.example.test/?url=";
    const through = (address: string) => RELAY + encodeURIComponent(address);
    const rule = (extra: Partial<RelayRule> = {}): RelayRule => ({ host: "data.example.test", path: "^/(cards\\.json|sets\\.json|version\\.txt)$", gives: "json", keep: { days: 1 }, maxBytes: 5_000_000, ...extra });
    const relayed = () => { answers = Object.fromEntries(Object.entries(answers).map(([address, answer]) => [through(address), answer])); };

    it("a file is asked for as the rule about its host says", async () => {
        relayed();
        expect(await look(rules(), { relayRules: [rule()], relayUrl: RELAY })).toBeUndefined();
        expect(requests).toEqual([VERSION, DATA, SETS].map(through));
    });

    it.each<[string, Answer | undefined]>([
        ["does not answer", undefined],
        ["asks to wait", () => new Response("", { status: 429 })],
        ["gives a web page", () => new Response("<html></html>", { headers: { "Content-Type": "text/html" } })],
        ["breaks off", breaksOff("{\"cards\":[")],
    ])("a source that answers browsers is asked itself when the relay %s", async (_what, answer) => {
        if (answer) for (const address of [VERSION, DATA, SETS]) answers[through(address)] = answer;
        expect(await look(rules(), { relayRules: [rule({ orDirect: true })], relayUrl: RELAY })).toBeUndefined();
        expect(requests).toEqual([VERSION, DATA, SETS].flatMap((address) => [through(address), address]));
        expect(await stored()).toHaveLength(2_500);
    });

    it("a source that does not answer browsers is never asked itself", async () => {
        expect(await look(rules(), { relayRules: [rule()], relayUrl: RELAY })).toBe("network");
        expect(await look(rules(), { relayRules: [rule()], relayUrl: null, force: true })).toBe("network");
        expect(requests).toEqual([through(VERSION)]);
    });
});

describe("several tabs", () => {
    it("two that fetch at the same moment each write a copy of their own, and one whole copy is in use", async () => {
        await Promise.all([look(), look()]);
        expect(await stored()).toEqual(recordsOf(2_500));
        const inUse = (await row()).copy!.id;
        expect(new Set((await partKeys()).map(([, copy]) => copy)).size).toBe(2);
        now += DAY;
        await look();
        expect(new Set((await partKeys()).map(([, copy]) => copy))).toEqual(new Set([inUse]));
    });

    it("where the browser can keep them apart, the second finds the first one's copy", async () => {
        let last: Promise<unknown> = Promise.resolve();
        const request = vi.fn((_name: string, _options: unknown, work: () => Promise<unknown>) => (last = last.then(work)));
        vi.stubGlobal("navigator", { locks: { request } });
        try {
            expect(await Promise.all([look(), look()])).toEqual([undefined, undefined]);
        } finally {
            vi.unstubAllGlobals();
            vi.stubGlobal("fetch", vi.fn());
        }
        expect(requests).toEqual([VERSION, DATA, SETS]);
        expect(request.mock.calls.map(([name]) => name)).toEqual(["deckcut-catalogue-test-game", "deckcut-catalogue-test-game"]);
    });

    it("one that reads while another replaces the copy gets a whole copy, never a mixed one", async () => {
        await look();
        now += DAY;
        serve(2_600, "2");
        const get = db.catalogueParts.get.bind(db.catalogueParts);
        let reads = 0;
        vi.spyOn(db.catalogueParts, "get").mockImplementation((async (key: never) => {
            // After its first part: the copy is replaced, and the old one's parts are gone at once
            if (++reads === 2) {
                const old = (await row()).copy!.id;
                await look();
                await db.catalogueParts.where("[game+copy+part]").between(["test-game", old, 0], ["test-game", old, 99]).delete();
            }
            return get(key);
        }) as never);
        expect(await stored()).toEqual(recordsOf(2_600, "2"));
        expect(reads).toBe(5);
    });

    it("one that reads the old copy to its end has all of it, although another replaced it meanwhile", async () => {
        await look();
        now += DAY;
        serve(2_600, "2");
        const get = db.catalogueParts.get.bind(db.catalogueParts);
        let reads = 0;
        vi.spyOn(db.catalogueParts, "get").mockImplementation((async (key: never) => {
            if (++reads === 2) await look();
            return get(key);
        }) as never);
        expect(await stored()).toEqual(recordsOf(2_500));
        expect(await stored()).toEqual(recordsOf(2_600, "2"));
    });

    it("one that writes while the person clears the data in another writes its parts again", async () => {
        const put = db.catalogueParts.put.bind(db.catalogueParts);
        let written = 0;
        vi.spyOn(db.catalogueParts, "put").mockImplementation((async (part: never) => {
            await put(part);
            if (++written === 2) await forgetCatalogue("test-game");
        }) as never);
        expect(await look()).toBeUndefined();
        expect(written).toBe(6);
        expect(await stored()).toEqual(recordsOf(2_500));
    });

    it("a copy left half written is cleared away a day later", async () => {
        await db.catalogueParts.put({ game: "test-game", copy: `${START}-abc`, part: 0, records: [] });
        await look();
        expect(await partKeys()).toHaveLength(4);
        now += DAY;
        await look();
        expect(await partKeys()).toHaveLength(3);
    });
});

describe("a stored copy", () => {
    beforeEach(async () => { await look(); });

    it.each<[string, () => Promise<unknown>]>([
        ["a part is missing", async () => db.catalogueParts.delete(["test-game", (await row()).copy!.id, 1])],
        ["a part is shorter than it was", async () => db.catalogueParts.update(["test-game", (await row()).copy!.id, 2], { records: recordsOf(400) })],
        ["a part holds something else", async () => db.catalogueParts.update(["test-game", (await row()).copy!.id, 0], { records: "" as never })],
    ])("counts as absent when %s, and is fetched again", async (_what, damage) => {
        await damage();
        const { id } = (await row()).copy!;
        expect(await readStoredCopy(rules())).toEqual({ damaged: id });
        expect(isDue(rules(), await row(), now)).toBe(false);
        expect(isDue(rules(), await row(), now, { damaged: id })).toBe(true);
        expect(await look(rules(), { damaged: id })).toBeUndefined();
        expect(await stored()).toEqual(recordsOf(2_500));
    });

    it("makes room for others when all together are too large: the one used longest ago goes, never the one just loaded", async () => {
        const other = (game: string, bytes: number, usedAt: number): StoredCatalogue => ({ game, usedAt, copy: { id: `${START}-x`, shape: 1, version: "1", parts: 1, records: 1, bytes, fetchedAt: START } });
        const third = MAX_ALL_BYTES / 3;
        await db.catalogues.bulkPut([other("old", third, START + 1), other("older", third, START), other("new", third, START + 2)]);
        await db.catalogueParts.bulkPut(["old", "older", "new"].map((game) => ({ game, copy: `${START}-x`, part: 0, records: [1] })));
        await touchCatalogue("older", START + 3);
        now += DAY;
        serve(2_600, "2");
        await look();
        expect((await db.catalogues.toArray()).map(({ game }) => game).sort()).toEqual(["new", "older", "test-game"]);
        expect(await db.catalogueParts.where("[game+copy+part]").equals(["old", `${START}-x`, 0]).count()).toBe(0);
    });

    it("is forgotten whole, and no other game's", async () => {
        await look(rules({ game: "other-game" }));
        await forgetCatalogue("test-game");
        expect(await stored()).toBeNull();
        expect(await db.catalogues.count()).toBe(1);
        expect(await stored(rules({ game: "other-game" }))).toHaveLength(2_500);
    });
});

describe("the page's side", () => {
    const NAME = "Example Index";
    let states: BulkState[];
    const open = (of = rules()) => {
        const opened = openBulk(of, NAME);
        states = [];
        opened.subscribe(() => states.push(opened.state()));
        return opened;
    };
    const phases = () => states.map(({ phase }) => phase).filter((phase, i, all) => phase !== all[i - 1]);
    /** Until what goes on behind the records has ended */
    const settled = async (what: () => unknown) => { await vi.waitFor(async () => expect(await what()).toBeTruthy(), { timeout: 5_000 }); };

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["Date"], now: START });
        setBulkRunnerForTests(inPageForTests);
    });
    afterEach(() => { vi.useRealTimers(); });
    const later = (time: number) => vi.setSystemTime(Date.now() + time);

    it("does nothing until it is asked, then loads once for everybody who asks, and says how far it is", async () => {
        const opened = open();
        expect(opened.state()).toEqual({ phase: "none" });
        expect(requests).toEqual([]);
        const [a, b] = await Promise.all([opened.records(), opened.records(), opened.load()]);
        expect(a).toBe(b);
        expect(a).toEqual(recordsOf(2_500));
        expect(await opened.records()).toBe(a);
        expect(requests).toEqual([VERSION, DATA, SETS]);
        expect(phases()).toEqual(["loading", "ready"]);
        expect(states.some(({ percent }) => percent !== undefined && percent > 0)).toBe(true);
        expect(opened.state()).toEqual({ phase: "ready", records: 2_500, asOf: START });
    });

    it("says how many records the copy left out, also after a new start", async () => {
        const counting = rules({ read: ([cards], leaveOut) => { leaveOut?.(4); return (JSON.parse(cards) as { cards: Rec[] }).cards; } });
        for (const opened of [open(counting), open(counting)]) {
            await opened.records();
            expect(opened.state()).toEqual({ phase: "ready", records: 2_500, asOf: START, leftOut: 4 });
        }
    });

    it("gives the records of the copy that is here without asking anybody, and none when there is none", async () => {
        const opened = open();
        expect(await opened.recordsHere()).toBeNull();
        expect(opened.state()).toEqual({ phase: "none" });
        await open().records();
        requests = [];
        later(30 * 24 * 60 * MINUTE);
        const here = await opened.recordsHere();
        expect(here).toEqual(recordsOf(2_500));
        expect(await opened.recordsHere()).toBe(here);
        expect(requests).toEqual([]);
        await opened.forget();
        expect(await opened.recordsHere()).toBeNull();
    });

    it("reads what another page stored, with no request and no connection", async () => {
        await open().records();
        requests = [];
        answers = {};
        const next = open();
        expect(await next.records()).toEqual(recordsOf(2_500));
        expect(requests).toEqual([]);
        expect(phases()).toEqual(["ready"]);
    });

    it("looks for a newer copy behind the records, which takes over at the next call", async () => {
        const opened = open();
        const first = await opened.records();
        later(DAY);
        serve(2_600, "2");
        expect(await opened.records()).toBe(first);
        await settled(async () => (await row()).copy?.version === "2");
        expect(first).toHaveLength(2_500);
        const second = await opened.records();
        expect(second).toEqual(recordsOf(2_600, "2"));
        expect(await opened.records()).toBe(second);
        expect(phases()).toEqual(["loading", "ready"]);
    });

    it("keeps the records when a newer copy is refused, and says why", async () => {
        const opened = open();
        const first = await opened.records();
        later(DAY);
        serve(2_600, "2");
        answers[DATA] = "<html></html>";
        expect(await opened.records()).toBe(first);
        await settled(() => opened.state().problem);
        expect(opened.state()).toMatchObject({ phase: "ready", records: 2_500, problem: `${NAME} had a problem. Try again later.` });
        requests = [];
        expect(await opened.records()).toBe(first);
        await opened.load();
        expect(requests).toEqual([]);
        // Also on a page opened later
        const next = open();
        expect(await next.records()).toEqual(first);
        expect(next.state().problem).toBe(`${NAME} had a problem. Try again later.`);
    });

    it("says that there are none when there is no connection, and tries again whenever they are asked for", async () => {
        const online = { ...answers };
        answers = {};
        const opened = open();
        const error = await opened.records().catch((reason: unknown) => reason);
        expect(error).toBeInstanceOf(CatalogueUnavailable);
        expect(error).toMatchObject({ kind: "network", message: `Could not reach ${NAME}. Check your connection.` });
        expect(opened.state()).toEqual({ phase: "failed", problem: `Could not reach ${NAME}. Check your connection.` });
        expect(phases()).toEqual(["loading", "failed"]);

        answers = online;
        expect(await opened.records()).toHaveLength(2_500);
        expect(opened.state().phase).toBe("ready");
    });

    it("says that there are none when the source is busy; asked again at once only by the person", async () => {
        answers[DATA] = () => new Response("", { status: 429 });
        const opened = open();
        await expect(opened.records()).rejects.toMatchObject({ kind: "busy" });

        requests = [];
        serve(2_500);
        await expect(opened.records()).rejects.toBeInstanceOf(CatalogueUnavailable);
        expect(requests).toEqual([]);
        await opened.load();
        expect(opened.state().phase).toBe("ready");
        expect(await opened.records()).toHaveLength(2_500);
    });

    it("tries again by itself ten minutes after the source had a problem", async () => {
        answers[DATA] = () => new Response("", { status: 503 });
        const opened = open();
        await expect(opened.records()).rejects.toBeInstanceOf(CatalogueUnavailable);
        serve(2_500);
        later(10 * MINUTE);
        expect(await opened.records()).toHaveLength(2_500);
    });

    it("goes on for the others when one stops waiting", async () => {
        const opened = open();
        const stop = new AbortController();
        const stopped = opened.records(stop.signal);
        const other = opened.records();
        stop.abort();
        await expect(stopped).rejects.toMatchObject({ name: "AbortError" });
        expect(await other).toHaveLength(2_500);
        await expect(opened.records(stop.signal)).rejects.toMatchObject({ name: "AbortError" });
    });

    it("fetches a damaged copy again, and the caller only waits", async () => {
        await open().records();
        await db.catalogueParts.delete(["test-game", (await row()).copy!.id, 1]);
        const opened = open();
        expect(await opened.records()).toEqual(recordsOf(2_500));
        expect(phases()).toEqual(["loading", "ready"]);
    });

    it("a damaged copy with no connection is no copy: the caller is told, and no card is said not to exist", async () => {
        await open().records();
        await db.catalogueParts.delete(["test-game", (await row()).copy!.id, 1]);
        answers = {};
        await expect(open().records()).rejects.toMatchObject({ kind: "network" });
    });

    it("keeps what is in memory when the stored copy goes, and does not fetch another at once", async () => {
        const opened = open();
        const first = await opened.records();
        await forgetCatalogue("test-game");
        requests = [];
        expect(await opened.records()).toBe(first);
        later(DAY - 1);
        expect(await opened.records()).toBe(first);
        expect(requests).toEqual([]);
    });

    it("forgets everything when told to, and loads again when asked", async () => {
        const opened = open();
        await opened.records();
        await opened.forget();
        expect(opened.state()).toEqual({ phase: "none" });
        expect(await db.catalogues.count() + await db.catalogueParts.count()).toBe(0);
        requests = [];
        expect(await opened.records()).toHaveLength(2_500);
        expect(requests).toEqual([VERSION, DATA, SETS]);
    });

    it("does not keep in memory what it was reading while everything was forgotten", async () => {
        await open().records();
        const opened = open();
        const get = db.catalogueParts.get.bind(db.catalogueParts);
        let forgotten: Promise<void> | undefined;
        vi.spyOn(db.catalogueParts, "get").mockImplementation((async (key: never) => {
            const part = await get(key);
            // Read whole, and forgotten just before it is used
            if ((key as [string, string, number])[2] === 2) forgotten ??= opened.forget();
            return part;
        }) as never);
        requests = [];
        expect(await opened.records()).toHaveLength(2_500);
        await forgotten;
        expect(requests).toEqual([VERSION, DATA, SETS]);
        expect(await stored()).toHaveLength(2_500);
    });

    it("who waits while everything is forgotten still gets the records", async () => {
        const opened = open();
        let hold = () => { };
        const held = new Promise<void>((resolve) => { hold = resolve; });
        const good = answers[DATA] as string;
        answers[DATA] = async () => { await held; return json(good); };
        const waiting = opened.records();
        await settled(() => requests.includes(DATA));
        const forgotten = opened.forget();
        answers[DATA] = good;
        await forgotten;
        hold();
        expect(await waiting).toEqual(recordsOf(2_500));
        expect(await stored()).toHaveLength(2_500);
        expect(opened.state().phase).toBe("ready");
    });

    it("says so when the copy cannot be kept here", async () => {
        vi.spyOn(db.catalogueParts, "put").mockImplementation((() => Promise.reject(new DOMException("full", "QuotaExceededError"))) as never);
        const opened = open();
        await expect(opened.records()).rejects.toMatchObject({ message: expect.stringContaining("could not be saved") });
        expect(opened.state().phase).toBe("failed");
    });
});

describe("the worker", () => {
    class FakeWorker {
        static made: FakeWorker[] = [];
        onmessage: ((event: { data: BulkReport }) => void) | null = null;
        onerror: ((event: Event) => void) | null = null;
        asked: BulkRequest[] = [];
        terminated = false;
        url: string;
        constructor(url: URL | string) {
            this.url = String(url);
            FakeWorker.made.push(this);
        }
        postMessage(request: BulkRequest) { this.asked.push(request); }
        terminate() { this.terminated = true; }
    }
    const usual = globalThis.Worker;
    beforeEach(() => {
        FakeWorker.made = [];
        globalThis.Worker = FakeWorker as unknown as typeof Worker;
    });
    afterEach(() => { globalThis.Worker = usual; });

    it("is one for each load, is told what it needs, and ends with it", async () => {
        const opened = openBulk(rules(), "Example Index");
        const waiting = opened.records();
        await vi.waitFor(() => expect(FakeWorker.made).toHaveLength(1));
        const [worker] = FakeWorker.made;
        expect(worker.url).toMatch(/bulk\.worker\.ts/);
        expect(worker.asked).toEqual([{ game: "test-game", relayUrl: expect.stringContaining("/api/relay?url="), force: false, damaged: undefined }]);
        worker.onmessage!({ data: { percent: 40 } });
        expect(opened.state()).toEqual({ phase: "loading", percent: 40 });
        await refreshCatalogue(rules(), options({ now: Date.now }));
        worker.onmessage!({ data: { done: true, trouble: undefined } });
        expect(await waiting).toHaveLength(2_500);
        expect(worker.terminated).toBe(true);
    });

    it("that cannot be loaded is a connection that failed, and a part of the app that is missing", async () => {
        const waiting = openBulk(rules(), "Example Index").records();
        await vi.waitFor(() => expect(FakeWorker.made).toHaveLength(1));
        FakeWorker.made[0].onerror!(new Event("error"));
        await expect(waiting).rejects.toMatchObject({ kind: "network" });
        expect(FakeWorker.made[0].terminated).toBe(true);
        expect(useMissingPartStore.getState().shown).toBe(true);
        useMissingPartStore.getState().close();
    });

    it("finds each module's bulk.ts, and nothing else", () => {
        const source = fs.readFileSync(path.join(gameFolder("shared"), "bulk.worker.ts"), "utf-8");
        expect(source).toContain("import.meta.glob<{ bulk: BulkRules<unknown> }>(\"../*/bulk.ts\", { eager: true })");
        const found = import.meta.glob<{ bulk: BulkRules<unknown> }>("../*/bulk.ts", { eager: true });
        const onDisk = fs.readdirSync(gameFolder("")).filter((folder) => fs.existsSync(path.join(gameFolder(folder), "bulk.ts")));
        expect(Object.keys(found).sort()).toEqual(onDisk.map((folder) => `../${folder}/bulk.ts`).sort());
        for (const [file, { bulk }] of Object.entries(found)) {
            const folder = path.dirname(file).slice(3);
            expect(fs.existsSync(path.join(gameFolder(folder), "description.ts")), `${file} is a module's`).toBe(true);
            expect(typeof bulk.game, file).toBe("string");
        }
        expect(fs.existsSync(path.join(gameFolder("shared"), "bulk.ts"))).toBe(false);
    });
});
