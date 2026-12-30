import { describe, it, expect, beforeEach } from "vitest";
import { faceKey, type FaceJob, type FaceRenderSettings } from "./pdf/cardFace";
import { expectedRenderKey, preparedRenderKey, renderKeyOf } from "./bleedFill";
import { preparedGeometryKey } from "./imageSpecs";
import { knownReach, rememberReach } from "./pdf/exportProbe";
import { computeCacheKey } from "./effectCache";
import { cardSizeKey } from "./cardSize";
import { addIdentityForTests } from "@/games/descriptions";
import { inventedIdentity } from "@/games/invented/description.testutil";
import { DarkenMode, type CardOption } from "../../../shared/types";

const STD = { cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5 };
const JAPANESE = { cardWidthMm: 59, cardHeightMm: 86, cardCornerRadiusMm: 3 };
const settings = (over: Partial<FaceRenderSettings> = {}): FaceRenderSettings => ({
    dpi: 600, bleedEdge: true, bleedEdgeWidthMm: 1,
    sourceSettings: { withBleedTargetMode: "global", withBleedTargetAmount: 3.175, noBleedTargetMode: "global", noBleedTargetAmount: 1 },
    withBleedSourceAmount: 3.175, darkenMode: DarkenMode.None, darkenThreshold: 30, darkenContrast: 2, darkenEdgeWidth: 0.1,
    darkenAmount: 1, darkenBrightness: -50, darkenAutoDetect: true, darkenApplyToScryfall: true, darkenApplyToMpc: false,
    darkenApplyToUploads: false, darkenApplyToCardbacks: false, apiBase: "", serverAvailable: false, ...STD, ...over,
});
const card = (extra: Partial<CardOption> = {}): CardOption => ({ uuid: "c1", name: "Card", order: 1, imageId: "img1", isUserUpload: true, ...extra }) as CardOption;
const job = (s: Partial<FaceRenderSettings> = {}, extra: Partial<FaceJob> = {}): FaceJob => ({
    card: card(), targetBleedMm: 1, width: 1535, height: 2126, settings: settings(s), encoding: { kind: "jpeg", quality: 0.98 }, ...extra,
});

describe("face keys", () => {
    it("are, for the standard card with fill, exactly what they were before the size was a setting", () => {
        expect(faceKey(job())).toBe("img1|u||generate|0|1.0000|1535x2126|none||||j0.98|extend|bilinear");
        expect(faceKey(job({ pictureFit: "fill", resampleFilter: "lanczos-sharp", bleedFill: "mirror" })))
            .toBe("img1|u||generate|0|1.0000|1535x2126|none||||j0.98|mirror|lanczos-sharp");
    });

    it("carry the card size, so a face of another size is never taken for this one", () => {
        const other = faceKey(job(JAPANESE));
        expect(other).toBe("img1|u||generate|0|1.0000|1535x2126|none||||j0.98|extend|bilinear|c59x86r3");
        expect(other).not.toBe(faceKey(job()));
        // The corner radius alone changes the face (the corner zones the bleed fills)
        expect(faceKey(job({ cardCornerRadiusMm: 0 }))).not.toBe(faceKey(job()));
        expect(faceKey(job({ cardWidthMm: 88, cardHeightMm: 63 }))).not.toBe(faceKey(job()));
    });

    it("carry the fit when pictures of another shape are shown whole", () => {
        expect(faceKey(job({ pictureFit: "whole" }))).toBe("img1|u||generate|0|1.0000|1535x2126|none||||j0.98|extend|bilinear||whole+corners");
        expect(faceKey(job({ ...JAPANESE, pictureFit: "whole" }))).toContain("|c59x86r3|whole+corners");
        expect(faceKey(job({ pictureFit: "whole" }))).not.toBe(faceKey(job({ pictureFit: "fill" })));
    });
});

