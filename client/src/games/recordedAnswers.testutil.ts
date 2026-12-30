/**
 * Test helper: answer the global fetch (stubbed in vitest.setup) from a file of
 * answers recorded from a real catalogue, and count the requests made.
 *
 * The files are made by running a game's conformance test with
 * RECORD_GAME_ANSWERS=1: the test then reaches the real catalogue and writes
 * down every answer it got. Lists longer than a handful of entries are cut
 * (the first entries are kept, `trimmed` says so), so the files stay small;
 * a cut list never says there is a next page.
 */
import { vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";

export interface RecordedAnswer {
    status: number;
    body: unknown;
    /** The list in the body was longer when it was recorded */
    trimmed?: true;
}

/** Answers by request: "METHOD address" and, for a request with one, " body". */
export type Recording = Record<string, RecordedAnswer>;

export interface AnswerLog {
    /** Every request made, in order, with the time it was made */
    requests: { key: string; at: number }[];
    /** Set to true to make every request fail as it does with no connection */
    offline: boolean;
}

export const RECORDING = !!process.env.RECORD_GAME_ANSWERS;

function keyOf(input: RequestInfo | URL, init?: RequestInit): string {
    const body = typeof init?.body === "string" ? ` ${init.body}` : "";
    return `${init?.method ?? "GET"} ${String(input)}${body}`;
}

function respond(answer: RecordedAnswer): Response {
    return new Response(JSON.stringify(answer.body), {
        status: answer.status,
        headers: { "Content-Type": "application/json" },
    });
}

/**
 * From now on fetch answers from the recording. A request that was not
 * recorded fails like a lost connection, and is named in `unknown`.
 */
export function serveRecording(recording: Recording): AnswerLog & { unknown: string[] } {
    const log = { requests: [] as { key: string; at: number }[], offline: false, unknown: [] as string[] };
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const key = keyOf(input, init);
        log.requests.push({ key, at: Date.now() });
        if (log.offline) throw new TypeError("Failed to fetch");
        const answer = recording[key];
        if (!answer) {
            log.unknown.push(key);
            throw new TypeError("Failed to fetch");
        }
        return respond(answer);
    });
    return log;
}

/** How many entries of a long list a recording keeps */
const LIST_ENTRIES_KEPT = 6;

/** A long list cut to its first entries; anything else as it is. */
function trimmed(body: unknown): { body: unknown; trimmed: boolean } {
    if (!body || typeof body !== "object") return { body, trimmed: false };
    const list = body as { object?: string; data?: unknown; has_more?: boolean; next_page?: string };
    if (list.object === "list" && Array.isArray(list.data) && list.data.length > LIST_ENTRIES_KEPT) {
        const { next_page: _next, ...rest } = list;
        return { body: { ...rest, data: list.data.slice(0, LIST_ENTRIES_KEPT), has_more: false }, trimmed: true };
    }
    return { body, trimmed: false };
}

/**
 * From now on fetch reaches the real catalogue, and every answer is written
 * down. Call the returned function to save the file.
 */
export function recordAnswers(file: string): { log: AnswerLog & { unknown: string[] }; save: () => void } {
    vi.unstubAllGlobals();
    const real = globalThis.fetch;
    const recording: Recording = {};
    const log = { requests: [] as { key: string; at: number }[], offline: false, unknown: [] as string[] };
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const key = keyOf(input, init);
        log.requests.push({ key, at: Date.now() });
        if (log.offline) throw new TypeError("Failed to fetch");
        const known = recording[key];
        if (known) return respond(known);
        // A catalogue may refuse a client that does not say what it is
        const headers = { ...(init?.headers as Record<string, string> | undefined), "User-Agent": "deckcut-fixture-recorder" };
        const res = await real(input, { ...init, headers });
        const text = await res.text();
        let body: unknown = text;
        try {
            body = JSON.parse(text);
        } catch {
            // Not JSON: kept as text
        }
        const cut = trimmed(body);
        const answer: RecordedAnswer = { status: res.status, body: cut.body, ...(cut.trimmed ? { trimmed: true as const } : {}) };
        recording[key] = answer;
        return respond(answer);
    }));
    return {
        log,
        save: () => {
            const ordered = Object.fromEntries(Object.entries(recording).sort(([a], [b]) => a.localeCompare(b)));
            fs.writeFileSync(file, `${JSON.stringify(ordered)}\n`);
        },
    };
}

/** The folder of a game's module on disk (tests run from the repository root or from client/). */
export function gameFolder(game: string): string {
    const roots = [path.join(process.cwd(), "src", "games"), path.join(process.cwd(), "client", "src", "games")];
    const root = roots.find((candidate) => fs.existsSync(candidate)) ?? roots[0];
    return path.join(root, game);
}

export function readRecording(file: string): Recording {
    return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf-8")) as Recording) : {};
}
