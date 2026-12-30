import { afterAll, afterEach, beforeAll, beforeEach, describe, it, expect, vi } from "vitest";
import type { CardOption } from "../../../../shared/types";
import { addIdentityForTests } from "@/games/descriptions";
import { inventedIdentity } from "@/games/invented/description.testutil";
import { fileOf, markedPicture, outermostLines, PixelBitmap, softEdgedPicture, stubPixelCanvas } from "../pixelCanvas.testutil";
import { renderCardWithOverridesWorker } from "../cardCanvasWorker";
import { FaceSourceError, faceSource, loadSource, preparedFaceStands, renderCardFace } from "./cardRender";
import { faceKey, pickFaceImage, type FaceImage, type FaceJob, type FaceRenderSettings } from "./cardFace";
import { resolutionsToTry } from "./resolution";

vi.mock("../cardCanvasWorker", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../cardCanvasWorker")>()),
    renderCardWithOverridesWorker: vi.fn(),
}));

describe("resolutions a card is tried at", () => {
    it("starts at the chosen one and steps down for real, never scaling up", () => {
        expect(resolutionsToTry(4400)).toEqual([4400, 3600, 2400, 1800, 1200, 900, 600, 300]);
        expect(resolutionsToTry(900)).toEqual([900, 600, 300]);
        expect(resolutionsToTry(1100)).toEqual([1100, 900, 600, 300]);
        expect(resolutionsToTry(300)).toEqual([300]);
    });
    it("marks unreadable images as source errors, which are not retried at lower resolutions", () => {
        const e = new FaceSourceError("No image source");
        expect(e).toBeInstanceOf(Error);
        expect(e.name).toBe("FaceSourceError");
    });
});

