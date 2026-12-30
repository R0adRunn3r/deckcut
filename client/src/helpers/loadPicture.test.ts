import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addIdentityForTests } from "@/games/descriptions";
import { inventedIdentity } from "@/games/invented/description.testutil";
import { fetchPicture, loadPicture, PictureError, type PictureContext } from "./loadPicture";

const RELAY = "https://relay.example/?url=";
const PICTURE = "https://pictures.lantern-tide.example/cards/HB1-010.webp";
const MIRROR = "https://mirror.lantern-tide.example/HB1-010.webp";
const PLAIN = "https://cards.scryfall.io/png/front/a/b/abc.png?1700000000";
const OTHER = "https://example.org/art/card.png";

const server: PictureContext = { apiBase: "http://localhost:3001", serverAvailable: true, relayUrl: "http://localhost:3001/api/relay?url=" };
const nothing: PictureContext = { apiBase: "", serverAvailable: false, relayUrl: null };
const relay: PictureContext = { ...nothing, relayUrl: RELAY };
const relayed = (address: string, through = RELAY) => through + encodeURIComponent(address);

/** What the network answers, by address: a status, a picture's bytes, a web page, a broken connection */
type Answer = number | "picture" | "page" | "no answer" | "cut off";
let answers: Record<string, Answer | Answer[]>;
let asked: string[];

const file = (type = "image/webp") => new Blob(["bytes of a picture"], { type });
async function answer(input: RequestInfo | URL): Promise<Response> {
    const address = String(input);
    asked.push(address);
    const next = answers[address];
    const what = Array.isArray(next) ? next.shift() : next;
    if (what === undefined) throw new Error(`Nobody should ask ${address}`);
    if (what === "no answer") throw new TypeError("Failed to fetch");
    if (typeof what === "number") return new Response("", { status: what });
    if (what === "cut off") return { ok: true, status: 200, blob: () => Promise.reject(new TypeError("network error")) } as unknown as Response;
    return { ok: true, status: 200, blob: async () => (what === "page" ? new Blob(["<!doctype html>"], { type: "text/html; charset=utf-8" }) : file()) } as Response;
}