describe("prepared pictures", () => {
    const project = (over: object = {}) => ({ bleedFill: "extend" as const, bleedSolidMode: "border" as const, bleedSolidColor: "#000000", resampleFilter: "lanczos-sharp", withBleedSourceAmount: 3.175, ...STD, ...over });

    it("a picture prepared before the size existed is one prepared for the standard card", () => {
        const old = { generatedBleedFill: "extend", generatedResample: "lanczos-sharp" };
        expect(preparedRenderKey(old)).toBe("extend|lanczos-sharp");
        expect(preparedRenderKey(old)).toBe(expectedRenderKey(card(), project()));
        expect(preparedRenderKey(undefined)).toBe("extend");
        expect(renderKeyOf("extend", "bilinear")).toBe("extend");
        expect(renderKeyOf("extend", "bilinear", "")).toBe("extend");
    });

    it("is stale as soon as the card size changes, and fresh again when prepared for it", () => {
        const old = { generatedBleedFill: "extend", generatedResample: "lanczos-sharp" };
        const japanese = project(JAPANESE);
        expect(expectedRenderKey(card(), japanese)).toBe("extend|lanczos-sharp|c59x86r3");
        expect(preparedRenderKey(old)).not.toBe(expectedRenderKey(card(), japanese));
        const prepared = { ...old, generatedCardKey: preparedGeometryKey(card(), japanese) };
        expect(prepared.generatedCardKey).toBe(cardSizeKey({ widthMm: 59, heightMm: 86, cornerRadiusMm: 3 }));
        expect(preparedRenderKey(prepared)).toBe(expectedRenderKey(card(), japanese));
        // And stale again back at the standard size
        expect(preparedRenderKey(prepared)).not.toBe(expectedRenderKey(card(), project()));
    });

    it("the fit re-prepares only pictures of another shape", () => {
        const whole = project({ pictureFit: "whole" });
        const scan = { sourceWidth: 745, sourceHeight: 1040, generatedHasBuiltInBleed: false };
        const square = { sourceWidth: 1000, sourceHeight: 1000, generatedHasBuiltInBleed: false };
        // A card-shaped picture: the same key whatever the fit, so it stays as prepared
        expect(expectedRenderKey(card({ hasBuiltInBleed: false }), whole, scan)).toBe(expectedRenderKey(card({ hasBuiltInBleed: false }), project(), scan));
        // Another shape: the fit is part of its key
        expect(expectedRenderKey(card({ hasBuiltInBleed: false }), whole, square)).toBe("extend|lanczos-sharp||whole+corners");
        expect(expectedRenderKey(card({ hasBuiltInBleed: false }), project(), square)).toBe("extend|lanczos-sharp");
        // A picture whose size is not known is never "another shape"
        expect(expectedRenderKey(card({ hasBuiltInBleed: false }), whole, {})).toBe("extend|lanczos-sharp");
        expect(expectedRenderKey(card({ hasBuiltInBleed: false }), whole)).toBe("extend|lanczos-sharp");
    });

    it("never keys the backs that come with the app as shown whole", () => {
        const whole = project({ pictureFit: "whole", cardWidthMm: 70, cardHeightMm: 120, cardCornerRadiusMm: 3 });
        const rose = { sourceWidth: 1104, sourceHeight: 1616, generatedHasBuiltInBleed: false };
        expect(expectedRenderKey(card({ imageId: "cardback_builtin_mtg", hasBuiltInBleed: false }), whole, rose)).toBe("extend|lanczos-sharp|c70x120r3");
        // A back the user added follows the fit
        expect(expectedRenderKey(card({ imageId: "cardback_1700_abc", hasBuiltInBleed: false }), whole, rose)).toBe("extend|lanczos-sharp|c70x120r3|whole+corners");
    });

    it("gives an automatic card the same key whatever its last reading was", () => {
        const whole = project({ pictureFit: "whole", ...JAPANESE });
        // 745 x 1040 is another shape on a 59 x 86 card, 697 x 1016 the card's, 772 x 1091 the card's with bleed
        for (const [w, h, key] of [[745, 1040, "c59x86r3|whole+corners"], [697, 1016, "c59x86r3"], [1000, 1000, "c59x86r3|whole+corners"], [772, 1091, "c59x86r3"]] as const) {
            for (const last of [true, false]) {
                const record = { sourceWidth: w, sourceHeight: h, generatedHasBuiltInBleed: last };
                // As saved right after preparing (no reading on the card yet), and as checked later with one
                expect(preparedGeometryKey(card({ autoBleed: true }), whole, record)).toBe(key);
                expect(preparedGeometryKey(card({ hasBuiltInBleed: last, autoBleed: true }), whole, record)).toBe(key);
            }
        }
        // A card that is not automatic and has no flag yet is keyed by the reading its picture was prepared with,
        // which is the flag it then keeps: the key saved and the key checked later are the same
        for (const [w, h, read] of [[745, 1040, false], [772, 1091, true], [1000, 1000, false]] as const) {
            const record = { sourceWidth: w, sourceHeight: h, generatedHasBuiltInBleed: read };
            expect(preparedGeometryKey(card(), whole, record)).toBe(preparedGeometryKey(card({ hasBuiltInBleed: read }), whole, record));
        }
        // A declared card is keyed by what it declares: a Standard scan declared "with bleed" is within 2 % of that card's bleed shape
        expect(preparedGeometryKey(card({ hasBuiltInBleed: true }), whole, { sourceWidth: 745, sourceHeight: 1040 })).toBe("c59x86r3");
        expect(preparedGeometryKey(card({ hasBuiltInBleed: false }), whole, { sourceWidth: 745, sourceHeight: 1040 })).toBe("c59x86r3|whole+corners");
    });
});

