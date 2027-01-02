/**
 * Zip archives whose entries are stored uncompressed. An archive is assembled from, and read as, slices of
 * blobs, so its pictures never have to fit in memory.
 */

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_RECORD = 0x06054b50;
const LOCAL_HEADER_BYTES = 30;
const CENTRAL_HEADER_BYTES = 46;
const END_RECORD_BYTES = 22;
/** Names are UTF-8 */
const FLAGS = 0x0800;
const ENCRYPTED = 0x0001;
const VERSION = 20;
// Without the zip64 extension
const MAX_BYTES = 0xffffffff;
const MAX_ENTRIES = 0xffff;
const CHUNK_BYTES = 8 * 1024 * 1024;

export class ZipTooLargeError extends Error { }
export class ZipUnreadableError extends Error { }

export interface ZipInput {
    path: string;
    data: Blob;
}

export interface ZipEntry {
    path: string;
    size: number;
    /** The entry's content, a slice of the archive. Rejects with ZipUnreadableError when it does not match its checksum. */
    read: (type?: string) => Promise<Blob>;
}

/** Eight tables, to take eight bytes a step: one table gives under 100 MB a second */
const CRC_TABLES = (() => {
    const tables = Array.from({ length: 8 }, () => new Int32Array(256));
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        tables[0][n] = c;
    }
    for (let n = 0; n < 256; n++) {
        for (let k = 1; k < 8; k++) tables[k][n] = (tables[k - 1][n] >>> 8) ^ tables[0][tables[k - 1][n] & 0xff];
    }
    return tables;
})();

/** @param onRead called with the bytes read by each step */
export async function crc32(blob: Blob, onRead?: (bytes: number) => void): Promise<number> {
    const [t0, t1, t2, t3, t4, t5, t6, t7] = CRC_TABLES;
    let crc = -1;
    for (let offset = 0; offset < blob.size; offset += CHUNK_BYTES) {
        const bytes = new Uint8Array(await blob.slice(offset, offset + CHUNK_BYTES).arrayBuffer());
        const whole = bytes.length - (bytes.length % 8);
        let i = 0;
        for (; i < whole; i += 8) {
            crc ^= bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24);
            crc = t7[crc & 0xff] ^ t6[(crc >>> 8) & 0xff] ^ t5[(crc >>> 16) & 0xff] ^ t4[crc >>> 24]
                ^ t3[bytes[i + 4]] ^ t2[bytes[i + 5]] ^ t1[bytes[i + 6]] ^ t0[bytes[i + 7]];
        }
        for (; i < bytes.length; i++) crc = t0[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
        onRead?.(bytes.length);
    }
    return (crc ^ -1) >>> 0;
}

/** @param onProgress called with the part written so far, 0 to 1 */
export async function writeStoredZip(inputs: readonly ZipInput[], onProgress?: (done: number) => void): Promise<Blob> {
    if (inputs.length > MAX_ENTRIES) throw new ZipTooLargeError();
    const total = inputs.reduce((sum, { data }) => sum + data.size, 0);
    const encoder = new TextEncoder();
    const parts: BlobPart[] = [];
    const directory: Uint8Array[] = [];
    let offset = 0;
    let read = 0;

    for (const { path, data } of inputs) {
        const name = encoder.encode(path);
        const crc = await crc32(data, (bytes) => {
            read += bytes;
            onProgress?.(total > 0 ? read / total : 1);
        });
        if (offset + LOCAL_HEADER_BYTES + name.length + data.size > MAX_BYTES) throw new ZipTooLargeError();

        const local = new DataView(new ArrayBuffer(LOCAL_HEADER_BYTES));
        local.setUint32(0, LOCAL_HEADER, true);
        local.setUint16(4, VERSION, true);
        local.setUint16(6, FLAGS, true);
        local.setUint32(14, crc, true);
        local.setUint32(18, data.size, true);
        local.setUint32(22, data.size, true);
        local.setUint16(26, name.length, true);
        parts.push(local.buffer, name, data);

        const central = new Uint8Array(CENTRAL_HEADER_BYTES + name.length);
        const view = new DataView(central.buffer);
        view.setUint32(0, CENTRAL_HEADER, true);
        view.setUint16(4, VERSION, true);
        view.setUint16(6, VERSION, true);
        view.setUint16(8, FLAGS, true);
        view.setUint32(16, crc, true);
        view.setUint32(20, data.size, true);
        view.setUint32(24, data.size, true);
        view.setUint16(28, name.length, true);
        view.setUint32(42, offset, true);
        central.set(name, CENTRAL_HEADER_BYTES);
        directory.push(central);

        offset += LOCAL_HEADER_BYTES + name.length + data.size;
    }

    const directoryBytes = directory.reduce((sum, header) => sum + header.length, 0);
    if (offset + directoryBytes + END_RECORD_BYTES > MAX_BYTES) throw new ZipTooLargeError();
    const end = new DataView(new ArrayBuffer(END_RECORD_BYTES));
    end.setUint32(0, END_RECORD, true);
    end.setUint16(8, inputs.length, true);
    end.setUint16(10, inputs.length, true);
    end.setUint32(12, directoryBytes, true);
    end.setUint32(16, offset, true);
    return new Blob([...parts, ...(directory as BlobPart[]), end.buffer], { type: "application/octet-stream" });
}

