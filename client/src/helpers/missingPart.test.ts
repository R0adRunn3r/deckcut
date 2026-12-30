import { beforeEach, describe, expect, it } from "vitest";
import { MissingPartError, isMissingPart, tellIfPartMissing, useMissingPartStore, workerDidNotLoad } from "./missingPart";

describe("a part of the app that did not load", () => {
    beforeEach(() => useMissingPartStore.getState().close());

    it.each([
        new TypeError("Failed to fetch dynamically imported module: http://127.0.0.1:5173/src/helpers/pdf/exportPdf.ts"),
        new TypeError("error loading dynamically imported module: http://127.0.0.1:5173/src/helpers/pdf/exportPdf.ts"),
        new TypeError("Importing a module script failed."),
        new Error("Unable to preload CSS for /assets/exportPdf-abc.css"),
        new MissingPartError(),
    ])("is known by what the browser says, and has the message shown: %s", (error) => {
        expect(tellIfPartMissing(error)).toBe(true);
        expect(useMissingPartStore.getState().shown).toBe(true);
    });

    it("is no other error", () => {
        expect(tellIfPartMissing(new Error("The disk is full"))).toBe(false);
        expect(isMissingPart("stopped")).toBe(false);
        expect(useMissingPartStore.getState().shown).toBe(false);
    });

    it("tells a worker whose file did not load from an error in its code", () => {
        expect(workerDidNotLoad(new Event("error"))).toBe(true);
        expect(workerDidNotLoad(new ErrorEvent("error", { message: "out of memory" }))).toBe(false);
    });
});
