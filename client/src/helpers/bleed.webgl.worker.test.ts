/**
 * The import worker with real messages, up to what it gives the renderer: where
 * it loads a picture from, what it keeps, and how the picture lies. The
 * drawing itself is replaced (it needs a video card).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addIdentityForTests } from "@/games/descriptions";
import { inventedIdentity } from "@/games/invented/description.testutil";
import { cutCornersPicture, fileOf, markedPicture, outermostLines, softEdgedPicture, stubPixelCanvas, type PixelBitmap } from "./pixelCanvas.testutil";

const kept = vi.hoisted(() => new Map<string, { url: string; blob: Blob; cachedAt: number }>());
const drawn = vi.hoisted(() => [] as { by: "bleed" | "direct"; corners: string; width: number; height: number; bleedMm: number }[]);
const pictures = vi.hoisted(() => [] as PixelBitmap[]);
vi.mock("../db", () => ({
    db: {
        imageCache: {
            get: async (key: string) => kept.get(key),
            put: async (record: { url: string; blob: Blob; cachedAt: number }) => { kept.set(record.url, record); },
            update: async () => 1,
        },
    },
}));
vi.mock("./webglImageProcessing", () => {
    const draw = (by: "bleed" | "direct") => async (picture: PixelBitmap, bleedMm: number) => {
        if (picture.closed) throw new Error("The bitmap drawn is closed");
        pictures.push(picture);
        drawn.push({ by, corners: picture.corners, width: picture.width, height: picture.height, bleedMm });
        return { exportBlob: new Blob(["drawn"]) };
    };
    return { BLANK_FILL: {}, renderFillFor: () => ({}), processCardImageWebGL: draw("bleed"), processExistingBleedWebGL: draw("direct") };
});

const RELAY = "https://relay.example/?url=";
const at = (file: string) => `https://pictures.lantern-tide.example/cards/${file}.webp`;
const PLAIN = "https://cards.scryfall.io/png/front/a/b/abc.png";
const picture = (width: number, height: number, inside?: number) => fileOf(markedPicture(width, height, inside));
const standard = { cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5 };

let files: Record<string, Blob>;
let asked: string[];
type Answer = { error?: string; sourceWidth?: number; sourceHeight?: number; imageCacheHit?: boolean };

/** What the worker answers to a message. */
async function prepared(message: Record<string, unknown>): Promise<Answer> {
    const answer = new Promise<Answer>((resolve) => { vi.spyOn(self, "postMessage").mockImplementation((data: Answer) => resolve(data)); });
    await (self.onmessage as unknown as (e: { data: unknown }) => Promise<void>)({
        data: { uuid: "1", unit: "mm", apiBase: "", serverAvailable: false, relayUrl: RELAY, dpi: 600, bleedMode: "generate", bleedEdgeWidth: 0, ...standard, ...message },
    });
    return answer;
}

