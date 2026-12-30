import { describe, it, expect } from "vitest";
import type { CardOption } from "../../../shared/types";
import {
    currentPlacement, earlierPlacement, earlierPreparationStands, preparedBeforeCardKey, samePlacement, type EarlierPictureRecord,
} from "./earlierPreparation";
import { classifyPicture } from "./cardDimensions";
import { expectedRenderKey, preparedRenderKey } from "./bleedFill";
import { AUTO_UPLOAD_SUFFIX, preparedReadingIsCurrent } from "./imageSpecs";

const STANDARD = { withBleedSourceAmount: 3.175, cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5 };
const TAROT = { withBleedSourceAmount: 3.175, cardWidthMm: 70, cardHeightMm: 120, cardCornerRadiusMm: 3 };
const CARD = { widthMm: 63, heightMm: 88 };

const card = (extra: Partial<CardOption> = {}): CardOption =>
    ({ uuid: "c", name: "c", order: 0, isUserUpload: true, imageId: "picture-std", projectId: "p1", ...extra }) as CardOption;

/** A record as the app wrote them before the card size could change: no card key. */
const earlier = (
    sourceWidth: number | undefined, sourceHeight: number | undefined, hadBleed: boolean,
    mode: "generate" | "none" | "existing" = "generate", bleedMm = 1,
): EarlierPictureRecord => ({
    sourceWidth, sourceHeight, generatedHasBuiltInBleed: hadBleed, generatedBleedMode: mode, exportBleedWidth: bleedMm,
});

/** The card as it was when its picture was prepared: flagged as the record says. */
const stands = (image: EarlierPictureRecord, extra: Partial<CardOption> = {}, settings = STANDARD) =>
    earlierPreparationStands(card({ hasBuiltInBleed: image.generatedHasBuiltInBleed, ...extra }), settings, image);

describe("where a picture was placed then and is placed now", () => {
    it("a print-ready picture trimmed to the bleed asked for: the same pixels, edge to edge", () => {
        const shape = classifyPicture(816, 1110, CARD, true);
        const base = { mode: "generate" as const, targetBleedMm: 1, existingBleedMm: 3.175, width: 816, height: 1110, card: CARD };
        const then = earlierPlacement({ ...base, hadBleed: true });
        const now = currentPlacement({ ...base, declared: true, shape, whole: false });
        // 2.175 mm of a 94.35 mm tall picture of 1110 pixels
        expect(then).toEqual({ route: "direct", trimPx: 26, cropped: false });
        expect(now).toEqual(then);
        expect(samePlacement(then, now)).toBe(true);
    });

    it("more bleed asked for than the picture carries: its own bleed kept, then and now", () => {
        const shape = classifyPicture(816, 1110, CARD, true);
        const base = { mode: "generate" as const, targetBleedMm: 5, existingBleedMm: 3.175, width: 816, height: 1110, card: CARD };
        expect(earlierPlacement({ ...base, hadBleed: true })).toEqual({ route: "extend", ownBleedMm: 3.175 });
        expect(currentPlacement({ ...base, declared: true, shape, whole: false })).toEqual({ route: "extend", ownBleedMm: 3.175 });
    });

    it("a picture without bleed covers the card and has its bleed generated, then and now, whatever its shape", () => {
        for (const [w, h] of [[745, 1040], [600, 825], [1000, 1000]]) {
            const base = { mode: "generate" as const, targetBleedMm: 1, existingBleedMm: 0, width: w, height: h, card: CARD };
            expect(earlierPlacement({ ...base, hadBleed: false })).toEqual({ route: "cover" });
            expect(currentPlacement({ ...base, declared: false, shape: classifyPicture(w, h, CARD, false), whole: false })).toEqual({ route: "cover" });
        }
    });

    it("laid edge to edge, a picture off its face's shape was stretched and is now trimmed to it", () => {
        const base = { mode: "none" as const, targetBleedMm: 0, existingBleedMm: 0, width: 600, height: 825, card: CARD };
        const then = earlierPlacement({ ...base, hadBleed: false });
        const now = currentPlacement({ ...base, declared: false, shape: classifyPicture(600, 825, CARD, false), whole: false });
        expect(then).toEqual({ route: "direct", trimPx: 0, cropped: false });
        expect(now).toEqual({ route: "direct", trimPx: 0, cropped: true });
        expect(samePlacement(then, now)).toBe(false);
    });

    it("different routes, trims or kept bleeds are different placements", () => {
        expect(samePlacement({ route: "cover" }, { route: "direct", trimPx: 0, cropped: false })).toBe(false);
        expect(samePlacement({ route: "direct", trimPx: 26, cropped: false }, { route: "direct", trimPx: 0, cropped: false })).toBe(false);
        expect(samePlacement({ route: "extend", ownBleedMm: 3.175 }, { route: "extend", ownBleedMm: 3 })).toBe(false);
        expect(samePlacement({ route: "cover" }, { route: "whole" })).toBe(false);
        expect(samePlacement({ route: "cover" }, { route: "cover" })).toBe(true);
    });
});

