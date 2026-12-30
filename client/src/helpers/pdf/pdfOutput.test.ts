import { describe, it, expect, vi, afterEach } from "vitest";
import { MemoryPart, canPickFolder, canPickSaveFile, downloadOutput, fileOutput, folderOutput, pickFolder, pickSaveFile, DOWNLOAD_SPLIT_BYTES, type FolderHandle } from "./pdfOutput";

describe("download output", () => {
    it("gathers chunks into one Blob and hands it over with its name", async () => {
        const deliver = vi.fn();
        const out = downloadOutput(deliver);
        expect(out.kind).toBe("download");
        expect(out.splitBytes).toBe(DOWNLOAD_SPLIT_BYTES);
        const part = await out.openPart(0);
        await part.write(new Uint8Array([1, 2, 3]));
        await part.write(new Uint8Array([4]));
        expect(await part.close("x.pdf")).toEqual({ name: "x.pdf", bytes: 4 });
        expect(deliver).toHaveBeenCalledTimes(1);
        const blob = deliver.mock.calls[0][0] as Blob;
        expect(blob.type).toBe("application/pdf");
        expect(Array.from(new Uint8Array(await blob.arrayBuffer()))).toEqual([1, 2, 3, 4]);
    });

    it("folds large amounts into Blob parts as it goes", async () => {
        const part = new MemoryPart(() => { /* kept */ });
        const mb = new Uint8Array(1024 * 1024);
        for (let i = 0; i < 40; i++) await part.write(mb);
        expect(part.toBlob().size).toBe(40 * 1024 * 1024);
    });

    it("an aborted part delivers nothing", async () => {
        const deliver = vi.fn();
        const part = await downloadOutput(deliver).openPart(0);
        await part.write(new Uint8Array([1]));
        await part.abort();
        expect(deliver).not.toHaveBeenCalled();
    });
});

describe("file output", () => {
    afterEach(() => {
        delete (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    });

    function fakeHandle() {
        const written: Uint8Array[] = [];
        const writable = {
            write: vi.fn(async (d: Uint8Array) => { written.push(d); }),
            close: vi.fn(async () => { /* done */ }),
            abort: vi.fn(async () => { /* gone */ }),
        };
        return { handle: { name: "deck.pdf", createWritable: vi.fn(async () => writable) }, writable, written };
    }

    it("writes every chunk straight to the picked file", async () => {
        const { handle, writable, written } = fakeHandle();
        const out = fileOutput(handle);
        expect(out.splitBytes).toBe(Infinity);
        const part = await out.openPart(0);
        await part.write(new Uint8Array([9, 8]));
        expect(written).toHaveLength(1);
        expect(await part.close("ignored.pdf")).toEqual({ name: "deck.pdf", bytes: 2 });
        expect(writable.close).toHaveBeenCalled();
        await expect(out.openPart(1)).rejects.toThrow();
    });

    it("abort discards the write", async () => {
        const { handle, writable } = fakeHandle();
        const part = await fileOutput(handle).openPart(0);
        await part.abort();
        expect(writable.abort).toHaveBeenCalled();
    });

    it("knows when the browser can pick a file, and treats a closed dialog as no choice", async () => {
        expect(canPickSaveFile()).toBe(false);
        const picker = vi.fn(async () => { throw new DOMException("closed", "AbortError"); });
        (window as unknown as { showSaveFilePicker: unknown }).showSaveFilePicker = picker;
        expect(canPickSaveFile()).toBe(true);
        await expect(pickSaveFile("a.pdf")).resolves.toBeNull();
        expect(picker).toHaveBeenCalledWith(expect.objectContaining({ suggestedName: "a.pdf" }));
    });
});

describe("folder output (two files)", () => {
    afterEach(() => {
        delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker;
    });

    function fakeFolder(existing: string[] = []) {
        const files = new Map<string, Uint8Array[]>(existing.map((n) => [n, []]));
        const removed: string[] = [];
        const dir: FolderHandle = {
            name: "Prints",
            getFileHandle: vi.fn(async (name: string, opts?: { create?: boolean }) => {
                if (!files.has(name)) {
                    if (!opts?.create) throw new DOMException("missing", "NotFoundError");
                    files.set(name, []);
                }
                return {
                    name,
                    createWritable: async () => ({
                        write: async (d: Uint8Array) => { files.get(name)!.push(d); },
                        close: async () => { /* done */ },
                        abort: async () => { /* gone */ },
                    }),
                };
            }),
            removeEntry: vi.fn(async (name: string) => { files.delete(name); removed.push(name); }),
        };
        return { dir, files, removed };
    }

    it("writes each file into the folder without overwriting one already there", async () => {
        const { dir, files } = fakeFolder(["deck-fronts.pdf"]);
        const out = folderOutput(dir);
        expect(out.kind).toBe("folder");
        expect(out.maxFiles).toBeUndefined();
        const a = await out.openPart(0, "deck-fronts.pdf");
        await a.write(new Uint8Array([1, 2]));
        expect(await a.close("deck-fronts.pdf")).toEqual({ name: "deck-fronts (2).pdf", bytes: 2 });
        const b = await out.openPart(1, "deck-backs.pdf");
        expect(await b.close("deck-backs.pdf")).toEqual({ name: "deck-backs.pdf", bytes: 0 });
        expect([...files.keys()]).toEqual(["deck-fronts.pdf", "deck-fronts (2).pdf", "deck-backs.pdf"]);
    });

    it("a cancelled file is removed from the folder", async () => {
        const { dir, removed } = fakeFolder();
        const part = await folderOutput(dir).openPart(0, "x.pdf");
        await part.abort();
        expect(removed).toEqual(["x.pdf"]);
    });

    it("knows when the browser can pick a folder, and treats a closed dialog as no choice", async () => {
        expect(canPickFolder()).toBe(false);
        const picker = vi.fn(async () => { throw new DOMException("closed", "AbortError"); });
        (window as unknown as { showDirectoryPicker: unknown }).showDirectoryPicker = picker;
        expect(canPickFolder()).toBe(true);
        await expect(pickFolder()).resolves.toBeNull();
        expect(picker).toHaveBeenCalledWith(expect.objectContaining({ mode: "readwrite" }));
    });

    it("a picked file takes one file only", () => {
        expect(fileOutput({ name: "a.pdf", createWritable: vi.fn() }).maxFiles).toBe(1);
    });
});