let remove: () => void;
beforeAll(async () => {
    remove = addIdentityForTests(inventedIdentity);
    await import("./bleed.webgl.worker");
});
afterAll(() => {
    remove();
    self.onmessage = null;
});
beforeEach(() => {
    kept.clear();
    drawn.length = 0;
    pictures.length = 0;
    asked = [];
    stubPixelCanvas();
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
        const from = String(input);
        asked.push(from);
        const file = files[from.startsWith(RELAY) ? decodeURIComponent(from.slice(RELAY.length)) : from];
        return file ? { ok: true, status: 200, blob: async () => file } : { ok: false, status: 404 };
    }));
    vi.spyOn(console, "log").mockImplementation(() => { });
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("where the import worker gets a picture", () => {
    it("is its own address, or the relay for a source behind it; the file is kept under the picture's own address", async () => {
        files = { [PLAIN]: picture(252, 352), [at("HB1-001")]: picture(252, 352) };
        expect((await prepared({ url: PLAIN })).error).toBeUndefined();
        expect((await prepared({ url: at("HB1-001") })).error).toBeUndefined();
        expect(asked).toEqual([PLAIN, RELAY + encodeURIComponent(at("HB1-001"))]);
        expect([...kept.keys()]).toEqual(["scry:/png/front/a/b/abc.png :600:0.00 ", `${at("HB1-001")}:600:0.00 `]);

        expect((await prepared({ url: at("HB1-001") })).imageCacheHit).toBe(true);
        expect(asked).toHaveLength(2);
    });

    it("a picture wrapped by the server's proxy, or a community picture, is kept under the key it always had", async () => {
        const server = { apiBase: "http://localhost:3001", serverAvailable: true, relayUrl: "http://localhost:3001/api/relay?url=" };
        files = { [PLAIN]: picture(252, 352), "http://localhost:3001/api/cards/images/mpc?id=abc": picture(252, 352) };
        await prepared({ ...server, url: `http://localhost:51234/api/cards/images/proxy?url=${encodeURIComponent(PLAIN)}` });
        await prepared({ ...server, url: "http://localhost:51234/api/cards/images/mpc?id=abc" });
        expect(asked).toEqual([PLAIN, "http://localhost:3001/api/cards/images/mpc?id=abc"]);
        expect([...kept.keys()]).toEqual(["scry:/png/front/a/b/abc.png :600:0.00 ", "mpc:abc :600:0.00 "]);
    });

    it("is nowhere for a source behind a relay this site does not have: nobody is asked", async () => {
        expect((await prepared({ url: at("HB1-001"), relayUrl: null })).error).toBe("This image needs the Deckcut server.");
        expect(asked).toEqual([]);
    });
});

describe("a picture whose outermost lines are see-through", () => {
    for (const [what, message] of [
        ["with its bleed generated", { bleedEdgeWidth: 3, hasBuiltInBleed: false }],
        ["without bleed", { bleedMode: "none", hasBuiltInBleed: false }],
        ["with its own bleed kept", { bleedEdgeWidth: 3.175, hasBuiltInBleed: true, existingBleedMm: 3.175 }],
        // Cut from the corrected picture: a trim narrower than the soft lines would leave some of them
        ["with its own bleed trimmed", { bleedEdgeWidth: 3.1, hasBuiltInBleed: true, existingBleedMm: 3.175 }],
    ] as const) {
        it(`is drawn with solid edges, ${what}`, async () => {
            const size: [number, number] = message.hasBuiltInBleed ? [277, 377] : [252, 352];
            files = { [PLAIN]: fileOf(softEdgedPicture(...size)) };
            expect((await prepared({ url: PLAIN, ...message })).error).toBeUndefined();
            expect(pictures).toHaveLength(1);
            expect(outermostLines(pictures[0]).join("")).not.toMatch(/[ ~]/);
        });
    }
});

describe("a picture with see-through corners", () => {
    it("has them filled when it is laid edge to edge, with no bleed generated around it", async () => {
        files = { [PLAIN]: fileOf(cutCornersPicture(252, 352, 14)) };
        expect((await prepared({ url: PLAIN, bleedMode: "none", hasBuiltInBleed: false })).error).toBeUndefined();
        expect(drawn[0].by).toBe("direct");
        expect(new Set(pictures[0].rows.join(""))).toEqual(new Set(["."]));
    });

    it("keeps them clear in a picture of the person's own where they are a shape", async () => {
        const picture = cutCornersPicture(252, 352, 40);
        files = { [PLAIN]: fileOf(picture) };
        const direct = { url: PLAIN, bleedMode: "none", hasBuiltInBleed: false };
        await prepared({ ...direct, isPersons: true });
        await prepared(direct);
        expect(pictures[0].rows).toEqual(picture.rows);
        expect(new Set(pictures[1].rows.join(""))).toEqual(new Set(["."]));
        // Corners as rounded as the card's own are no shape of the picture's
        await prepared({ ...direct, isPersons: true, cardCornerRadiusMm: 9 });
        expect(new Set(pictures[2].rows.join(""))).toEqual(new Set(["."]));
    });

    it("is given to the bleed as it is: the render fills them at the resolution it prints at", async () => {
        const picture = cutCornersPicture(252, 352, 14);
        files = { [PLAIN]: fileOf(picture) };
        expect((await prepared({ url: PLAIN, hasBuiltInBleed: false })).error).toBeUndefined();
        expect(drawn[0].by).toBe("bleed");
        expect(pictures[0].rows).toEqual(picture.rows);
    });
});