const viewOf = async (blob: Blob) => new DataView(await blob.arrayBuffer());

/** The entries of an archive by path. Rejects with ZipUnreadableError for anything but a complete archive of stored entries. */
export async function readStoredZip(file: Blob): Promise<Map<string, ZipEntry>> {
    // The end record is last, before a comment of at most 65535 bytes
    const tailStart = Math.max(0, file.size - END_RECORD_BYTES - 0xffff);
    const tail = await viewOf(file.slice(tailStart));
    let at = tail.byteLength - END_RECORD_BYTES;
    while (at >= 0 && tail.getUint32(at, true) !== END_RECORD) at--;
    if (at < 0) throw new ZipUnreadableError();

    const count = tail.getUint16(at + 10, true);
    const directoryBytes = tail.getUint32(at + 12, true);
    const directoryStart = tail.getUint32(at + 16, true);
    if (count === MAX_ENTRIES || directoryStart === MAX_BYTES || directoryStart + directoryBytes > file.size) throw new ZipUnreadableError();

    const directory = await viewOf(file.slice(directoryStart, directoryStart + directoryBytes));
    const decoder = new TextDecoder();
    const entries = new Map<string, ZipEntry>();
    let header = 0;
    for (let i = 0; i < count; i++) {
        if (header + CENTRAL_HEADER_BYTES > directory.byteLength || directory.getUint32(header, true) !== CENTRAL_HEADER) throw new ZipUnreadableError();
        const flags = directory.getUint16(header + 8, true);
        const compression = directory.getUint16(header + 10, true);
        const crc = directory.getUint32(header + 16, true);
        const stored = directory.getUint32(header + 20, true);
        const size = directory.getUint32(header + 24, true);
        const nameBytes = directory.getUint16(header + 28, true);
        const extraBytes = directory.getUint16(header + 30, true);
        const commentBytes = directory.getUint16(header + 32, true);
        const localStart = directory.getUint32(header + 42, true);
        const next = header + CENTRAL_HEADER_BYTES + nameBytes + extraBytes + commentBytes;
        if (next > directory.byteLength || compression !== 0 || flags & ENCRYPTED || stored !== size || size === MAX_BYTES) throw new ZipUnreadableError();
        const path = decoder.decode(new Uint8Array(directory.buffer, header + CENTRAL_HEADER_BYTES, nameBytes));

        entries.set(path, {
            path,
            size,
            read: async (type) => {
                // The local header's name and extra field can differ in length from the directory's
                const local = await viewOf(file.slice(localStart, localStart + LOCAL_HEADER_BYTES));
                if (local.byteLength < LOCAL_HEADER_BYTES || local.getUint32(0, true) !== LOCAL_HEADER) throw new ZipUnreadableError();
                const start = localStart + LOCAL_HEADER_BYTES + local.getUint16(26, true) + local.getUint16(28, true);
                const data = file.slice(start, start + size, type);
                if (data.size !== size || await crc32(data) !== crc) throw new ZipUnreadableError();
                return data;
            },
        });
        header = next;
    }
    return entries;
}