let remove: () => void;
beforeAll(() => { remove = addIdentityForTests(inventedIdentity); });
afterAll(() => remove());
beforeEach(() => {
    asked = [];
    answers = {};
    vi.stubGlobal("fetch", vi.fn(answer));
    vi.useFakeTimers();
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

/** The outcome, with the pauses between the tries passed over. */
async function outcome(loading: Promise<Blob>): Promise<string> {
    const settled = loading.then((blob) => `a picture (${blob.type})`, (error: Error) => {
        expect(error).toBeInstanceOf(PictureError);
        return error.message;
    });
    await vi.runAllTimersAsync();
    return settled;
}

describe("the file at one address", () => {
    // The tries of the import and the words of the export, the same for both
    for (const [what, given, result, tries] of [
        ["a picture at once", ["picture"], "a picture (image/webp)", 1],
        ["a picture after a broken connection", ["no answer", "picture"], "a picture (image/webp)", 2],
        ["a picture after two server errors", [503, 502, "picture"], "a picture (image/webp)", 3],
        ["a picture after an answer cut off", ["cut off", "picture"], "a picture (image/webp)", 2],
        ["no connection at all", ["no answer", "no answer", "no answer"], "The image could not be downloaded", 3],
        ["answers cut off", ["cut off", "cut off", "cut off"], "The image could not be downloaded", 3],
        ["not there", [404, 404, 404], "The image server answered 404", 3],
        ["a server that fails", [500, 500, 500], "The image server answered 500", 3],
        ["what the last try said", ["no answer", 500, 429], "The image server answered 429", 3],
        ["a web page in place of a picture", ["page"], "The image file could not be decoded", 1],
    ] as [string, Answer[], string, number][]) {
        it(what, async () => {
            answers = { [PLAIN]: [...given] };
            expect(await outcome(fetchPicture(PLAIN))).toBe(result);
            expect(asked).toHaveLength(tries);
        });
    }

    it("is asked as often as whoever asks says", async () => {
        answers = { [PLAIN]: [500, 500, "picture"], [relayed(PICTURE)]: 503, [relayed(MIRROR)]: 500 };
        expect(await outcome(fetchPicture(PLAIN, { tries: 1 }))).toBe("The image server answered 500");
        expect(asked).toHaveLength(1);
        expect(await outcome(fetchPicture(PLAIN, { tries: 2 }))).toBe("a picture (image/webp)");
        asked = [];
        expect(await outcome(loadPicture(PICTURE, relay, { tries: 1 }))).toBe("The image server answered 503");
        expect(asked).toEqual([relayed(PICTURE), relayed(MIRROR)]);
    });

    it("is asked of its server, past what the browser keeps, when the person tries again", async () => {
        answers = { [PLAIN]: "picture", [relayed(PICTURE)]: "picture" };
        await outcome(fetchPicture(PLAIN));
        expect(vi.mocked(fetch).mock.calls).toEqual([[PLAIN]]);
        await outcome(loadPicture(PICTURE, relay, { askAgain: true }));
        expect(vi.mocked(fetch).mock.lastCall).toEqual([relayed(PICTURE), { cache: "reload" }]);
    });

    it("waits longer before each new try, about 250 ms and then 500", async () => {
        answers = { [PLAIN]: [500, 500, 500] };
        const settled = fetchPicture(PLAIN).catch(() => undefined);
        await vi.advanceTimersByTimeAsync(249);
        expect(asked).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(64);
        expect(asked).toHaveLength(2);
        await vi.advanceTimersByTimeAsync(436);
        expect(asked).toHaveLength(2);
        await vi.advanceTimersByTimeAsync(128);
        expect(asked).toHaveLength(3);
        await settled;
    });
});

describe("the file of a stored address", () => {
    it("is asked of the same place as ever for pictures that need no relay, whatever this site has", async () => {
        for (const [address, context, from] of [
            [PLAIN, server, PLAIN], [PLAIN, relay, PLAIN], [PLAIN, nothing, PLAIN],
            [`http://localhost:51234/api/cards/images/proxy?url=${encodeURIComponent(PLAIN)}`, nothing, PLAIN],
            [OTHER, server, `http://localhost:3001/api/cards/images/proxy?url=${encodeURIComponent(OTHER)}`], [OTHER, relay, OTHER],
            ["/api/cards/images/mpc?id=abc", server, "http://localhost:3001/api/cards/images/mpc?id=abc"],
            ["blob:http://localhost/1", nothing, "blob:http://localhost/1"],
        ] as [string, PictureContext, string][]) {
            asked = [];
            answers = { [from]: "picture" };
            expect(await outcome(loadPicture(address, context)), address).toBe("a picture (image/webp)");
            expect(asked).toEqual([from]);
        }
    });

    it("goes through the relay for a source behind it, and never to its host", async () => {
        answers = { [relayed(PICTURE)]: "picture", [relayed(PICTURE, server.relayUrl!)]: "picture" };
        expect(await outcome(loadPicture(PICTURE, relay))).toBe("a picture (image/webp)");
        expect(await outcome(loadPicture(PICTURE, server))).toBe("a picture (image/webp)");
        expect(asked).toEqual([relayed(PICTURE), relayed(PICTURE, server.relayUrl!)]);
    });

    it("asks nobody when this site has no way to it", async () => {
        expect(await outcome(loadPicture(PICTURE, nothing))).toBe("No image source");
        expect(await outcome(loadPicture("/api/cards/images/mpc?id=abc", nothing))).toBe("No image source");
        expect(asked).toEqual([]);
    });

    it("comes from the source's other address when the first has none: at once when it is refused or a web page comes", async () => {
        for (const first of [404, 403, "page"] as const) {
            asked = [];
            answers = { [relayed(PICTURE)]: first, [relayed(MIRROR)]: "picture" };
            expect(await outcome(loadPicture(PICTURE, relay))).toBe("a picture (image/webp)");
            expect(asked).toEqual([relayed(PICTURE), relayed(MIRROR)]);
        }
    });

    it("and after three tries when the first does not answer", async () => {
        for (const first of [503, 429, "no answer"] as const) {
            asked = [];
            answers = { [relayed(PICTURE)]: first, [relayed(MIRROR)]: "picture" };
            expect(await outcome(loadPicture(PICTURE, relay))).toBe("a picture (image/webp)");
            expect(asked).toEqual([relayed(PICTURE), relayed(PICTURE), relayed(PICTURE), relayed(MIRROR)]);
        }
    });

    it("says what was wrong with the picture's own address when none gives it", async () => {
        answers = { [relayed(PICTURE)]: 404, [relayed(MIRROR)]: 500 };
        expect(await outcome(loadPicture(PICTURE, relay))).toBe("The image server answered 404");
        expect(asked.filter((address) => address === relayed(MIRROR))).toHaveLength(3);
    });
});
