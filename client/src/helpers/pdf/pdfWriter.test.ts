import { describe, it, expect } from "vitest";
import { PDFDocument, PDFName, PDFRef, PDFDict, PDFRawStream, PDFNumber } from "pdf-lib";
import { PdfWriter, deflate, pdfNum, pdfString, type ByteSink, type PdfImage } from "./pdfWriter";

class MemorySink implements ByteSink {
    chunks: Uint8Array[] = [];
    async write(chunk: Uint8Array) { this.chunks.push(chunk); }
    bytes(): Uint8Array {
        const total = this.chunks.reduce((n, c) => n + c.byteLength, 0);
        const out = new Uint8Array(total);
        let o = 0;
        for (const c of this.chunks) { out.set(c, o); o += c.byteLength; }
        return out;
    }
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
    const ds = new DecompressionStream("deflate");
    const writer = ds.writable.getWriter();
    const done = new Response(ds.readable).arrayBuffer();
    await writer.write(data as Uint8Array<ArrayBuffer>);
    await writer.close();
    return new Uint8Array(await done);
}

const fakeJpeg = (): PdfImage => ({
    width: 40,
    height: 50,
    color: { filter: "DCTDecode", components: 3, data: new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]) },
});

async function flateImage(): Promise<PdfImage> {
    // 2x2 RGB with a predictor byte per row, plus a 2x2 alpha mask
    const rgb = new Uint8Array([0, 255, 0, 0, 0, 0, 255, 0, 0, 255, 0, 0, 0, 0, 0]);
    const alpha = new Uint8Array([0, 255, 128, 0, 0, 0]);
    return {
        width: 2,
        height: 2,
        color: { filter: "FlateDecode", components: 3, predictor: true, data: await deflate(rgb) },
        alpha: { data: await deflate(alpha), predictor: true },
    };
}

async function writeSample(): Promise<{ bytes: Uint8Array; jpeg: number; flate: number }> {
    const sink = new MemorySink();
    const w = new PdfWriter(sink, { title: "Sample (test)" });
    const jpeg = await w.addImage(fakeJpeg());
    const flate = await w.addImage(await flateImage());
    const content = new TextEncoder().encode("q 10 0 0 10 0 0 cm /ImA Do Q\n");
    await w.addPage({ widthPt: 612, heightPt: 792, content, images: new Map([["ImA", jpeg]]) });
    await w.addPage({
        widthPt: 595.28, heightPt: 841.89, content: await deflate(content), contentFlate: true,
        images: new Map([["ImA", jpeg], ["ImB", flate]]),
        fonts: new Map([["F1", await w.helveticaFont()]]),
    });
    const total = await w.finish();
    const bytes = sink.bytes();
    expect(total).toBe(bytes.byteLength);
    expect(w.bytesWritten).toBe(bytes.byteLength);
    return { bytes, jpeg, flate };
}

