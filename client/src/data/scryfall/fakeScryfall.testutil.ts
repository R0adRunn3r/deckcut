/**
 * Test helper: answer the global fetch (stubbed in vitest.setup) like a tiny
 * Scryfall, and record every request.
 */
import { vi } from "vitest";

export interface RecordedRequest {
    url: URL;
    method: string;
    body?: unknown;
    headers: Record<string, string>;
}

export type FakeHandler = (req: RecordedRequest) => Response | Promise<Response>;

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json", ...headers },
    });
}

export function notFound(details = "No cards found"): Response {
    return json({ object: "error", status: 404, details }, 404);
}

export function list<T>(data: T[], extra: Record<string, unknown> = {}): Response {
    return json({ object: "list", has_more: false, data, ...extra });
}

/** Every request goes to `handler`; returns the list of requests made. */
export function fakeScryfall(handler: FakeHandler): RecordedRequest[] {
    const requests: RecordedRequest[] = [];
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const headers: Record<string, string> = {};
        new Headers(init?.headers).forEach((value, key) => { headers[key] = value; });
        const req: RecordedRequest = {
            url: new URL(String(input)),
            method: init?.method ?? "GET",
            body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
            headers,
        };
        requests.push(req);
        return handler(req);
    });
    return requests;
}

/** The search query (q) of a request, or "". */
export function q(req: RecordedRequest): string {
    return req.url.searchParams.get("q") ?? "";
}
