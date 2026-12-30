import "fake-indexeddb/auto";
import { describe, it, expect, beforeEach } from "vitest";
import { db } from "@/db";
import type { CardOption } from "@/types";
import { useSettingsStore } from "@/store/settings";
import { useUndoRedoStore } from "@/store/undoRedo";
import { serializeSettings } from "./shareHelper";
import { computeCacheKey } from "./effectCache";
import { undoableUpdateCardBleedFill } from "./undoableActions";
import { serializePdfSettingsForWorker } from "./serializeSettingsForWorker";
import { faceKey, type FaceJob, type FaceRenderSettings } from "./pdf/cardFace";
import { getCardBorderColor, clearBorderColorCache } from "./cardBorderColor";

describe("project bleed fill settings", () => {
    beforeEach(() => {
        useSettingsStore.getState().resetSettings();
    });

    it("default to extend, border colour, black", () => {
        const s = useSettingsStore.getState();
        expect([s.bleedFill, s.bleedSolidMode, s.bleedSolidColor]).toEqual(["extend", "border", "#000000"]);
    });

    it("are validated by their setters", () => {
        const s = useSettingsStore.getState();
        s.setBleedFill("mirror");
        s.setBleedFill("blur" as never);
        s.setBleedSolidMode("fixed");
        s.setBleedSolidMode("other" as never);
        s.setBleedSolidColor("#ABC");
        s.setBleedSolidColor("not a colour");
        const after = useSettingsStore.getState();
        expect([after.bleedFill, after.bleedSolidMode, after.bleedSolidColor]).toEqual(["mirror", "fixed", "#aabbcc"]);
    });

    it("go back to the defaults with a reset, and reach the export worker", () => {
        useSettingsStore.getState().setBleedFill("solid");
        useSettingsStore.getState().setBleedSolidColor("#123456");
        expect(serializePdfSettingsForWorker()).toMatchObject({ bleedFill: "solid", bleedSolidMode: "border", bleedSolidColor: "#123456" });
        useSettingsStore.getState().resetSettings();
        expect(useSettingsStore.getState().bleedFill).toBe("extend");
    });

    it("travel in share links only when not the default (older links keep their hash)", () => {
        expect(serializeSettings({ bleedFill: "extend", bleedSolidMode: "border", bleedSolidColor: "#000000" })).toEqual({});
        expect(serializeSettings({ bleedFill: "mirror-soft", bleedSolidMode: "fixed", bleedSolidColor: "#FF0000" }))
            .toEqual({ bf: "mirror-soft", bsm: "fixed", bsc: "#ff0000" });
    });

    it("are undoable", async () => {
        useUndoRedoStore.getState().clearHistory();
        useSettingsStore.getState().setBleedFill("mirror");
        // Setting changes are committed after a short debounce
        await new Promise((r) => setTimeout(r, 650));
        await useUndoRedoStore.getState().undo();
        expect(useSettingsStore.getState().bleedFill).toBe("extend");
    });
});

describe("keys that depend on the rendered bleed", () => {
    it("effect cache: extend adds nothing to the key, other fills add theirs", () => {
        const o = { brightness: 10 };
        const plain = computeCacheKey("img", o, 600, 5000);
        expect(computeCacheKey("img", o, 600, 5000, "extend")).toBe(plain);
        expect(plain.split(":")).toHaveLength(4);
        const mirror = computeCacheKey("img", o, 600, 5000, "mirror");
        expect(mirror).not.toBe(plain);
        expect(computeCacheKey("img", o, 600, 5000, "solid:#ff0000")).not.toBe(computeCacheKey("img", o, 600, 5000, "solid:border"));
    });

    it("export faces: the same art with another fill is another face", () => {
        const settings: FaceRenderSettings = {
            cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5, dpi: 600, bleedEdge: true, bleedEdgeWidthMm: 1,
            sourceSettings: { withBleedTargetMode: "global", withBleedTargetAmount: 3.175, noBleedTargetMode: "global", noBleedTargetAmount: 1 },
            withBleedSourceAmount: 3.175, darkenMode: "none", darkenThreshold: 30, darkenContrast: 2, darkenEdgeWidth: 0.1,
            darkenAmount: 1, darkenBrightness: -50, darkenAutoDetect: true, darkenApplyToScryfall: true, darkenApplyToMpc: false,
            darkenApplyToUploads: false, darkenApplyToCardbacks: false, apiBase: "", serverAvailable: true,
        };
        const card: CardOption = { uuid: "u", name: "n", order: 0, isUserUpload: false, imageId: "img" };
        const job = (c: CardOption, s: Partial<FaceRenderSettings> = {}): FaceJob => ({
            card: c, image: { source: "scryfall" }, targetBleedMm: 1, width: 1535, height: 2126, settings: { ...settings, ...s }, encoding: { kind: "lossless" },
        });
        const base = faceKey(job(card));
        expect(faceKey(job(card, { bleedFill: "extend" }))).toBe(base);
        expect(faceKey(job(card, { bleedFill: "mirror" }))).not.toBe(base);
        expect(faceKey(job({ ...card, bleedFill: "mirror" }))).toBe(faceKey(job(card, { bleedFill: "mirror" })));
        const fixed = faceKey(job(card, { bleedFill: "solid", bleedSolidMode: "fixed", bleedSolidColor: "#ff0000" }));
        expect(fixed).not.toBe(faceKey(job(card, { bleedFill: "solid" })));
        expect(fixed).not.toBe(faceKey(job(card, { bleedFill: "solid", bleedSolidMode: "fixed", bleedSolidColor: "#00ff00" })));
        expect(faceKey(job({ ...card, bleedFillColor: "#ff0000" }, { bleedFill: "solid" }))).toBe(fixed);
    });
});

