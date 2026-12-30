/**
 * A catalogue that is one download: it loads, is kept, is refreshed, and no
 * broken copy takes a good one's place. Tried on the module's own files, cut
 * down, through the store the app uses.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { db } from "@/db";
import { sourceRelayRules } from "../descriptions";
import { DAY, MAX_COPY_BYTES, readStoredCopy, refreshCatalogue, type Refreshing } from "../shared/bulkStore";
import { CatalogueUnavailable, isUnavailable } from "../shared/failures";
import { inPageForTests, setBulkRunnerForTests } from "../shared/openBulk";
import { addressesFor } from "../shared/reach";
import type { BulkRules } from "../types";
import { collect, context, exampleLines, type ConformanceSetup } from "./setup.testutil";

function readFixtureOf(folder: string, file: string): string {
    return fs.readFileSync(path.join(folder, "fixtures", file), "utf-8");
}

type Bulk = NonNullable<ConformanceSetup["bulk"]>;

/** The least part of today's catalogue that a copy must have */
const LEAST_SHARE = 0.8;

/** What is wrong with the fewest records a copy may have, for a catalogue that gives so many today; null when nothing is. */
export function minRecordsProblem(minRecords: number, { allRecords, records }: Pick<Bulk, "allRecords" | "records">): string | null {
    if (!(allRecords >= records)) return `allRecords is ${allRecords}: it is the count of the whole catalogue, and the files cut down have ${records}`;
    if (minRecords > allRecords) return `minRecords is ${minRecords}, more than the ${allRecords} there are: every copy would be refused`;
    if (minRecords < allRecords * LEAST_SHARE) return `minRecords is ${minRecords} of ${allRecords}: a copy with most of the cards missing would be taken; at least ${Math.ceil(allRecords * LEAST_SHARE)}`;
    return null;
}

/** The most things that may be left out, beside the records there are: more are no exceptions */
const MOST_LEFT_OUT = 0.2;

/** What is wrong with how many things of the files a `read` leaves out, by its own count (undefined when it does not count); null when nothing is. */
export function leftOutProblem(counted: number | undefined, { allRecords, leftOut }: Pick<Bulk, "allRecords" | "leftOut">): string | null {
    if (counted === undefined) return leftOut ? "leftOut is given, and read does not count what it leaves out" : null;
    if (!leftOut) return `read leaves out ${counted}: leftOut says how many are expected, of these files and of the whole catalogue`;
    if (counted !== leftOut.files) return `read leaves out ${counted} of these files, and leftOut.files is ${leftOut.files}`;
    if (!(leftOut.all >= leftOut.files)) return `leftOut.all is ${leftOut.all}: it is the count of the whole catalogue, and the files cut down leave out ${leftOut.files}`;
    if (leftOut.all > allRecords * MOST_LEFT_OUT) return `leftOut.all is ${leftOut.all}, beside ${allRecords} records: at most ${Math.floor(allRecords * MOST_LEFT_OUT)} can be exceptions`;
    return null;
}

/** What the files of a setup are served as, and what was asked for: the addresses the module gave, however they were reached. */
export interface ServedFiles {
    requests: string[];
    /** Nothing answers from now on */
    offline: boolean;
    /** What an address answers in place of its file */
    instead: Record<string, () => Response>;
}

/** From now on fetch answers with the files of a module's catalogue. */
export function serveFiles(folder: string, files: Bulk["files"]): ServedFiles {
    const served: ServedFiles = { requests: [], offline: false, instead: {} };
    vi.mocked(fetch).mockReset();
    vi.mocked(fetch).mockImplementation(async (address) => {
        const asked = String(address);
        const through = /[?&]url=([^&]*)$/.exec(asked)?.[1];
        const file = through && !(asked in files) ? decodeURIComponent(through) : asked;
        served.requests.push(file);
        if (served.offline) throw new TypeError("Failed to fetch");
        if (served.instead[file]) return served.instead[file]();
        if (!files[file]) return new Response("", { status: 404 });
        return new Response(readFixtureOf(folder, files[file]), { headers: { "Content-Type": "application/json" } });
    });
    return served;
}

/**
 * The module's catalogue answers from its own files, through the store and
 * without a worker: for every test in the describe it is called in.
 */
export function withItsFiles(setup: ConformanceSetup): void {
    const { module, bulk, folder } = setup;
    const catalogue = module.catalogue;
    if (!catalogue?.bulk || !bulk) return;
    const { minRecords } = bulk.rules;
    let backToBefore = () => { };
    beforeAll(() => {
        // The files are cut down: they stand in for the whole catalogue
        bulk.rules.minRecords = Math.min(minRecords, bulk.records);
        backToBefore = setBulkRunnerForTests(inPageForTests);
    });
    beforeEach(() => { serveFiles(folder, bulk.files); });
    afterAll(async () => {
        bulk.rules.minRecords = minRecords;
        await catalogue.forget?.();
        backToBefore();
    });
}

