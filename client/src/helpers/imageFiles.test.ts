import { describe, it, expect } from "vitest";
import {
    ACCEPTED_IMAGE_FORMATS,
    getClipboardFiles,
    isAcceptedImageFile,
    isFileDrag,
    namePastedFile,
    partitionImageFiles,
    skippedFilesMessage,
} from "./imageFiles";

const file = (name: string, type: string) => new File(["x"], name, { type });

describe("isAcceptedImageFile", () => {
    it("accepts the formats the image pipeline decodes", () => {
        for (const type of ["image/png", "image/jpeg", "image/webp", "image/gif", "image/bmp", "image/avif"]) {
            expect(isAcceptedImageFile(file("a", type))).toBe(true);
        }
    });

    it("rejects other images and non-images", () => {
        expect(isAcceptedImageFile(file("a.svg", "image/svg+xml"))).toBe(false);
        expect(isAcceptedImageFile(file("a.heic", "image/heic"))).toBe(false);
        expect(isAcceptedImageFile(file("a.pdf", "application/pdf"))).toBe(false);
        expect(isAcceptedImageFile(file("deck.txt", "text/plain"))).toBe(false);
    });

    it("falls back to the extension when the type is missing", () => {
        expect(isAcceptedImageFile(file("Sol Ring.JPG", ""))).toBe(true);
        expect(isAcceptedImageFile(file("card.webp", ""))).toBe(true);
        expect(isAcceptedImageFile(file("notes.md", ""))).toBe(false);
        expect(isAcceptedImageFile(file("no-extension", ""))).toBe(false);
    });
});

describe("partitionImageFiles", () => {
    it("splits accepted images from skipped files, keeping order", () => {
        const files = [file("a.png", "image/png"), file("b.pdf", "application/pdf"), file("c.jpg", "image/jpeg")];
        const { images, skipped } = partitionImageFiles(files);
        expect(images.map((f) => f.name)).toEqual(["a.png", "c.jpg"]);
        expect(skipped.map((f) => f.name)).toEqual(["b.pdf"]);
    });
});

describe("skippedFilesMessage", () => {
    it("names the accepted formats when nothing could be added", () => {
        expect(skippedFilesMessage(2, 0)).toBe(`Only ${ACCEPTED_IMAGE_FORMATS} images can be added.`);
    });

    it("counts the skipped files when some were added", () => {
        expect(skippedFilesMessage(1, 3)).toBe(`Skipped 1 file: only ${ACCEPTED_IMAGE_FORMATS} images can be added.`);
        expect(skippedFilesMessage(2, 1)).toBe(`Skipped 2 files: only ${ACCEPTED_IMAGE_FORMATS} images can be added.`);
    });

    it("stays plain: no dashes, arrows or ellipsis characters", () => {
        expect(skippedFilesMessage(2, 1)).not.toMatch(/[—→…]/);
    });
});

describe("isFileDrag", () => {
    it("is true only when the drag carries files", () => {
        expect(isFileDrag({ types: ["Files"] })).toBe(true);
        expect(isFileDrag({ types: ["text/plain", "Files"] })).toBe(true);
        expect(isFileDrag({ types: ["text/plain", "text/uri-list"] })).toBe(false);
        expect(isFileDrag(null)).toBe(false);
    });
});

describe("getClipboardFiles", () => {
    it("reads files from the clipboard file list", () => {
        const png = file("image.png", "image/png");
        const data = { files: [png] as unknown as FileList, items: [] as unknown as DataTransferItemList };
        expect(getClipboardFiles(data)).toEqual([png]);
    });

    it("falls back to file items", () => {
        const png = file("image.png", "image/png");
        const items = [
            { kind: "string", getAsFile: () => null },
            { kind: "file", getAsFile: () => png },
        ] as unknown as DataTransferItemList;
        expect(getClipboardFiles({ files: [] as unknown as FileList, items })).toEqual([png]);
    });

    it("returns nothing without clipboard data", () => {
        expect(getClipboardFiles(null)).toEqual([]);
    });
});

describe("namePastedFile", () => {
    it("renames the generic clipboard name", () => {
        const renamed = namePastedFile(file("image.png", "image/png"));
        expect(renamed.name).toBe("Pasted image.png");
        expect(renamed.type).toBe("image/png");
    });

    it("keeps real file names", () => {
        const original = file("Sol Ring.jpg", "image/jpeg");
        expect(namePastedFile(original)).toBe(original);
    });

    it("uses the type when there is no name", () => {
        expect(namePastedFile(file("", "image/webp")).name).toBe("Pasted image.webp");
    });
});