describe("a card's own bleed fill", () => {
    const card = (uuid: string, imageId: string, extra: Partial<CardOption> = {}): CardOption =>
        ({ uuid, name: uuid, order: 0, isUserUpload: false, imageId, projectId: "p", ...extra });

    beforeEach(async () => {
        await db.cards.clear();
        await db.images.clear();
        useUndoRedoStore.getState().clearHistory();
    });

    it("applies to every card showing the same image, undoably", async () => {
        await db.cards.bulkAdd([card("a", "img1"), card("b", "img1"), card("c", "img2", { bleedFill: "mirror" })]);
        await undoableUpdateCardBleedFill(["a"], { bleedFill: "solid", bleedFillColor: "#F00" });
        expect((await db.cards.get("a"))).toMatchObject({ bleedFill: "solid", bleedFillColor: "#ff0000" });
        expect((await db.cards.get("b"))).toMatchObject({ bleedFill: "solid", bleedFillColor: "#ff0000" });
        expect((await db.cards.get("c"))?.bleedFill).toBe("mirror");

        // Only the colour: the type stays
        await undoableUpdateCardBleedFill(["b"], { bleedFillColor: "#00ff00" });
        expect((await db.cards.get("a"))).toMatchObject({ bleedFill: "solid", bleedFillColor: "#00ff00" });

        await useUndoRedoStore.getState().undo();
        expect((await db.cards.get("a"))?.bleedFillColor).toBe("#ff0000");
        await useUndoRedoStore.getState().undo();
        const a = await db.cards.get("a");
        expect(a?.bleedFill).toBeUndefined();
        expect(a?.bleedFillColor).toBeUndefined();
        await useUndoRedoStore.getState().redo();
        expect((await db.cards.get("b"))?.bleedFill).toBe("solid");
    });

    it("null goes back to the project's fill", async () => {
        await db.cards.bulkAdd([card("a", "img1", { bleedFill: "mirror", bleedFillColor: "#ffffff" })]);
        await undoableUpdateCardBleedFill(["a"], { bleedFill: null });
        const a = await db.cards.get("a");
        expect(a?.bleedFill).toBeUndefined();
        expect(a?.bleedFillColor).toBe("#ffffff");
    });
});

describe("getCardBorderColor", () => {
    beforeEach(async () => {
        await db.images.clear();
        clearBorderColorCache();
    });
    it("is null without an image to measure", async () => {
        expect(await getCardBorderColor({ uuid: "u", name: "n", order: 0, isUserUpload: false })).toBeNull();
        expect(await getCardBorderColor({ uuid: "u", name: "n", order: 0, isUserUpload: false, imageId: "missing" })).toBeNull();
    });
    it("uses a colour already measured for the image", async () => {
        const result = { color: "#112233", rgb: [17, 34, 51] as [number, number, number], coverage: 0.9, dominant: true, groups: [], samples: 10 };
        const blob = new Blob(["x"]);
        await db.images.put({ id: "img", refCount: 1, originalBlob: blob, borderColor: { key: "img|original|0.000", result } });
        expect(await getCardBorderColor({ uuid: "u", name: "n", order: 0, isUserUpload: true, imageId: "img" })).toEqual(result);
    });
});
