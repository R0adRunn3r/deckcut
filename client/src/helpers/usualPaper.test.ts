import { describe, expect, it } from "vitest";
import { usualPaper } from "./usualPaper";

describe("the paper usual where the browser is", () => {
    it.each([
        [["en-US", "en"], "Letter"],
        [["en-CA"], "Letter"],
        [["fr-CA", "fr"], "Letter"],
        [["es-MX", "es"], "Letter"],
        [["en-PH"], "Letter"],
        [["en-GB", "en-US", "en"], "A4"],
        [["it-IT", "it", "en-US", "en"], "A4"],
        // Firefox gives a language without its region first: English further down says nothing about where it is
        [["it", "en-US", "en"], "A4"],
        [["en", "en-US"], "Letter"],
        [["zh-Hant-TW"], "A4"],
        [["es-419", "es"], "A4"],
        [["en"], "A4"],
        [["not a language", "de-DE"], "A4"],
        [[], "A4"],
    ] as const)("%j: %s", (languages, paper) => {
        expect(usualPaper(languages)).toBe(paper);
    });
});