describe("the key of a prepared picture whose source turns its landscape files", () => {
    const at = "https://pictures.lantern-tide.example/cards/HB1-010.webp";
    const onStandard = { withBleedSourceAmount: 3.175, ...STD };
    const onJapanese = { withBleedSourceAmount: 3.175, ...JAPANESE };
    const withTurn = (turnsLandscape?: 90 | 270) => {
        const remove = addIdentityForTests({ ...inventedIdentity, sources: [{ ...inventedIdentity.sources[0], turnsLandscape }] });
        try {
            return [onStandard, onJapanese].map((s) => preparedGeometryKey(card({ imageId: at }), s));
        } finally {
            remove();
        }
    };

    it("says how: the picture is prepared again when the source comes to turn them another way, or not at all", () => {
        expect(withTurn(90)).toEqual(["turn90", "c59x86r3|turn90"]);
        expect(withTurn(270)).toEqual(["turn270", "c59x86r3|turn270"]);
        expect(withTurn()).toEqual(["", "c59x86r3"]);
    });

    it("is what it always was for every other picture", () => {
        const remove = addIdentityForTests(inventedIdentity);
        for (const imageId of ["https://cards.scryfall.io/png/front/a/b/abc.png", "https://assets.tcgdex.net/en/base/base1/58/high.webp", "a3f5".repeat(16), undefined]) {
            expect(preparedGeometryKey(card({ imageId }), onStandard)).toBe("");
        }
        remove();
    });
});

describe("the remembered export reach", () => {
    beforeEach(() => localStorage.clear());

    it("is kept per card size, the standard card under the key it always had", () => {
        rememberReach(2400, 1200, "");
        expect(JSON.parse(localStorage.getItem("deckcut.exportReach.v1")!).reached).toEqual({ "2400": 1200 });
        expect(knownReach(2400, "")).toBe(1200);
        // A sheet-filling card that only reached 600 says nothing about standard cards
        const board = cardSizeKey({ widthMm: 200, heightMm: 280, cornerRadiusMm: 4 });
        expect(knownReach(2400, board)).toBeNull();
        rememberReach(2400, 600, board);
        expect(knownReach(2400, board)).toBe(600);
        expect(knownReach(2400, "")).toBe(1200);
    });
});

describe("the adjustments cache", () => {
    it("keys an adjusted picture by the card size it was prepared for", () => {
        const overrides = { brightness: 10 };
        const standard = computeCacheKey("img", overrides, 600, 5000, preparedRenderKey({ generatedBleedFill: "extend" }));
        expect(standard).toBe(computeCacheKey("img", overrides, 600, 5000));
        const japanese = computeCacheKey("img", overrides, 600, 5000, preparedRenderKey({ generatedBleedFill: "extend", generatedCardKey: "c59x86r3" }));
        expect(japanese).not.toBe(standard);
        const whole = computeCacheKey("img", overrides, 600, 5000, preparedRenderKey({ generatedBleedFill: "extend", generatedCardKey: "c59x86r3|whole+corners" }));
        expect(whole).not.toBe(japanese);
    });
});
