// A separate file to avoid a circular import between mpcAutofillApi and mpcSearchCache

/** "Forest [THB] {254}" -> "Forest", "Lightning Bolt (M21)" -> "Lightning Bolt" */
export function parseMpcCardName(mpcName: string, fallback?: string): string {
    if (!mpcName) return fallback || "";
    const match = mpcName.match(/^([^([{\r\n]+)/);
    return match ? match[1].trim() : (mpcName.trim() || fallback || "");
}
