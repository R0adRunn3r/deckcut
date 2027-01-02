/**
 * jsdom's blobs do not survive structuredClone, with which the test database stores its values: they would
 * come back as empty objects. Stores them as they are, until the returned function is called.
 */
export function storeBlobsAsTheyAre(): () => void {
    const clone = globalThis.structuredClone;
    const keeping = (value: unknown): unknown => {
        if (value instanceof Blob) return value;
        if (Array.isArray(value)) return value.map(keeping);
        if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
            return Object.fromEntries(Object.entries(value).map(([name, inner]) => [name, keeping(inner)]));
        }
        return clone(value);
    };
    globalThis.structuredClone = keeping as typeof structuredClone;
    return () => {
        globalThis.structuredClone = clone;
    };
}