describe("the picture an export draws a card from", () => {
    const RELAY = "https://relay.example/?url=";
    const PLAIN = "https://cards.scryfall.io/png/front/a/b/abc.png";
    const at = (file: string) => `https://pictures.lantern-tide.example/cards/${file}.webp`;
    const settings = {
        dpi: 600, withBleedSourceAmount: 3.175, cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5, apiBase: "", serverAvailable: false, relayUrl: RELAY,
        sourceSettings: { withBleedTargetMode: "global", withBleedTargetAmount: 3.175, noBleedTargetMode: "global", noBleedTargetAmount: 1 },
    } as FaceRenderSettings;
    const jobFor = (image: Partial<FaceImage>, card: Partial<CardOption> = {}, over: Partial<FaceRenderSettings> = {}) => ({
        card: { uuid: "c", name: "c", order: 0, isUserUpload: false, imageId: image.sourceUrl ?? "upload", hasBuiltInBleed: false, ...card }, image,
        settings: { ...settings, ...over }, targetBleedMm: 3, width: 10, height: 10, encoding: { kind: "lossless" },
    }) as FaceJob;
    const pictureOf = async (job: FaceJob) => (await loadSource(job)) as unknown as PixelBitmap;

    let answers: Record<string, Blob | number>;
    let asked: string[];
    let remove: () => void;
    beforeAll(() => { remove = addIdentityForTests(inventedIdentity); });
    afterAll(() => remove());
    beforeEach(() => {
        asked = [];
        stubPixelCanvas();
        vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
            asked.push(String(input));
            const answer = answers[String(input)];
            if (answer === undefined) throw new TypeError("Failed to fetch");
            return typeof answer === "number" ? { ok: false, status: answer } : { ok: true, status: 200, blob: async () => answer };
        }));
    });
    afterEach(() => vi.unstubAllGlobals());

    it("is the file kept here, or the one at its address, or the one behind the relay", async () => {
        answers = { [PLAIN]: fileOf(markedPicture(63, 88)), [RELAY + encodeURIComponent(at("HB1-001"))]: fileOf(markedPicture(63, 88)) };
        expect((await pictureOf(jobFor({ originalBlob: fileOf(markedPicture(6, 8)), sourceUrl: PLAIN }))).width).toBe(6);
        expect(asked).toEqual([]);
        expect((await pictureOf(jobFor({ sourceUrl: PLAIN }))).corners).toBe("ABCD");
        expect((await pictureOf(jobFor({ sourceUrl: at("HB1-001") }))).corners).toBe("ABCD");
        expect(asked).toEqual([PLAIN, RELAY + encodeURIComponent(at("HB1-001"))]);
    });

    it("says in the export's words what is wrong with it, always as a fault of the picture", async () => {
        const words = async (image: Partial<FaceImage>, over: Partial<FaceRenderSettings> = {}) => {
            const error = await loadSource(jobFor(image, {}, over)).then(() => null, (e: unknown) => e as Error);
            expect(error).toBeInstanceOf(FaceSourceError);
            return error!.message;
        };
        answers = { [PLAIN]: 404, "https://assets.tcgdex.net/a": new Blob(["\n"]), "https://assets.tcgdex.net/b": new Blob(["<html>"], { type: "text/html" }) };
        expect(await words({})).toBe("No image source");
        expect(await words({ sourceUrl: at("HB1-001") }, { relayUrl: null })).toBe("No image source");
        expect(await words({ sourceUrl: PLAIN })).toBe("The image server answered 404");
        expect(await words({ sourceUrl: "https://assets.tcgdex.net/nobody" })).toBe("The image could not be downloaded");
        expect(await words({ sourceUrl: "https://assets.tcgdex.net/a" })).toBe("The image file could not be decoded");
        expect(await words({ sourceUrl: "https://assets.tcgdex.net/b" })).toBe("The image file could not be decoded");
        expect(await words({ originalBlob: new Blob(["\n"]) })).toBe("The image file could not be decoded");
    });

    it("is asked for once each time a face is drawn: a face that fails is drawn twice, and so asked for twice", async () => {
        answers = { [PLAIN]: 404 };
        for (const sourceUrl of [PLAIN, "https://assets.tcgdex.net/nobody"]) {
            asked = [];
            await expect(loadSource(jobFor({ sourceUrl }))).rejects.toBeInstanceOf(FaceSourceError);
            expect(asked).toEqual([sourceUrl]);
            await expect(loadSource(jobFor({ sourceUrl }, { isUserUpload: true }))).rejects.toBeInstanceOf(FaceSourceError);
            expect(asked).toEqual([sourceUrl, sourceUrl]);
        }
    });

    const japanese = { cardWidthMm: 59, cardHeightMm: 86, cardCornerRadiusMm: 3 };
    // Corners clockwise from the top left: ABCD as it was saved, DABC with its top at the right
    for (const [what, file, saved, over, corners, whole] of [
        ["a landscape front is turned", "HB1-020", [88, 63], {}, "DABC", false],
        ["and its portrait back is not", "HB1-020_back", [63, 88], {}, "ABCD", false],
        ["a landscape card saved upright is not", "HB1-011", [63, 88], {}, "ABCD", false],
        ["a file 4 % off the card's shape is turned, then filled", "HB1-010", [88, 63], japanese, "DABC", false],
        ["or shown whole", "HB1-010", [88, 63], { ...japanese, pictureFit: "whole" }, "DABC", true],
        ["a portrait file on a landscape card goes the other way", "HB1-001", [63, 88], { cardWidthMm: 88, cardHeightMm: 63 }, "BCDA", false],
    ] as [string, string, [number, number], Partial<FaceRenderSettings>, string, boolean][]) {
        it(what, async () => {
            answers = { [RELAY + encodeURIComponent(at(file))]: fileOf(markedPicture(...saved)) };
            const job = jobFor({ sourceUrl: at(file) }, {}, over);
            const picture = await pictureOf(job);
            expect(picture.corners).toBe(corners);
            // What follows sees a picture that lies like the card
            expect((picture.width - picture.height) * (job.settings.cardWidthMm - job.settings.cardHeightMm)).toBeGreaterThan(0);
            expect(faceSource(job, picture)).toEqual({ hasBuiltInBleed: false, existingBleedMm: 0, whole });
        });
    }

    it("an upload is never turned, nor a landscape picture of a source that says nothing", async () => {
        answers = { [PLAIN]: fileOf(markedPicture(88, 63)) };
        expect((await pictureOf(jobFor({ originalBlob: fileOf(markedPicture(88, 63)) }))).corners).toBe("ABCD");
        expect((await pictureOf(jobFor({ sourceUrl: PLAIN }))).corners).toBe("ABCD");
    });

    it("has solid edges: a file whose outermost lines are see-through would print the paper at the cut", async () => {
        answers = { [PLAIN]: fileOf(softEdgedPicture(63, 88)), [RELAY + encodeURIComponent(at("HB1-010"))]: fileOf(softEdgedPicture(88, 63)) };
        for (const job of [jobFor({ sourceUrl: PLAIN }), jobFor({ originalBlob: fileOf(softEdgedPicture(63, 88)) }), jobFor({ sourceUrl: at("HB1-010") })]) {
            const picture = await pictureOf(job);
            expect([picture.width, picture.height]).toEqual([63, 88]);
            expect(outermostLines(picture).join("")).not.toMatch(/[ ~]/);
        }
    });

    it("one picture turned for an upright card and lying on a landscape one are two faces", () => {
        const image = { sourceUrl: at("HB1-010") };
        expect(faceKey(jobFor(image))).not.toBe(faceKey(jobFor(image, {}, { cardWidthMm: 88, cardHeightMm: 63 })));
    });
});

