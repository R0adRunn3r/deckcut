/**
 * A small incremental PDF writer. Objects go to the sink as they are added; only the
 * cross-reference offsets stay in memory.
 */

export interface ByteSink {
    write(chunk: Uint8Array): Promise<void>;
}

export type PdfImageColor =
    | { filter: "DCTDecode"; components: 1 | 3; data: Uint8Array }
    /** With `predictor` each row starts with a PNG filter byte */
    | { filter: "FlateDecode"; components: 1 | 3; predictor: boolean; data: Uint8Array };

export interface PdfImage {
    width: number;
    height: number;
    color: PdfImageColor;
    /** 8-bit alpha as a Flate-compressed DeviceGray soft mask */
    alpha?: { data: Uint8Array; predictor: boolean };
}

export interface PdfPageSpec {
    widthPt: number;
    heightPt: number;
    content: Uint8Array;
    /** Set when `content` is Flate-compressed */
    contentFlate?: boolean;
    /** Resource name (without slash) to object number */
    images: Map<string, number>;
    fonts?: Map<string, number>;
}

const encoder = new TextEncoder();

/** PDF number syntax: no exponent, no "-0". */
export function pdfNum(v: number, decimals = 4): string {
    if (!Number.isFinite(v)) return "0";
    let s = v.toFixed(decimals);
    if (s.includes(".")) s = s.replace(/0+$/, "").replace(/\.$/, "");
    return s === "-0" ? "0" : s;
}

/** WinAnsi codes of characters outside Latin-1. */
const WIN_ANSI: Readonly<Record<string, number>> = {
    "€": 128, "…": 133, "Š": 138, "Œ": 140, "Ž": 142, "‘": 145, "’": 146, "“": 147, "”": 148, "•": 149, "–": 150, "—": 151, "™": 153, "š": 154, "œ": 156, "ž": 158, "Ÿ": 159,
};

/** A literal PDF string for the standard fonts, in ASCII; characters they lack become "?". */
export function pdfString(text: string): string {
    let out = "";
    for (const ch of text) {
        const c = ch.codePointAt(0) ?? 63;
        const code = c >= 160 && c <= 255 ? c : WIN_ANSI[ch];
        const safe = c >= 32 && c < 127 ? ch : "?";
        out += code !== undefined ? `\\${code.toString(8)}` : safe === "(" || safe === ")" || safe === "\\" ? `\\${safe}` : safe;
    }
    return `(${out})`;
}

