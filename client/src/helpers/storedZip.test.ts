import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { ZipTooLargeError, ZipUnreadableError, crc32, readStoredZip, writeStoredZip } from "./storedZip";

const bytesOf = async (blob: Blob) => Array.from(new Uint8Array(await blob.arrayBuffer()));
const textOf = async (blob: Blob) => new TextDecoder().decode(await blob.arrayBuffer());
const picture = (length: number, seed = 1) => new Blob([Uint8Array.from({ length }, (_, i) => (i * 31 + seed * 7) % 256)]);

const INPUTS = [
    { path: "project.json", data: new Blob(['{"name":"Lantern Tide"}']) },
    { path: "pictures/0001.png", data: picture(5000) },
    { path: "pictures/ünïcode – name.jpg", data: picture(333, 2) },
    { path: "empty", data: new Blob([]) },
];

describe("crc32", () => {
    it("gives the standard check value", async () => {
        expect(await crc32(new Blob(["123456789"]))).toBe(0xcbf43926);
        expect(await crc32(new Blob(["The quick brown fox jumps over the lazy dog"]))).toBe(0x414fa339);
        expect(await crc32(new Blob([]))).toBe(0);
    });
});

describe("an archive written and read back", () => {
    it("holds every entry byte for byte, with the type asked for", async () => {
        const entries = await readStoredZip(await writeStoredZip(INPUTS));
        expect([...entries.keys()]).toEqual(INPUTS.map(({ path }) => path));
        for (const { path, data } of INPUTS) {
            const entry = entries.get(path)!;
            expect(entry.size).toBe(data.size);
            const read = await entry.read("image/png");
            expect(read.type).toBe("image/png");
            expect(await bytesOf(read)).toEqual(await bytesOf(data));
        }
    });

    it("reports progress up to the whole", async () => {
        const seen: number[] = [];
        await writeStoredZip(INPUTS, (done) => seen.push(done));
        expect(seen.at(-1)).toBe(1);
        expect(seen).toEqual([...seen].sort((a, b) => a - b));
    });

    it("is a zip other tools read, checksums included", async () => {
        const archive = await JSZip.loadAsync(await (await writeStoredZip(INPUTS)).arrayBuffer(), { checkCRC32: true });
        for (const { path, data } of INPUTS) {
            expect(Array.from(await archive.file(path)!.async("uint8array"))).toEqual(await bytesOf(data));
        }
    });

    it("reads a stored archive made by another tool", async () => {
        const zip = new JSZip();
        zip.file("a/b.txt", "hello", { compression: "STORE" });
        const entries = await readStoredZip(new Blob([await zip.generateAsync({ type: "arraybuffer" })]));
        expect(await textOf(await entries.get("a/b.txt")!.read())).toBe("hello");
    });
});

describe("what is not a complete archive of stored entries is refused", () => {
    const refused = (file: Blob) => expect(readStoredZip(file)).rejects.toBeInstanceOf(ZipUnreadableError);

    it("a file that is not a zip", () => refused(picture(4000)));
    it("an empty file", () => refused(new Blob([])));

    it("a truncated archive", async () => {
        const whole = await writeStoredZip(INPUTS);
        await refused(whole.slice(0, whole.size - 30));
    });

    it("a compressed archive", async () => {
        const zip = new JSZip();
        zip.file("a.txt", "hello hello hello hello", { compression: "DEFLATE" });
        await refused(new Blob([await zip.generateAsync({ type: "arraybuffer" })]));
    });

    it("an entry whose content does not match its checksum, when it is read", async () => {
        const whole = new Uint8Array(await (await writeStoredZip(INPUTS)).arrayBuffer());
        // Inside the first picture
        whole[200] ^= 0xff;
        const entries = await readStoredZip(new Blob([whole]));
        await expect(entries.get("pictures/0001.png")!.read()).rejects.toBeInstanceOf(ZipUnreadableError);
        expect(await textOf(await entries.get("project.json")!.read())).toBe('{"name":"Lantern Tide"}');
    });
});

describe("what a zip without the 64-bit extension cannot hold is refused", () => {
    it("more than 4 GB", async () => {
        const huge = { size: 3 * 1024 ** 3, slice: () => new Blob([]) } as unknown as Blob;
        await expect(writeStoredZip([{ path: "a", data: huge }, { path: "b", data: huge }])).rejects.toBeInstanceOf(ZipTooLargeError);
    });

    it("more than 65535 entries", async () => {
        const inputs = Array.from({ length: 65536 }, (_, i) => ({ path: String(i), data: new Blob([]) }));
        await expect(writeStoredZip(inputs)).rejects.toBeInstanceOf(ZipTooLargeError);
    });
});