describe("when an export takes the picture the page prepared", () => {
    const settings = {
        dpi: 900, bleedEdge: true, bleedEdgeWidthMm: 1, withBleedSourceAmount: 3.175,
        cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5,
    } as FaceRenderSettings;
    const card = (extra: Partial<CardOption> = {}): CardOption =>
        ({ uuid: "c", name: "c", order: 0, isUserUpload: true, imageId: "picture-std", ...extra }) as CardOption;
    /** A record as the page wrote it before the card size could change (no card key), read as the export reads records */
    const earlier = (sourceWidth: number, sourceHeight: number, hadBleed: boolean, extra: Record<string, unknown> = {}) => pickFaceImage({
        exportBlob: new Blob(["export"]), exportDpi: 900, exportBleedWidth: 1, generatedBleedMode: "generate",
        generatedHasBuiltInBleed: hadBleed, sourceWidth, sourceHeight, ...extra,
    });
    const stands = (image: ReturnType<typeof earlier>, hasBuiltInBleed: boolean, s: FaceRenderSettings = settings) =>
        preparedFaceStands({ card: card({ hasBuiltInBleed }), image, settings: s });

    it("the record's bleed mode reaches the export", () => {
        expect(earlier(745, 1040, false)?.generatedBleedMode).toBe("generate");
    });

    it("an ordinary picture prepared before the card size could change is taken as it is", () => {
        expect(stands(earlier(745, 1040, false), false)).toBe(true);
        expect(stands(earlier(816, 1110, true), true)).toBe(true);
        expect(stands(earlier(1104, 1616, false), false)).toBe(true);
        expect(stands(earlier(0, 0, false), false)).toBe(true);
    });

    it("one that is placed differently now is drawn from its source, as an export above the prepared resolution draws it", () => {
        // Another shape that was drawn as if it carried bleed
        expect(stands(earlier(1000, 1000, true), true)).toBe(false);
        // Declared with bleed but the card's own shape
        expect(stands(earlier(744, 1039, true), true)).toBe(false);
        // Between 0.5 % and 2 % off its shape, laid edge to edge
        expect(stands(earlier(826, 1110, true), true)).toBe(false);
        expect(stands(earlier(600, 825, false, { generatedBleedMode: "none", exportBleedWidth: 0 }), false)).toBe(false);
        // The same pictures prepared since
        for (const [w, h] of [[1000, 1000], [744, 1039], [826, 1110]]) {
            expect(stands(earlier(w, h, true, { generatedCardKey: "" }), true)).toBe(true);
        }
    });

    it("nor one shown whole that was prepared with its see-through corners left open", () => {
        const whole = { ...settings, cardWidthMm: 59, cardHeightMm: 86, cardCornerRadiusMm: 3, pictureFit: "whole" } as FaceRenderSettings;
        expect(stands(earlier(745, 1040, false, { generatedCardKey: "c59x86r3|whole" }), false, whole)).toBe(false);
        expect(stands(earlier(745, 1040, false, { generatedCardKey: "c59x86r3|whole+corners" }), false, whole)).toBe(true);
    });

    it("a picture prepared at another resolution, or for another card, is never taken", () => {
        expect(stands(earlier(745, 1040, false, { exportDpi: 600 }), false)).toBe(false);
        expect(stands(earlier(745, 1040, false), false, { ...settings, cardWidthMm: 70, cardHeightMm: 120, cardCornerRadiusMm: 3 })).toBe(false);
    });
});

