/** Front face name of a double-faced card: "A // B" -> "A". Lookup keys use this form. */
export function normalizeDfcName(name: string): string {
    return name.includes(' // ') ? name.split(' // ')[0].trim() : name;
}
