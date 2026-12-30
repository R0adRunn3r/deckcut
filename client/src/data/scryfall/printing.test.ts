import { describe, it, expect } from "vitest";
import {
    DEFAULT_PRINTING_PREFERENCES,
    isPreferredPrinting,
    printingSearchFilter,
    resolvePrintingPreferences,
} from "./printing";
import { isScryfallLanguage, unknownLanguageMessage } from "./languages";

describe("printing preferences", () => {
    it("excludes digital printings and includes promos by default", () => {
        expect(DEFAULT_PRINTING_PREFERENCES).toEqual({ excludeDigital: true, includePromos: true });
        expect(resolvePrintingPreferences()).toEqual(DEFAULT_PRINTING_PREFERENCES);
        expect(resolvePrintingPreferences({ includePromos: false })).toEqual({ excludeDigital: true, includePromos: false });
    });

    it("judges a printing by Scryfall's digital and promo flags", () => {
        const both = { excludeDigital: true, includePromos: false };
        expect(isPreferredPrinting({ digital: false, promo: false }, both)).toBe(true);
        expect(isPreferredPrinting({ digital: true, promo: false }, both)).toBe(false);
        expect(isPreferredPrinting({ digital: false, promo: true }, both)).toBe(false);
        expect(isPreferredPrinting({ digital: true, promo: true }, { excludeDigital: false, includePromos: true })).toBe(true);
        // Missing flags count as a normal paper printing
        expect(isPreferredPrinting({}, both)).toBe(true);
    });

    it("turns the preferences into search terms", () => {
        expect(printingSearchFilter({ excludeDigital: true, includePromos: true })).toBe("-is:digital");
        expect(printingSearchFilter({ excludeDigital: true, includePromos: false })).toBe("-is:digital -is:promo");
        expect(printingSearchFilter({ excludeDigital: false, includePromos: true })).toBe("");
    });
});

describe("language codes", () => {
    it("knows Scryfall's codes, in any case", () => {
        for (const code of ["en", "fr", "zhs", "zht", "ph", "qya", "tlh", "FR"]) {
            expect(isScryfallLanguage(code)).toBe(true);
        }
        for (const code of ["xx", "jp", "", undefined, "toString"]) {
            expect(isScryfallLanguage(code)).toBe(false);
        }
    });

    it("suggests the Scryfall code for a code printed on cards", () => {
        expect(unknownLanguageMessage("jp")).toBe('Unknown language code "jp". Did you mean "ja"?');
        expect(unknownLanguageMessage("cs")).toBe('Unknown language code "cs". Did you mean "zhs"?');
        expect(unknownLanguageMessage("klingon")).toBe('Unknown language code "klingon". Use one such as fr, de or ja.');
    });
});