function pdfDate(d: Date): string {
    const p = (n: number) => String(n).padStart(2, "0");
    return `D:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}

function randomHex(bytes: number): string {
    const b = new Uint8Array(bytes);
    if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(b);
    else for (let i = 0; i < bytes; i++) b[i] = Math.floor(Math.random() * 256);
    return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export class PdfWriter {
    private readonly sink: ByteSink;
    private readonly offsets: number[] = [];
    private nextNum = 1;
    private position = 0;
    private readonly pageNums: number[] = [];
    private readonly pagesNum: number;
    private readonly catalogNum: number;
    private started = false;
    private finished = false;
    private readonly title?: string;
    private readonly fonts = new Map<string, number>();

    constructor(sink: ByteSink, opts: { title?: string } = {}) {
        this.sink = sink;
        this.title = opts.title;
        this.pagesNum = this.reserve();
        this.catalogNum = this.reserve();
    }

    get bytesWritten(): number {
        return this.position;
    }

    get pageCount(): number {
        return this.pageNums.length;
    }

    /** Reserves an object number. It must be written before finish(). */
    reserve(): number {
        return this.nextNum++;
    }

    private async put(chunk: Uint8Array): Promise<void> {
        if (chunk.byteLength === 0) return;
        await this.sink.write(chunk);
        this.position += chunk.byteLength;
    }

    private async putText(text: string): Promise<void> {
        await this.put(encoder.encode(text));
    }

    private async ensureStarted(): Promise<void> {
        if (this.started) return;
        this.started = true;
        // The comment with high bytes makes tools treat the file as binary
        await this.put(new Uint8Array([
            ...encoder.encode("%PDF-1.7\n%"), 0xe2, 0xe3, 0xcf, 0xd3, 0x0a,
        ]));
    }

    /** `dict` is the dictionary body without << >>. */
    async writeObject(num: number, dict: string, stream?: Uint8Array): Promise<void> {
        if (this.finished) throw new Error("PDF already finished");
        if (this.offsets[num] !== undefined) throw new Error(`object ${num} written twice`);
        await this.ensureStarted();
        this.offsets[num] = this.position;
        if (stream) {
            await this.putText(`${num} 0 obj\n<<${dict} /Length ${stream.byteLength}>>\nstream\n`);
            await this.put(stream);
            await this.putText("\nendstream\nendobj\n");
        } else {
            await this.putText(`${num} 0 obj\n<<${dict}>>\nendobj\n`);
        }
    }

    /** Returns the image's object number. */
    async addImage(img: PdfImage): Promise<number> {
        const { width, height } = img;
        const predictor = (colors: number) =>
            ` /DecodeParms <</Predictor 15 /Colors ${colors} /BitsPerComponent 8 /Columns ${width}>>`;
        let smask = 0;
        if (img.alpha) {
            smask = this.reserve();
            await this.writeObject(
                smask,
                `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode${img.alpha.predictor ? predictor(1) : ""}`,
                img.alpha.data,
            );
        }
        const num = this.reserve();
        const c = img.color;
        const cs = c.components === 1 ? "/DeviceGray" : "/DeviceRGB";
        const filter = c.filter === "DCTDecode" ? "/DCTDecode" : `/FlateDecode${c.predictor ? predictor(c.components) : ""}`;
        await this.writeObject(
            num,
            `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace ${cs} /BitsPerComponent 8 /Filter ${filter}${smask ? ` /SMask ${smask} 0 R` : ""}`,
            c.data,
        );
        return num;
    }

    async helveticaFont(): Promise<number> {
        return this.standardFont("Helvetica");
    }

    /** Standard PDF fonts need no embedding. Written once per document. */
    async standardFont(baseFont: "Helvetica" | "Helvetica-Bold"): Promise<number> {
        let num = this.fonts.get(baseFont);
        if (!num) {
            num = this.reserve();
            this.fonts.set(baseFont, num);
            await this.writeObject(num, `/Type /Font /Subtype /Type1 /BaseFont /${baseFont} /Encoding /WinAnsiEncoding`);
        }
        return num;
    }

    async addPage(page: PdfPageSpec): Promise<number> {
        const contentNum = this.reserve();
        await this.writeObject(contentNum, page.contentFlate ? " /Filter /FlateDecode" : "", page.content);
        const xobjects = [...page.images].map(([name, n]) => `/${name} ${n} 0 R`).join(" ");
        const fonts = page.fonts && page.fonts.size > 0
            ? ` /Font <<${[...page.fonts].map(([name, n]) => `/${name} ${n} 0 R`).join(" ")}>>`
            : "";
        const num = this.reserve();
        await this.writeObject(
            num,
            `/Type /Page /Parent ${this.pagesNum} 0 R /MediaBox [0 0 ${pdfNum(page.widthPt)} ${pdfNum(page.heightPt)}]` +
            ` /Resources <</ProcSet [/PDF /Text /ImageB /ImageC]${xobjects ? ` /XObject <<${xobjects}>>` : ""}${fonts}>>` +
            ` /Contents ${contentNum} 0 R`,
        );
        this.pageNums.push(num);
        return num;
    }

    /** Writes the page tree, catalog, info, cross-reference table and trailer. */
    async finish(): Promise<number> {
        if (this.finished) return this.position;
        await this.writeObject(this.pagesNum, `/Type /Pages /Count ${this.pageNums.length} /Kids [${this.pageNums.map((n) => `${n} 0 R`).join(" ")}]`);
        await this.writeObject(this.catalogNum, `/Type /Catalog /Pages ${this.pagesNum} 0 R`);
        const infoNum = this.reserve();
        const now = pdfDate(new Date());
        await this.writeObject(
            infoNum,
            `/Producer (Deckcut) /Creator (Deckcut) /CreationDate (${now}) /ModDate (${now})${this.title ? ` /Title ${pdfString(this.title)}` : ""}`,
        );
        const size = this.nextNum;
        for (let n = 1; n < size; n++) {
            if (this.offsets[n] === undefined) throw new Error(`object ${n} was reserved but never written`);
        }
        const xrefAt = this.position;
        let xref = `xref\n0 ${size}\n0000000000 65535 f \n`;
        for (let n = 1; n < size; n++) xref += `${String(this.offsets[n]).padStart(10, "0")} 00000 n \n`;
        const id = randomHex(16);
        xref += `trailer\n<</Size ${size} /Root ${this.catalogNum} 0 R /Info ${infoNum} 0 R /ID [<${id}> <${id}>]>>\nstartxref\n${xrefAt}\n%%EOF\n`;
        await this.putText(xref);
        this.finished = true;
        return this.position;
    }
}

/** zlib (RFC 1950) format, as FlateDecode expects. */
export async function deflate(data: Uint8Array): Promise<Uint8Array> {
    const cs = new CompressionStream("deflate");
    const writer = cs.writable.getWriter();
    const done = new Response(cs.readable).arrayBuffer();
    await writer.write(data as Uint8Array<ArrayBuffer>);
    await writer.close();
    return new Uint8Array(await done);
}
