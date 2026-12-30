import { describe, it, expect, beforeEach } from "vitest";
import type { CardOption } from "@/types";
import { settingsAsLoaded, useSettingsStore } from "@/store/settings";
import { useUndoRedoStore } from "@/store/undoRedo";
import { expectedRenderKey } from "./bleedFill";
import { keepsClearAreas, preparedGeometryKey } from "./imageSpecs";
import { serializePdfSettingsForWorker } from "./serializeSettingsForWorker";
import { serializeSettings } from "./shareHelper";

const store = () => useSettingsStore.getState();
const card = (over: Partial<CardOption>): CardOption => ({ uuid: "c", name: "c", order: 0, isUserUpload: true, imageId: "a3f5c1", hasBuiltInBleed: false, ...over });
const OWN = [card({}), card({ isUserUpload: false, imageId: "cardback_1766800000000_x1y2z3a" })];
const OF_A_SOURCE = [
    card({ isUserUpload: false, imageId: "https://cards.scryfall.io/png/front/4/c/4cbc6901.png" }),
    card({ imageId: "https://cards.scryfall.io/png/front/4/c/4cbc6901.png" }),
    card({ isUserUpload: false, imageId: "cardback_builtin_deckcut" }),
    card({ isUserUpload: false, imageId: "cardback_mpc_1AbC" }),
];

describe("keeping transparent areas", () => {
    beforeEach(() => { store().resetSettings(); });

    it("is on until turned off, also for a project that says nothing of it", () => {
        expect(store().keepTransparency).toBe(true);
        expect(settingsAsLoaded({}).keepTransparency).toBe(true);
        expect(settingsAsLoaded({ keepTransparency: false }).keepTransparency).toBe(false);
        store().setKeepTransparency(false);
        expect(serializePdfSettingsForWorker().keepTransparency).toBe(false);
        store().resetSettings();
        expect(store().keepTransparency).toBe(true);
    });

    it("is undone and redone, by its name", async () => {
        const history = useUndoRedoStore.getState;
        history().clearHistory();
        store().setKeepTransparency(false);
        await new Promise((r) => setTimeout(r, 650));
        expect(history().undoStack.at(-1)?.description).toContain("transparent areas");
        await history().undo();
        expect(store().keepTransparency).toBe(true);
        await history().redo();
        expect(store().keepTransparency).toBe(false);
    });

    it("travels in a link only when off, so older links keep their hash", () => {
        expect(serializeSettings({ keepTransparency: true })).toEqual({});
        expect(serializeSettings({ keepTransparency: false })).toEqual({ kt: false });
    });

    it("is about the person's own pictures only", () => {
        for (const own of OWN) {
            expect([{}, { keepTransparency: true }, { keepTransparency: false }].map((s) => keepsClearAreas(own, s))).toEqual([true, true, false]);
        }
        for (const other of OF_A_SOURCE) {
            expect([{}, { keepTransparency: true }, { keepTransparency: false }].map((s) => keepsClearAreas(other, s))).toEqual([false, false, false]);
        }
    });

    it("has only those prepared again, and leaves every key as it was while on", () => {
        const project = { withBleedSourceAmount: 3.175, cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5, resampleFilter: "lanczos-sharp" };
        const off = { ...project, keepTransparency: false };
        for (const one of [...OWN, ...OF_A_SOURCE]) {
            expect(expectedRenderKey(one, { ...project, keepTransparency: true })).toBe("extend|lanczos-sharp");
        }
        for (const own of OWN) expect(expectedRenderKey(own, off)).toBe("extend|lanczos-sharp|filled");
        for (const other of OF_A_SOURCE) expect(expectedRenderKey(other, off)).toBe("extend|lanczos-sharp");
        expect(preparedGeometryKey(OWN[0], { ...off, cardWidthMm: 59, cardHeightMm: 86, cardCornerRadiusMm: 3 })).toBe("c59x86r3|filled");
    });
});