describe("PdfWriter", () => {
    it("writes a document pdf-lib can read: pages, sizes, images", async () => {
        const { bytes } = await writeSample();
        const doc = await PDFDocument.load(bytes, { updateMetadata: false });
        expect(doc.getPageCount()).toBe(2);
        expect(doc.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
        const s1 = doc.getPage(1).getSize();
        expect(s1.width).toBeCloseTo(595.28, 2);
        expect(s1.height).toBeCloseTo(841.89, 2);
        expect(doc.getTitle()).toBe("Sample (test)");
        expect(doc.getProducer()).toBe("Deckcut");
    });

    it("references a repeated image as the same object on every page", async () => {
        const { bytes, jpeg } = await writeSample();
        const doc = await PDFDocument.load(bytes, { updateMetadata: false });
        const refOf = (pageIndex: number, name: string) => {
            const resources = doc.getPage(pageIndex).node.Resources()!;
            const xobjects = resources.lookup(PDFName.of("XObject"), PDFDict);
            return xobjects.get(PDFName.of(name)) as PDFRef;
        };
        expect(refOf(0, "ImA").objectNumber).toBe(jpeg);
        expect(refOf(1, "ImA")).toBe(refOf(0, "ImA"));
        const imageObjects = doc.context.enumerateIndirectObjects()
            .filter(([, obj]) => obj instanceof PDFRawStream && obj.dict.get(PDFName.of("Subtype")) === PDFName.of("Image"));
        // JPEG, Flate colour and its soft mask
        expect(imageObjects).toHaveLength(3);
    });

    it("describes DCT and Flate images, with a soft mask and PNG predictors", async () => {
        const { bytes, jpeg, flate } = await writeSample();
        const doc = await PDFDocument.load(bytes, { updateMetadata: false });
        const dict = (n: number) => (doc.context.lookup(PDFRef.of(n)) as PDFRawStream).dict;
        const j = dict(jpeg);
        expect(j.get(PDFName.of("Filter"))).toBe(PDFName.of("DCTDecode"));
        expect((j.get(PDFName.of("Width")) as PDFNumber).asNumber()).toBe(40);
        expect(j.get(PDFName.of("ColorSpace"))).toBe(PDFName.of("DeviceRGB"));
        expect(j.get(PDFName.of("SMask"))).toBeUndefined();
        const f = dict(flate);
        expect(f.get(PDFName.of("Filter"))).toBe(PDFName.of("FlateDecode"));
        const parms = f.lookup(PDFName.of("DecodeParms"), PDFDict);
        expect((parms.get(PDFName.of("Predictor")) as PDFNumber).asNumber()).toBe(15);
        expect((parms.get(PDFName.of("Colors")) as PDFNumber).asNumber()).toBe(3);
        const smaskRef = f.get(PDFName.of("SMask")) as PDFRef;
        const smask = doc.context.lookup(smaskRef) as PDFRawStream;
        expect(smask.dict.get(PDFName.of("ColorSpace"))).toBe(PDFName.of("DeviceGray"));
        expect(Array.from(await inflate(smask.contents))).toEqual([0, 255, 128, 0, 0, 0]);
    });

    it("writes a valid cross-reference table", async () => {
        const { bytes } = await writeSample();
        const text = new TextDecoder("latin1").decode(bytes);
        const startxref = Number(text.match(/startxref\n(\d+)\n%%EOF\n$/)![1]);
        expect(text.slice(startxref, startxref + 4)).toBe("xref");
        const [, count] = text.slice(startxref).match(/xref\n0 (\d+)\n/)!;
        const entries = text.slice(startxref).split("\n").slice(2, 2 + Number(count));
        entries.slice(1).forEach((line, i) => {
            const offset = Number(line.slice(0, 10));
            expect(line).toHaveLength(19); // 20 bytes with the newline
            expect(text.slice(offset).startsWith(`${i + 1} 0 obj`)).toBe(true);
        });
        expect(text.startsWith("%PDF-1.7\n")).toBe(true);
    });

    it("refuses to finish with a reserved object never written", async () => {
        const w = new PdfWriter(new MemorySink());
        w.reserve();
        await expect(w.finish()).rejects.toThrow(/never written/);
    });

    it("refuses to write an object twice", async () => {
        const w = new PdfWriter(new MemorySink());
        const n = w.reserve();
        await w.writeObject(n, "/A 1");
        await expect(w.writeObject(n, "/A 2")).rejects.toThrow(/twice/);
    });

    it("streams: everything reaches the sink as it is added", async () => {
        const sink = new MemorySink();
        const w = new PdfWriter(sink);
        await w.addImage(fakeJpeg());
        expect(sink.chunks.length).toBeGreaterThan(0);
        expect(w.bytesWritten).toBe(sink.bytes().byteLength);
    });
});

describe("PDF syntax helpers", () => {
    it("formats numbers compactly", () => {
        expect(pdfNum(1)).toBe("1");
        expect(pdfNum(1.5)).toBe("1.5");
        expect(pdfNum(2.000049)).toBe("2");
        expect(pdfNum(-0.00001)).toBe("0");
        expect(pdfNum(0.123456789, 6)).toBe("0.123457");
        expect(pdfNum(Number.NaN)).toBe("0");
    });
    it("escapes strings and replaces non-ASCII", () => {
        expect(pdfString("a(b)c\\d")).toBe("(a\\(b\\)c\\\\d)");
        // What the standard fonts have beyond ASCII, as they are encoded; a question mark for what they have not
        expect(pdfString("Æther, naïve “x”…")).toBe("(\\306ther, na\\357ve \\223x\\224\\205)");
        expect(pdfString("ピカ")).toBe("(??)");
    });
    it("deflate produces zlib data", async () => {
        const data = new TextEncoder().encode("hello hello hello hello");
        const z = await deflate(data);
        expect(z[0]).toBe(0x78); // zlib header
        expect(new TextDecoder().decode(await inflate(z))).toBe("hello hello hello hello");
    });
});