describe("how the picture the import worker draws lies", () => {
    const japanese = { cardWidthMm: 59, cardHeightMm: 86, cardCornerRadiusMm: 3 };
    // Corners clockwise from the top left: ABCD as it was saved, DABC with its top at the right
    for (const [what, file, saved, card, corners, size] of [
        ["a landscape front is turned", "HB1-020", [352, 252], standard, "DABC", [252, 352]],
        ["and its portrait back is not", "HB1-020_back", [252, 352], standard, "ABCD", [252, 352]],
        ["a landscape card saved upright is not", "HB1-011", [252, 352], standard, "ABCD", [252, 352]],
        ["a file 4 % off the card's shape is turned", "HB1-010", [352, 252], japanese, "DABC", [252, 352]],
        ["a portrait file on a landscape card goes the other way", "HB1-001", [252, 352], { ...standard, cardWidthMm: 88, cardHeightMm: 63 }, "BCDA", [352, 252]],
    ] as const) {
        for (const bleedMm of [0, 3]) {
            it(`${what}, with ${bleedMm} mm of bleed`, async () => {
                files = { [at(file)]: picture(saved[0], saved[1]) };
                const answer = await prepared({ url: at(file), bleedEdgeWidth: bleedMm, hasBuiltInBleed: false, ...card });
                expect(answer.error).toBeUndefined();
                expect(drawn).toEqual([{ by: "bleed", corners, width: size[0], height: size[1], bleedMm }]);
                // The size kept on the record is the turned one; the file is kept as it came
                expect([answer.sourceWidth, answer.sourceHeight]).toEqual(size);
                expect(kept.get(`${at(file)}:600:${bleedMm.toFixed(2)} `)!.blob).toBe(files[at(file)]);
            });
        }
    }

    // A picture with bleed of its own has it cut in some of the ways: from the turned picture, not from the file again
    for (const [what, message, by, corners, size] of [
        ["cut away, for no bleed", { bleedMode: "none", bleedEdgeWidth: 0 }, "direct", "dabc", [251, 351]],
        ["cut to the card, for a bleed of 0", { bleedMode: "generate", bleedEdgeWidth: 0 }, "direct", "dabc", [251, 351]],
        ["kept as it is", { bleedMode: "generate", bleedEdgeWidth: 3.175 }, "direct", "DABC", [277, 377]],
        ["made wider", { bleedMode: "generate", bleedEdgeWidth: 5 }, "bleed", "DABC", [277, 377]],
        ["kept by the card's own choice, narrower", { bleedMode: "existing", bleedEdgeWidth: 0 }, "direct", "dabc", [251, 351]],
    ] as const) {
        it(`a turned picture with bleed of its own: ${what}`, async () => {
            files = { [at("HB1-010")]: picture(377, 277, 13), [PLAIN]: picture(277, 377, 13) };
            const bleed = { hasBuiltInBleed: true, existingBleedMm: 3.175, ...message };
            const answer = await prepared({ url: at("HB1-010"), ...bleed });
            expect(answer.error).toBeUndefined();
            expect(drawn).toEqual([{ by, corners, width: size[0], height: size[1], bleedMm: message.bleedEdgeWidth }]);
            // The same as a picture that was saved upright, but for the turn
            await prepared({ url: PLAIN, ...bleed });
            expect(drawn[1]).toEqual({ ...drawn[0], corners: corners === "dabc" ? "abcd" : "ABCD" });
        });
    }

    it("a landscape picture of a source that says nothing about turning stays as it is", async () => {
        files = { [PLAIN]: picture(352, 252) };
        const answer = await prepared({ url: PLAIN, hasBuiltInBleed: false });
        expect(drawn).toEqual([{ by: "bleed", corners: "ABCD", width: 352, height: 252, bleedMm: 0 }]);
        expect([answer.sourceWidth, answer.sourceHeight]).toEqual([352, 252]);
    });
});
