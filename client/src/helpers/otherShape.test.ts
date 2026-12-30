import { describe, it, expect } from "vitest";
import type { CardOption } from "../../../shared/types";
import { countOtherShapePictures, isBuiltInBackId } from "./otherShape";
import type { PreparedPictureRecord } from "./imageSpecs";

const STD = { withBleedSourceAmount: 3.175, cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5 };
const card = (uuid: string, imageId: string | undefined, extra: Partial<CardOption> = {}): CardOption =>
    ({ uuid, name: uuid, order: 0, isUserUpload: true, imageId, ...extra }) as CardOption;

const sizes: Record<string, PreparedPictureRecord> = {
    scan: { sourceWidth: 745, sourceHeight: 1040 },
    ready: { sourceWidth: 816, sourceHeight: 1110 },
    square: { sourceWidth: 1000, sourceHeight: 1000 },
    wide: { sourceWidth: 1400, sourceHeight: 1000 },
    unknown: {},
};
const imageFor = (id: string) => sizes[id];

describe("countOtherShapePictures", () => {
    it("counts nothing in a project of card-shaped pictures", () => {
        const cards = [card("a", "scan", { hasBuiltInBleed: false }), card("b", "ready", { hasBuiltInBleed: true }), card("c", "scan")];
        expect(countOtherShapePictures(cards, imageFor, STD)).toEqual({ pictures: 0, cards: 0, imageIds: [] });
    });

    it("counts each picture once and every card that shows it", () => {
        const cards = [
            card("a", "square"), card("b", "square"), card("c", "wide", { hasBuiltInBleed: true }), card("d", "scan"), card("e", undefined),
        ];
        expect(countOtherShapePictures(cards, imageFor, STD)).toEqual({ pictures: 2, cards: 3, imageIds: ["square", "wide"] });
    });

    it("follows the card size", () => {
        const cards = [card("a", "scan", { hasBuiltInBleed: false }), card("b", "square", { hasBuiltInBleed: false })];
        const tarot = { ...STD, cardWidthMm: 70, cardHeightMm: 120 };
        expect(countOtherShapePictures(cards, imageFor, tarot).pictures).toBe(2);
        const square = { ...STD, cardWidthMm: 70, cardHeightMm: 70 };
        expect(countOtherShapePictures(cards, imageFor, square)).toMatchObject({ pictures: 1, imageIds: ["scan"] });
    });

    it("compares a declared picture with what its card declares", () => {
        // A print-ready file used as "no bleed" is another shape; as "with bleed" it is the card's
        expect(countOtherShapePictures([card("a", "ready", { hasBuiltInBleed: false })], imageFor, STD).pictures).toBe(1);
        expect(countOtherShapePictures([card("a", "ready", { hasBuiltInBleed: true })], imageFor, STD).pictures).toBe(0);
        // The same picture declared both ways by two cards: one picture, one card counted
        const both = [card("a", "ready", { hasBuiltInBleed: false }), card("b", "ready", { hasBuiltInBleed: true })];
        expect(countOtherShapePictures(both, imageFor, STD)).toEqual({ pictures: 1, cards: 1, imageIds: ["ready"] });
    });

    it("never counts a picture whose size is not known yet, nor the blank back", () => {
        const cards = [card("a", "unknown", { hasBuiltInBleed: true }), card("b", "missing"), card("c", "cardback_builtin_blank")];
        expect(countOtherShapePictures(cards, imageFor, STD).pictures).toBe(0);
    });

    it("never counts the backs that come with the app, whatever their shape", () => {
        // The default back is 1104 x 1616: 4.6 % off the standard card, and drawn as such
        const records: Record<string, PreparedPictureRecord> = {
            cardback_builtin_mtg: { sourceWidth: 1104, sourceHeight: 1616 },
            cardback_builtin_deckcut: { sourceWidth: 1000, sourceHeight: 1000 },
            "cardback_3f2a": { sourceWidth: 1000, sourceHeight: 1000 },
        };
        const backs = [
            card("b1", "cardback_builtin_mtg", { linkedFrontId: "f1", hasBuiltInBleed: false }),
            card("b2", "cardback_builtin_mtg", { linkedFrontId: "f2", hasBuiltInBleed: false }),
            card("b3", "cardback_builtin_deckcut", { linkedFrontId: "f3" }),
            card("b4", "cardback_builtin_blank", { linkedFrontId: "f4" }),
        ];
        // A standard project with default backs reports nothing
        expect(countOtherShapePictures(backs, (id) => records[id], STD)).toEqual({ pictures: 0, cards: 0, imageIds: [] });
        // On any card size
        expect(countOtherShapePictures(backs, (id) => records[id], { ...STD, cardWidthMm: 70, cardHeightMm: 120 }).pictures).toBe(0);
        // A back the user added is the user's picture: counted like any other
        const own = [...backs, card("b5", "cardback_3f2a", { linkedFrontId: "f5", hasBuiltInBleed: false })];
        expect(countOtherShapePictures(own, (id) => records[id], STD)).toEqual({ pictures: 1, cards: 1, imageIds: ["cardback_3f2a"] });
        expect(isBuiltInBackId("cardback_builtin_mtg")).toBe(true);
        expect(isBuiltInBackId("cardback_3f2a")).toBe(false);
    });

    it("reads an automatic picture from its shape, whatever it was last prepared as", () => {
        const ready = { sourceWidth: 816, sourceHeight: 1110, generatedHasBuiltInBleed: true };
        for (const last of [true, false]) {
            expect(countOtherShapePictures([card("a", "x", { autoBleed: true })], () => ({ ...ready, generatedHasBuiltInBleed: last }), STD).pictures).toBe(0);
            expect(countOtherShapePictures([card("a", "x", { hasBuiltInBleed: last, autoBleed: true })], () => ready, STD).pictures).toBe(0);
        }
        // A card that is not automatic and has no flag yet is read as its picture was prepared
        expect(countOtherShapePictures([card("a", "x")], () => ({ ...ready, generatedHasBuiltInBleed: true }), STD).pictures).toBe(0);
        expect(countOtherShapePictures([card("a", "x")], () => ({ ...ready, generatedHasBuiltInBleed: false }), STD).pictures).toBe(1);
        // The same file declared "no bleed" by a person is another shape
        expect(countOtherShapePictures([card("a", "x", { hasBuiltInBleed: false, autoBleed: false })], () => ready, STD).pictures).toBe(1);
    });

    it("does not count a card-shaped picture that is kept as \"with bleed\"", () => {
        // A custom back is always stored as "with bleed"; one that is exactly the card's shape is not another shape
        const back = [card("b", "cardback_1700_abc", { hasBuiltInBleed: true, linkedFrontId: "f" })];
        expect(countOtherShapePictures(back, () => ({ sourceWidth: 745, sourceHeight: 1040 }), STD)).toEqual({ pictures: 0, cards: 0, imageIds: [] });
        expect(countOtherShapePictures(back, () => ({ sourceWidth: 827, sourceHeight: 1417 }), { ...STD, cardWidthMm: 70, cardHeightMm: 120 }).pictures).toBe(0);
        // A square one still is
        expect(countOtherShapePictures(back, () => ({ sourceWidth: 1000, sourceHeight: 1000 }), STD).pictures).toBe(1);
    });
});
