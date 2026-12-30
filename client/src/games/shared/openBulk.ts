/**
 * The main-thread side of a catalogue downloaded whole. Each refresh runs in its own worker (bulk.worker.ts), which ends
 * with it to free its memory.
 *
 * Records are loaded on first use and stay in memory. A newer copy is fetched in the background and takes over the next
 * time records are asked for, never while they are in use.
 */
import type { BulkHandle, BulkRules, BulkState, GameId, ResolveFailure } from "../types";
import { relayUrlNow } from "../availability";
import { sourceRelayRules } from "../descriptions";
import { whenServerKnown } from "@/store/serverStatus";
import { db } from "@/db";
import { useMissingPartStore, workerDidNotLoad } from "@/helpers/missingPart";
import {
    forgetCatalogue, isDue, readStoredCopy, refreshCatalogue, touchCatalogue, usableCopy,
    type Asking, type BulkTrouble, type StoredCopy,
} from "./bulkStore";
import { CatalogueUnavailable, failure } from "./failures";

/** Message to the worker. */
export interface BulkRequest extends Asking {
    game: GameId;
    relayUrl: string | null;
}

/** Messages from the worker: progress, then one final report. */
export type BulkReport = { percent: number } | { done: true; trouble: BulkTrouble | undefined };

export interface OpenedBulk<R> extends BulkHandle {
    /** The records of the copy in use, after loading a first copy if needed. The same array until a newer copy takes over. Rejects with CatalogueUnavailable. */
    records(signal?: AbortSignal): Promise<readonly R[]>;
    /** The records stored on this device, without any request; null when there are none */
    recordsHere(): Promise<readonly R[] | null>;
    /** Deletes the stored copy and the records in memory */
    forget(): Promise<void>;
}

interface Run {
    /** Resolves with the reason of a failure, with undefined on success, or with "stopped" */
    done: Promise<BulkTrouble | "stopped" | undefined>;
    stop(): void;
}
type Runner = (rules: BulkRules<unknown>, request: BulkRequest, onProgress: (percent: number) => void) => Run;

const inWorker: Runner = (_rules, request, onProgress) => {
    const worker = new Worker(new URL("./bulk.worker.ts", import.meta.url), { type: "module" });
    let end!: (outcome: BulkTrouble | "stopped" | undefined) => void;
    const done = new Promise<BulkTrouble | "stopped" | undefined>((resolve) => { end = resolve; }).finally(() => worker.terminate());
    worker.onmessage = ({ data }: MessageEvent<BulkReport>) => {
        if ("done" in data) end(data.trouble);
        else onProgress(data.percent);
    };
    worker.onerror = (event) => {
        if (workerDidNotLoad(event)) useMissingPartStore.getState().show();
        end("network");
    };
    worker.postMessage(request);
    return { done, stop: () => end("stopped") };
};

/** Test helper: the same work without a worker. */
export const inPageForTests: Runner = (rules, request, onProgress) => {
    const stopped = new AbortController();
    const done = refreshCatalogue(rules, { ...request, relayRules: sourceRelayRules(), onProgress, signal: stopped.signal })
        .catch((error: unknown) => { if (stopped.signal.aborted) return "stopped" as const; throw error; });
    return { done, stop: () => stopped.abort() };
};

let run: Runner = inWorker;

/** Test helper: replaces the runner; the worker when none is given. Returns the function that restores the previous one. */
export function setBulkRunnerForTests(runner?: Runner): () => void {
    const before = run;
    run = runner ?? inWorker;
    return () => { run = before; };
}

function failureOf(trouble: BulkTrouble, sourceName: string): ResolveFailure {
    if (trouble === "network" || trouble === "busy") return failure(trouble, sourceName);
    if (trouble === "storage") return { kind: "server", message: "The card list could not be saved in this browser. Free some storage and try again." };
    return failure("server", sourceName);
}

/** Rejects when the signal aborts, but lets the work go on for its other callers. */
function waitingFor<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
    if (!signal) return work;
    return new Promise<T>((resolve, reject) => {
        const stop = () => reject(signal.reason as Error);
        if (signal.aborted) return stop();
        signal.addEventListener("abort", stop, { once: true });
        work.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
    });
}

