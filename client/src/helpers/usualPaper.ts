/** From Unicode CLDR 49, supplemental measurement data, "paperSize"; every other region uses A4. */
const LETTER_REGIONS = new Set(["BZ", "CA", "CL", "CO", "CR", "GT", "MX", "NI", "PA", "PH", "PR", "SV", "US", "VE"]);

/**
 * By the region of the browser's first language, or, when that has none ("en"), of a later entry of
 * the same language ("en-US"). A4 without a region.
 */
export function usualPaper(languages: readonly string[] = navigator.languages?.length ? navigator.languages : [navigator.language]): "A4" | "Letter" {
    let first: string | undefined;
    for (const tag of languages) {
        try {
            const { language, region } = new Intl.Locale(tag);
            first ??= language;
            if (region && language === first) return LETTER_REGIONS.has(region) ? "Letter" : "A4";
        } catch {
            // Not a valid language tag
        }
    }
    return "A4";
}