describe("a picture prepared before the card size could change", () => {
    it("is told by its record having no card key", () => {
        expect(preparedBeforeCardKey(earlier(745, 1040, false))).toBe(true);
        expect(preparedBeforeCardKey({ ...earlier(745, 1040, false), generatedCardKey: "" })).toBe(false);
        // Never prepared: there is no picture to judge
        expect(preparedBeforeCardKey({ sourceWidth: 745, sourceHeight: 1040 })).toBe(false);
        expect(preparedBeforeCardKey(undefined)).toBe(false);
    });

    it("of another shape, drawn as if it carried bleed: not the picture drawn now", () => {
        // A square and a wide picture, read as "with bleed" by the earlier rule (any shape far from the card's):
        // trimmed and stretched onto the card then, covering it now
        expect(stands(earlier(1000, 1000, true))).toBe(false);
        expect(stands(earlier(1500, 1000, true))).toBe(false);
        expect(stands(earlier(1000, 1000, true, "none", 0))).toBe(false);
        expect(stands(earlier(1000, 1000, true, "generate", 5))).toBe(false);
        // Without bleed and laid edge to edge (the project adds no bleed): stretched then
        expect(stands(earlier(1000, 1000, false, "none", 0))).toBe(false);
    });

    it("declared with bleed but the card's own shape: not the picture drawn now", () => {
        // A card-shaped back kept in the library as "with bleed": 2.175 mm cut from every side and stretched then
        expect(stands(earlier(744, 1039, true))).toBe(false);
        expect(stands(earlier(744, 1039, true, "none", 0))).toBe(false);
        // (more bleed asked for than declared: its edge taken as bleed then, the whole picture on the card now)
        expect(stands(earlier(744, 1039, true, "generate", 5))).toBe(false);
    });

    it("between 0.5 % and 2 % off its shape and laid edge to edge: stretched then, trimmed now", () => {
        // 1.24 % off the shape of a card with bleed, cut down to 1 mm of it
        expect(classifyPicture(826, 1110, CARD, true)).toMatchObject({ shape: "card-with-bleed", exact: false });
        expect(stands(earlier(826, 1110, true))).toBe(false);
        expect(stands(earlier(826, 1110, true, "none", 0))).toBe(false);
        expect(stands(earlier(826, 1110, true, "existing", 3.175), { bleedMode: "existing", existingBleedMm: 3.175 })).toBe(false);
        // 1.59 % off the card's shape, in a project that adds no bleed
        expect(classifyPicture(600, 825, CARD, false)).toMatchObject({ shape: "card", exact: false });
        expect(stands(earlier(600, 825, false, "none", 0))).toBe(false);
    });

    it("that was never stretched is left alone, whatever its shape", () => {
        // Covering the card with generated bleed, then and now
        expect(stands(earlier(600, 825, false))).toBe(true);
        expect(stands(earlier(1000, 1000, false))).toBe(true);
        // Its own bleed kept at one scale and more generated around it, then and now
        expect(stands(earlier(826, 1110, true, "generate", 5))).toBe(true);
    });

    it("in an ordinary standard project: every picture stands", () => {
        const scans: [number, number][] = [[745, 1040], [672, 936], [488, 680]];
        const printReady: [number, number][] = [[816, 1110], [822, 1122], [825, 1125], [1632, 2220]];
        for (const [w, h] of scans) {
            expect(stands(earlier(w, h, false)), `${w}x${h} with bleed added`).toBe(true);
            expect(stands(earlier(w, h, false, "generate", 3.175)), `${w}x${h} with 1/8 inch added`).toBe(true);
            expect(stands(earlier(w, h, false, "none", 0)), `${w}x${h} without bleed`).toBe(true);
            // A scan the card never said anything about (its record keeps the one reading made)
            expect(stands(earlier(w, h, false), { hasBuiltInBleed: undefined }), `${w}x${h} unflagged`).toBe(true);
        }
        for (const [w, h] of printReady) {
            expect(stands(earlier(w, h, true)), `${w}x${h} trimmed to 1 mm`).toBe(true);
            expect(stands(earlier(w, h, true, "generate", 3.175)), `${w}x${h} kept whole`).toBe(true);
            expect(stands(earlier(w, h, true, "generate", 5)), `${w}x${h} extended`).toBe(true);
            expect(stands(earlier(w, h, true, "none", 0)), `${w}x${h} without bleed`).toBe(true);
            expect(stands(earlier(w, h, true, "existing", 3.175), { bleedMode: "existing", existingBleedMm: 3.175 }), `${w}x${h} as it is`).toBe(true);
        }
        // The backs that come with the app: one is not the card's shape and always covered it, the other is print-ready
        expect(stands(earlier(1104, 1616, false), { imageId: "cardback_builtin_mtg" })).toBe(true);
        expect(stands(earlier(3288, 4488, true), { imageId: "cardback_builtin_deckcut" })).toBe(true);
        // A picture that is not stored here: its size was looked for once and is not known
        expect(stands(earlier(0, 0, false))).toBe(true);
        expect(stands(earlier(0, 0, true))).toBe(true);
        expect(stands(earlier(undefined, undefined, true))).toBe(true);
    });

    it("is judged by the record: one made since always stands", () => {
        expect(stands({ ...earlier(1000, 1000, true), generatedCardKey: "" })).toBe(true);
        expect(stands({ ...earlier(744, 1039, true), generatedCardKey: "" })).toBe(true);
        expect(earlierPreparationStands(card(), STANDARD, undefined)).toBe(true);
        // A record that does not say how it was made is prepared again by the checks that compare those
        expect(stands({ sourceWidth: 1000, sourceHeight: 1000, generatedHasBuiltInBleed: true })).toBe(true);
    });

    it("for another card size, or shown whole, is already told apart by its key", () => {
        const square = earlier(1000, 1000, false);
        const c = card({ hasBuiltInBleed: false });
        expect(earlierPreparationStands(c, TAROT, square)).toBe(true);
        expect(preparedRenderKey(square)).not.toBe(expectedRenderKey(c, TAROT, square));
        const whole = { ...STANDARD, pictureFit: "whole" as const };
        expect(earlierPreparationStands(c, whole, square)).toBe(true);
        expect(preparedRenderKey(square)).not.toBe(expectedRenderKey(c, whole, square));
        // The standard card with pictures filling it: the key is the one records had before
        expect(preparedRenderKey(square)).toBe(expectedRenderKey(c, STANDARD, square));
    });

    it("of a card whose bleed is read from the picture: the reading and the placement are both compared", () => {
        const auto = (extra: Partial<CardOption> = {}) => card({ imageId: `library${AUTO_UPLOAD_SUFFIX}`, autoBleed: true, ...extra });
        // A square library picture prepared when any odd shape read as "with bleed", added to a project again
        const square = earlier(1000, 1000, true);
        expect(preparedReadingIsCurrent(auto(), STANDARD, square)).toBe(false);
        expect(earlierPreparationStands(auto(), STANDARD, square)).toBe(false);
        // A print-ready one reads the same and sits the same
        const ready = earlier(816, 1110, true);
        expect(preparedReadingIsCurrent(auto(), STANDARD, ready)).toBe(true);
        expect(earlierPreparationStands(auto(), STANDARD, ready)).toBe(true);
        // A scan, too
        expect(earlierPreparationStands(auto(), STANDARD, earlier(745, 1040, false))).toBe(true);
    });
});
