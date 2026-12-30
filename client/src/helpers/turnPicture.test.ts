import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addIdentityForTests, gameIdentity } from "@/games/descriptions";
import { inventedIdentity, lanternIndex } from "@/games/invented/description.testutil";
import { cardSizePreset } from "./cardSize";
import { markedPicture, stubPixelCanvas, PixelBitmap } from "./pixelCanvas.testutil";
import { declaredTurn, turnBitmap, turnFor } from "./turnPicture";

const portrait = cardSizePreset("standard")!;
const japanese = cardSizePreset("japanese")!;
const landscape = { widthMm: 88, heightMm: 63 };
const PICTURE = "https://pictures.lantern-tide.example/cards/HB1-010.webp";

let remove: () => void;
beforeAll(() => { remove = addIdentityForTests(inventedIdentity); });
afterAll(() => remove());

describe("how far a picture is turned", () => {
    it("a landscape file lies on a portrait card turned as its source says, a portrait one stays", () => {
        expect(turnFor(PICTURE, { width: 880, height: 630 }, portrait)).toBe(90);
        expect(turnFor(PICTURE, { width: 630, height: 880 }, portrait)).toBe(0);
    });

    it("a portrait file goes the other way on a landscape card, a landscape one stays", () => {
        expect(turnFor(PICTURE, { width: 630, height: 880 }, landscape)).toBe(270);
        expect(turnFor(PICTURE, { width: 880, height: 630 }, landscape)).toBe(0);
    });

    it("each way round for a source that turns its files the other way", () => {
        const removeOther = addIdentityForTests({
            ...inventedIdentity, id: "other", name: "Other",
            sources: [{ ...lanternIndex, id: "other", hosts: ["other.example"], owns: (address) => address.startsWith("https://other.example/"), turnsLandscape: 270 }],
        });
        expect(turnFor("https://other.example/1.png", { width: 880, height: 630 }, portrait)).toBe(270);
        expect(turnFor("https://other.example/1.png", { width: 630, height: 880 }, landscape)).toBe(90);
        removeOther();
    });

    it("the exact shapes do not matter: a file 4 % off the card is turned too", () => {
        expect(turnFor(PICTURE, { width: 880, height: 630 }, japanese)).toBe(90);
        expect(turnFor(PICTURE, { width: 1000, height: 999 }, japanese)).toBe(90);
    });

    it("a square picture or a square card is never turned", () => {
        expect(turnFor(PICTURE, { width: 700, height: 700 }, portrait)).toBe(0);
        expect(turnFor(PICTURE, { width: 880, height: 630 }, { widthMm: 70, heightMm: 70 })).toBe(0);
    });

    it("another address of the same picture is turned alike", () => {
        expect(turnFor(lanternIndex.alternatives!(PICTURE)[0], { width: 880, height: 630 }, portrait)).toBe(90);
    });

    it("nothing else is ever turned: a source that declares nothing, an upload, a card back, another site", () => {
        for (const address of [
            "https://cards.scryfall.io/png/front/a/b/abc.png", "https://assets.tcgdex.net/en/base/base1/4/high.webp", "https://example.org/a.png",
            "/api/cards/images/mpc?id=1AbCdEfGhIjKlMnOpQrStUvWxYz012345", "blob:http://localhost/1", "a3f5".repeat(16), "cardback_builtin_mtg", "", undefined,
        ]) {
            expect(turnFor(address, { width: 880, height: 630 }, portrait), String(address)).toBe(0);
            expect(declaredTurn(address), String(address)).toBeUndefined();
        }
        expect(["mtg", "pokemon"].flatMap((game) => gameIdentity(game).sources).map((source) => source.turnsLandscape)).toEqual([undefined, undefined, undefined]);
    });
});

describe("a bitmap turned", () => {
    beforeEach(() => stubPixelCanvas());
    afterEach(() => vi.unstubAllGlobals());
    const turned = async (picture: PixelBitmap, degrees: 0 | 90 | 270) => (await turnBitmap(picture as unknown as ImageBitmap, degrees)) as unknown as PixelBitmap;

    it("by 90 has its top at the right, by 270 at the left, and keeps every pixel", async () => {
        const picture = () => new PixelBitmap(["ABC", "DEF"]);
        expect((await turned(picture(), 90)).rows).toEqual(["DA", "EB", "FC"]);
        expect((await turned(picture(), 270)).rows).toEqual(["CF", "BE", "AD"]);
        expect((await turned(await turned(picture(), 90), 270)).rows).toEqual(picture().rows);
    });

    it("closes the one it replaces", async () => {
        const picture = markedPicture(8, 6);
        const result = await turned(picture, 90);
        expect([result.width, result.height, result.corners]).toEqual([6, 8, "DABC"]);
        expect(picture.closed).toBe(true);
        expect(result.closed).toBe(false);
    });

    it("is the same one, open, when there is nothing to turn", async () => {
        const picture = markedPicture(8, 6);
        expect(await turned(picture, 0)).toBe(picture);
        expect(picture.closed).toBe(false);
    });
});