export function openBulk<R>(rules: BulkRules<R>, sourceName: string): OpenedBulk<R> {
    const { game } = rules;
    let state: BulkState = { phase: "none" };
    const listeners = new Set<() => void>();
    /** The copy in use, in memory */
    let used: { copy: StoredCopy; records: readonly R[] } | null = null;
    let running: Run | null = null;
    let reading: Promise<string | undefined> | null = null;
    /** Incremented by `forget`, so that work started before it is discarded */
    let life = 0;

    const tell = (next: BulkState) => {
        const isSame = (["phase", "percent", "records", "leftOut", "asOf", "problem"] as const).every((key) => state[key] === next[key]);
        if (isSame) return;
        state = next;
        for (const listener of [...listeners]) listener();
    };
    const tellReady = (trouble: BulkTrouble | undefined) => {
        if (!used) return;
        const { records: count, leftOut, fetchedAt } = used.copy;
        tell({ phase: "ready", records: count, ...(leftOut !== undefined ? { leftOut } : {}), asOf: fetchedAt, ...(trouble ? { problem: failureOf(trouble, sourceName).message } : {}) });
    };

    const storedRow = () => db.catalogues.get(game).catch(() => undefined);

    /** Reads the stored copy into memory, unless it is there already. Resolves with the id of a damaged copy, else undefined. */
    const readIn = (): Promise<string | undefined> => {
        reading ??= (async () => {
            const born = life;
            const copy = usableCopy(rules, await storedRow());
            if (!copy || copy.id === used?.copy.id) return undefined;
            const read = await readStoredCopy(rules).catch(() => null);
            if (!read || born !== life) return undefined;
            if ("damaged" in read) return read.damaged;
            used = { copy: read.copy, records: read.records as readonly R[] };
            void touchCatalogue(game, Date.now()).catch(() => { });
            return undefined;
        })().finally(() => { reading = null; });
        return reading;
    };

    /** Refreshes in the worker; concurrent callers share one run. */
    const look = (asking: Asking): Run["done"] => {
        if (!running) {
            const born = life;
            if (!used) tell({ phase: "loading" });
            let stopEarly = () => { };
            const stopped = new Promise<"stopped">((resolve) => { stopEarly = () => resolve("stopped"); });
            const work = (async () => {
                // relayUrlNow depends on the server's status
                await whenServerKnown();
                if (born !== life) return "stopped" as const;
                const started = run(rules as unknown as BulkRules<unknown>, { game, relayUrl: relayUrlNow(), ...asking }, (percent) => {
                    if (!used && born === life) tell({ phase: "loading", percent });
                });
                stopEarly = started.stop;
                return started.done;
            })();
            const mine: Run = {
                stop: () => stopEarly(),
                done: Promise.race([work, stopped]).finally(() => { if (running === mine) running = null; }),
            };
            running = mine;
        }
        return running.done;
    };

    const unavailable = (trouble: BulkTrouble) => {
        const reason = failureOf(trouble, sourceName);
        tell({ phase: "failed", problem: reason.message });
        return new CatalogueUnavailable(reason);
    };

    /** @param force asked for by the user: skips the pause after a failure */
    const records = async (signal?: AbortSignal, force = false): Promise<readonly R[]> => {
        let trouble: BulkTrouble | undefined;
        for (let tries = 0; tries < 5; tries++) {
            signal?.throwIfAborted();
            const damaged = await waitingFor(readIn(), signal);
            const row = await waitingFor(storedRow(), signal);
            if (used) {
                // The stored copy may be gone while its records are in memory: judge by their age instead of fetching at once
                const known = usableCopy(rules, row) ? row : { game, copy: used.copy, lookedAt: used.copy.fetchedAt, refused: row?.refused };
                if (!running) tellReady(known?.refused?.reason);
                if (!running && isDue(rules, known, Date.now())) void look({}).then((outcome) => { if (outcome !== "stopped") tellReady(outcome); }, () => { });
                return used.records;
            }
            // Stored after readIn looked for it
            if (usableCopy(rules, row, damaged)) continue;
            // A refresh just failed, or the pause after an earlier failure is not over
            if (trouble || (!running && !isDue(rules, row, Date.now(), { force, damaged }))) throw unavailable(trouble ?? row?.refused?.reason ?? "storage");
            const outcome = await waitingFor(look({ force, damaged }), signal);
            // `forget` ran meanwhile (the user cleared the card data): start over
            if (outcome === "stopped") tries = 0;
            else trouble = outcome;
        }
        throw unavailable("storage");
    };

    return {
        state: () => state,
        subscribe: (listener) => {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        load: async (signal) => { await records(signal, true); },
        records: (signal) => records(signal),
        recordsHere: async () => {
            await readIn();
            return used?.records ?? null;
        },
        forget: async () => {
            life++;
            running?.stop();
            running = null;
            used = null;
            await forgetCatalogue(game);
            if (!running) tell({ phase: "none" });
        },
    };
}