export function describeBulkCatalogue(setup: ConformanceSetup): void {
    const { module, bulk, folder } = setup;
    const catalogue = module.catalogue;
    // A catalogue without the store behind it (a stand-in for tests) has nothing to try here
    if (!catalogue?.bulk || !bulk || !catalogue.forget) return;

    describe("its catalogue, one download", () => {
        const { rules, records, version } = bulk;
        // As the module declares it: for its tests it stands at the records of the files
        const { minRecords } = rules;
        const small: BulkRules<unknown> = { ...rules, minRecords: records };
        const START = Date.UTC(2026, 0, 10);
        let now = START;
        let served: ServedFiles;
        const look = (of = small, extra: Partial<Refreshing> = {}) => refreshCatalogue(of, { relayRules: sourceRelayRules(), relayUrl: "/api/relay?url=", now: () => now, ...extra });
        const stored = async () => {
            const read = await readStoredCopy(rules);
            return read && "records" in read ? read : null;
        };
        const [first] = rules.addresses(version);
        const text = (address: string) => readFixtureOf(folder, bulk.files[address]);
        /** Every file of the version, the pages the first one names included */
        const files = [...rules.addresses(version), ...(rules.more?.(text(first)) ?? [])];

        beforeEach(async () => {
            await catalogue.forget!();
            vi.spyOn(console, "error").mockImplementation(() => { });
            served = serveFiles(folder, bulk.files);
            now = START;
            return () => { vi.restoreAllMocks(); };
        });

        it("says of itself what the store can work with", () => {
            expect(rules.game).toBe(module.id);
            expect(Number.isInteger(rules.shape) && rules.shape >= 1).toBe(true);
            expect(minRecordsProblem(minRecords, bulk)).toBeNull();
            expect(rules.bytes).toBeGreaterThan(0);
            expect(rules.maxBytes).toBeGreaterThan(0);
            expect(rules.maxBytes).toBeLessThanOrEqual(MAX_COPY_BYTES);
            expect(typeof catalogue.forget).toBe("function");
            expect(catalogue.offline).toBe("whole-catalogue");
            if ("days" in rules.version) expect(rules.version.days).toBeGreaterThanOrEqual(1);
        });

        it("asks for files the app can reach with its relay, or directly", () => {
            for (const address of Object.keys(bulk.files)) expect(addressesFor(address, sourceRelayRules(), "https://relay.example/?url="), address).not.toEqual([]);
            for (const address of files) expect(Object.keys(bulk.files), "every file of the version is in fixtures/").toContain(address);
        });

        it("loads: every record has its form, and comes back from the store as it was read", async () => {
            let counted: number | undefined;
            const read = rules.read(files.map(text), (count) => { counted = (counted ?? 0) + count; });
            expect(read).toHaveLength(records);
            expect(leftOutProblem(counted, bulk)).toBeNull();
            expect(read.filter((record) => !rules.isRecord(record))).toEqual([]);
            for (const nothing of [null, undefined, "", 0, [], {}]) expect(rules.isRecord(nothing), JSON.stringify(nothing)).toBe(false);
            expect(await look()).toBeUndefined();
            expect((await stored())?.records).toEqual(read);
            expect((await stored())?.copy.leftOut).toBe(counted);
            if (!("days" in rules.version)) expect((await stored())?.copy.version).toBe(version);
            expect([...served.requests].sort()).toEqual([...new Set(served.requests)].sort());
            expect(served.requests.slice(-files.length)).toEqual(files);
        });

        it("asks nothing the second time, and works with no connection", async () => {
            await look();
            served.requests.length = 0;
            expect(await look()).toBeUndefined();
            served.offline = true;
            now += DAY / 2;
            expect(await look()).toBeUndefined();
            expect(served.requests).toEqual([]);
            expect((await stored())?.records).toHaveLength(records);
        });

        it("gives its place to a newer version", async () => {
            await look();
            const old = (await stored())!.copy;
            now += 1_000 * DAY;
            const newer: BulkRules<unknown> = "ask" in rules.version ? { ...small, version: { ask: async () => "a newer version" }, addresses: () => rules.addresses(version) }
                : "fixed" in rules.version ? { ...small, version: { fixed: "a newer version" }, addresses: () => rules.addresses(version) } : small;
            expect(await look(newer)).toBeUndefined();
            const { copy } = (await stored())!;
            expect(copy.id).not.toBe(old.id);
            expect(copy.version).not.toBe(old.version);
            expect(copy.fetchedAt).toBe(now);
        });

        const json = (body: string) => () => new Response(body, { headers: { "Content-Type": "application/json" } });
        const last = files[files.length - 1];
        const damage: [what: string, break_: () => Partial<BulkRules<unknown>> | void][] = [
            ...files.flatMap((address, i): (typeof damage)[number][] => [
                [`file ${i + 1} cut short`, () => { served.instead[address] = json(text(address).slice(0, Math.floor(text(address).length * 0.6))); }],
                [`a web page for file ${i + 1}`, () => { served.instead[address] = () => new Response("<!DOCTYPE html><html><body>Sign in</body></html>", { headers: { "Content-Type": "text/html" } }); }],
                [`a web page for file ${i + 1}, labelled as data`, () => { served.instead[address] = json("<!DOCTYPE html><html><body>Sign in</body></html>"); }],
                [`file ${i + 1} missing`, () => { served.instead[address] = () => new Response("", { status: 404 }); }],
                [`file ${i + 1} empty`, () => { served.instead[address] = json(""); }],
            ]),
            ["half the records", () => ({ read: (texts) => rules.read(texts).slice(0, Math.floor(records / 2)), minRecords: 1 })],
            ["fewer records than there must be", () => ({ minRecords: records + 1 })],
            ["a record of another form", () => ({ read: (texts) => [...rules.read(texts), { nothing: true }] })],
            ["records that are too large", () => ({ maxBytes: 10 })],
            ["no connection", () => { served.offline = true; }],
            ["a download that breaks off", () => {
                served.instead[last] = () => new Response(new ReadableStream({ pull: (controller) => { controller.error(new TypeError("network error")); } }));
            }],
        ];
        for (const [what, break_] of damage) {
            it(`keeps the copy that worked when there comes ${what}`, async () => {
                await look();
                const good = (await stored())!;
                now += 1_000 * DAY;
                const newer = "ask" in rules.version ? { ask: async () => `${version} later` } : "fixed" in rules.version ? { fixed: `${version} later` } : rules.version;
                const broken: BulkRules<unknown> = { ...small, version: newer, addresses: () => rules.addresses(version), ...break_() };
                expect(await look(broken)).toMatch(/./);
                expect(await stored()).toEqual(good);
                expect((await db.catalogues.get(module.id))?.refused).toMatchObject({ since: now, last: now });
            });
        }
    });

    describe("its catalogue, as the interface sees it", () => {
        beforeEach(async () => { await catalogue.forget!(); });
        const list = module.list!;
        const lines = () => exampleLines(module).flatMap((text) => list.read(text).lines);

        it("loads when it is first needed, says so, and is there from then on", async () => {
            const handle = catalogue.bulk!;
            const phases: string[] = [];
            const stop = handle.subscribe(() => { if (phases.at(-1) !== handle.state().phase) phases.push(handle.state().phase); });
            expect(handle.state()).toEqual({ phase: "none" });
            expect(fetch).not.toHaveBeenCalled();
            expect(await collect(catalogue.resolve(lines(), context()))).toHaveLength(lines().length);
            stop();
            expect(phases).toEqual(["loading", "ready"]);
            expect(handle.state()).toEqual({ phase: "ready", records: bulk.records, leftOut: bulk.leftOut?.files, asOf: expect.any(Number) });
            const asked = vi.mocked(fetch).mock.calls.length;
            await handle.load();
            await collect(catalogue.resolve(lines(), context()));
            expect(fetch).toHaveBeenCalledTimes(asked);
        });

        it("with no copy and no connection, every line is unavailable, and the source is named", async () => {
            vi.mocked(fetch).mockRejectedValue(new TypeError("Failed to fetch"));
            const results = await collect(catalogue.resolve(lines(), context()));
            expect(results).toHaveLength(lines().length);
            for (const result of results) {
                expect(result.status).toBe("unavailable");
                if (result.status !== "unavailable") continue;
                expect(isUnavailable(result.reason.kind)).toBe(true);
                expect(result.reason.message).toContain(module.sources[0].name);
            }
            await expect(catalogue.printings(setup.searchFor ?? "", context())).rejects.toBeInstanceOf(CatalogueUnavailable);
            expect(catalogue.bulk!.state()).toMatchObject({ phase: "failed", problem: expect.stringContaining(module.sources[0].name) });
        });

        it("gives nothing once it is told to stop", async () => {
            const controller = new AbortController();
            controller.abort();
            expect(await collect(catalogue.resolve(lines(), context({ signal: controller.signal })))).toEqual([]);
            expect(fetch).not.toHaveBeenCalled();
        });
    });
}
