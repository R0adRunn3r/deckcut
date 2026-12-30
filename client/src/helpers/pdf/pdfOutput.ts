/**
 * Where the PDF bytes go.
 * - File, folder: written straight to disk where the browser has the File System Access API. The
 *   folder is for exports that make two files.
 * - Download: elsewhere, gathered into a Blob built from parts, which browsers can keep out of the
 *   page's memory.
 */
import type { ByteSink } from "./pdfWriter";

export interface PdfPart extends ByteSink {
    /** `fileName` names a downloaded part; files on disk keep the name they were opened with. */
    close(fileName: string): Promise<{ name: string; bytes: number }>;
    /** Discards the part. */
    abort(): Promise<void>;
}

export interface PdfOutput {
    kind: "file" | "folder" | "download";
    /** Start a new file after this many bytes, at a page boundary */
    splitBytes: number;
    /** Default: unlimited */
    maxFiles?: number;
    /** `index` counts files over the whole export. `fileName` is used by folders; downloads are named on close. */
    openPart(index: number, fileName?: string): Promise<PdfPart>;
}

/** Browsers handle larger downloads badly, so the export continues in a new numbered file. */
export const DOWNLOAD_SPLIT_BYTES = 1024 * 1024 * 1024;
/** Chunks are folded into a Blob at this size, releasing the array buffers. */
const FOLD_BYTES = 32 * 1024 * 1024;

export function triggerDownload(blob: Blob, fileName: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    // Large files need the URL until the download has started reading it
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export class MemoryPart implements PdfPart {
    private blobs: Blob[] = [];
    private chunks: Uint8Array[] = [];
    private pending = 0;
    private total = 0;
    private readonly deliver: (blob: Blob, name: string) => void;

    constructor(deliver: (blob: Blob, name: string) => void = triggerDownload) {
        this.deliver = deliver;
    }

    async write(chunk: Uint8Array): Promise<void> {
        this.chunks.push(chunk);
        this.pending += chunk.byteLength;
        this.total += chunk.byteLength;
        if (this.pending >= FOLD_BYTES) this.fold();
    }

    private fold(): void {
        if (this.chunks.length === 0) return;
        this.blobs.push(new Blob(this.chunks as BlobPart[]));
        this.chunks = [];
        this.pending = 0;
    }

    /** The finished file, for callers that keep it instead of downloading */
    toBlob(): Blob {
        this.fold();
        return new Blob(this.blobs, { type: "application/pdf" });
    }

    async close(fileName: string): Promise<{ name: string; bytes: number }> {
        const blob = this.toBlob();
        this.blobs = [];
        this.deliver(blob, fileName);
        return { name: fileName, bytes: this.total };
    }

    async abort(): Promise<void> {
        this.blobs = [];
        this.chunks = [];
    }
}

export function downloadOutput(deliver?: (blob: Blob, name: string) => void, splitBytes = DOWNLOAD_SPLIT_BYTES): PdfOutput {
    return {
        kind: "download",
        splitBytes,
        openPart: async () => new MemoryPart(deliver),
    };
}

/** Minimal File System Access API types; the TypeScript DOM library lacks part of them. */
interface WritableFile {
    write(data: Uint8Array): Promise<void>;
    close(): Promise<void>;
    abort(): Promise<void>;
}
interface SaveFileHandle {
    name: string;
    createWritable(): Promise<WritableFile>;
}
export interface FolderHandle {
    name: string;
    getFileHandle(name: string, opts?: { create?: boolean }): Promise<SaveFileHandle>;
    removeEntry?(name: string): Promise<void>;
}
type FolderPicker = (opts?: { mode?: "read" | "readwrite"; id?: string; startIn?: string }) => Promise<FolderHandle>;
type SavePicker = (opts: {
    suggestedName?: string;
    types?: Array<{ description: string; accept: Record<string, string[]> }>;
}) => Promise<SaveFileHandle>;

export function canPickSaveFile(): boolean {
    return typeof window !== "undefined" && typeof (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker === "function";
}

/** Must be called straight from a click: the browser requires a user gesture. Null when the user closes the dialog. */
export async function pickSaveFile(suggestedName: string): Promise<SaveFileHandle | null> {
    const picker = (window as unknown as { showSaveFilePicker: SavePicker }).showSaveFilePicker;
    try {
        return await picker({
            suggestedName,
            types: [{ description: "PDF document", accept: { "application/pdf": [".pdf"] } }],
        });
    } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return null;
        throw e;
    }
}

export function fileOutput(handle: SaveFileHandle): PdfOutput {
    return {
        kind: "file",
        splitBytes: Infinity,
        maxFiles: 1,
        openPart: async (index) => {
            if (index > 0) throw new Error("A picked file is written in one part");
            const writable = await handle.createWritable();
            let bytes = 0;
            let open = true;
            return {
                async write(chunk: Uint8Array) {
                    await writable.write(chunk);
                    bytes += chunk.byteLength;
                },
                async close() {
                    open = false;
                    await writable.close();
                    return { name: handle.name, bytes };
                },
                async abort() {
                    if (!open) return;
                    open = false;
                    await writable.abort().catch(() => { /* already gone */ });
                },
            };
        },
    };
}

export function canPickFolder(): boolean {
    return typeof window !== "undefined" && typeof (window as unknown as { showDirectoryPicker?: FolderPicker }).showDirectoryPicker === "function";
}

/** Same constraints as pickSaveFile. */
export async function pickFolder(): Promise<FolderHandle | null> {
    const picker = (window as unknown as { showDirectoryPicker: FolderPicker }).showDirectoryPicker;
    try {
        return await picker({ mode: "readwrite", id: "deckcut-export", startIn: "downloads" });
    } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return null;
        throw e;
    }
}

/** "name.pdf", or "name (2).pdf" when the folder already has one. */
async function freeName(dir: FolderHandle, name: string): Promise<string> {
    const dot = name.lastIndexOf(".");
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : "";
    for (let n = 1; n < 1000; n++) {
        const candidate = n === 1 ? name : `${stem} (${n})${ext}`;
        try {
            await dir.getFileHandle(candidate);
        } catch {
            return candidate;
        }
    }
    return `${stem} (${Date.now()})${ext}`;
}

/** Existing files are never overwritten. */
export function folderOutput(dir: FolderHandle): PdfOutput {
    return {
        kind: "folder",
        splitBytes: Infinity,
        openPart: async (index, fileName) => {
            const name = await freeName(dir, fileName ?? `deckcut-${index + 1}.pdf`);
            const handle = await dir.getFileHandle(name, { create: true });
            const writable = await handle.createWritable();
            let bytes = 0;
            let open = true;
            return {
                async write(chunk: Uint8Array) {
                    await writable.write(chunk);
                    bytes += chunk.byteLength;
                },
                async close() {
                    open = false;
                    await writable.close();
                    return { name, bytes };
                },
                async abort() {
                    if (!open) return;
                    open = false;
                    await writable.abort().catch(() => { /* already gone */ });
                    await dir.removeEntry?.(name).catch(() => { /* nothing to remove */ });
                },
            };
        },
    };
}