describe("adjustments rendered ahead", () => {
    const plain = (letter: string, width: number, height: number) => fileOf(new PixelBitmap(Array<string>(height).fill(letter.repeat(width))));
    const settings = { dpi: 900, cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5 } as FaceRenderSettings;
    const jobWith = (effectBlob: Blob) => ({
        card: { uuid: "c", name: "c", order: 0, isUserUpload: true, imageId: "picture-std", hasBuiltInBleed: false, overrides: { brightness: 10 } },
        image: pickFaceImage({ exportBlob: plain("p", 20, 28), exportDpi: 900, exportBleedWidth: 1, generatedBleedMode: "generate", generatedHasBuiltInBleed: false }),
        settings, targetBleedMm: 1, width: 20, height: 28, encoding: { kind: "lossless" }, effectBlob,
    }) as FaceJob;
    const drawn = async (job: FaceJob) => (await renderCardFace(job)).transferToImageBitmap() as unknown as PixelBitmap;

    beforeEach(() => {
        stubPixelCanvas();
        vi.stubGlobal("ImageBitmap", PixelBitmap);
        vi.mocked(renderCardWithOverridesWorker).mockReset().mockImplementation(async () => plain("f", 20, 28));
    });
    afterEach(() => vi.unstubAllGlobals());

    it("are printed when they have the size of the prepared picture", async () => {
        expect((await drawn(jobWith(plain("e", 20, 28)))).rows).toEqual(Array(28).fill("e".repeat(20)));
        expect(renderCardWithOverridesWorker).not.toHaveBeenCalled();
    });

    it("are rendered again on a darkened card: they were made from the picture without its darkening", async () => {
        const job = jobWith(plain("e", 20, 28));
        const darkened = { ...job, settings: { ...settings, darkenMode: "darken-all", darkenApplyToUploads: true }, image: { ...job.image, source: "upload-library", exportBlobDarkenAll: plain("d", 20, 28) } } as FaceJob;
        expect((await drawn(darkened)).rows).toEqual(Array(28).fill("f".repeat(20)));
        expect(vi.mocked(renderCardWithOverridesWorker).mock.calls[0][0]).toMatchObject({ rows: Array(28).fill("d".repeat(20)) });
    });

    it("have no holo effect in print only when the card disables it for export", async () => {
        const printedWith = async (overrides: CardOption["overrides"]) => {
            const job = jobWith(plain("e", 20, 28));
            await drawn({ ...job, effectBlob: undefined, card: { ...job.card, overrides } });
            return vi.mocked(renderCardWithOverridesWorker).mock.lastCall![1];
        };
        expect(await printedWith({ holoEffect: "stars", brightness: 10 })).toMatchObject({ holoEffect: "stars", brightness: 10 });
        expect(await printedWith({ holoEffect: "stars", brightness: 10, holoExportMode: "static" })).toMatchObject({ holoEffect: "stars" });
        expect(await printedWith({ holoEffect: "stars", brightness: 10, holoExportMode: "none" })).toMatchObject({ holoEffect: "none", brightness: 10 });
    });

    it("are rendered again when they were made at another resolution or bleed", async () => {
        for (const [width, height] of [[15, 21], [18, 26], [26, 37]]) {
            expect((await drawn(jobWith(plain("e", width, height)))).rows).toEqual(Array(28).fill("f".repeat(20)));
        }
    });
});
