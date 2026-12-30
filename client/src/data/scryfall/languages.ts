/** Language codes Scryfall knows (https://scryfall.com/docs/api/languages). */
export const SCRYFALL_LANGUAGES: Readonly<Record<string, string>> = {
    en: "English",
    es: "Spanish",
    fr: "French",
    de: "German",
    it: "Italian",
    pt: "Portuguese",
    ja: "Japanese",
    ko: "Korean",
    ru: "Russian",
    zhs: "Simplified Chinese",
    zht: "Traditional Chinese",
    he: "Hebrew",
    la: "Latin",
    grc: "Ancient Greek",
    ar: "Arabic",
    sa: "Sanskrit",
    ph: "Phyrexian",
    qya: "Quenya",
    dw: "Dwarvish",
    tlh: "Klingon",
};

/** Codes printed on cards that differ from Scryfall's own code for the language. */
const PRINTED_CODE_ALIASES: Readonly<Record<string, string>> = {
    sp: "es",
    jp: "ja",
    kr: "ko",
    cs: "zhs",
    ct: "zht",
    ag: "grc",
    kl: "tlh",
};

export function isScryfallLanguage(code: string | undefined): boolean {
    return !!code && Object.prototype.hasOwnProperty.call(SCRYFALL_LANGUAGES, code.toLowerCase());
}

export function unknownLanguageMessage(code: string): string {
    const alias = PRINTED_CODE_ALIASES[code.toLowerCase()];
    if (alias) return `Unknown language code "${code}". Did you mean "${alias}"?`;
    return `Unknown language code "${code}". Use one such as fr, de or ja.`;
}
