// The formats createImageBitmap decodes, which is what the image pipeline uses
const ACCEPTED_TYPES = new Set([
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/gif",
    "image/bmp",
    "image/avif",
]);

const ACCEPTED_EXTENSIONS = new Set(["png", "jpg", "jpeg", "jfif", "webp", "gif", "bmp", "avif"]);

export const ACCEPTED_IMAGE_FORMATS = "PNG, JPG, WebP, GIF, BMP or AVIF";

type FileLike = Pick<File, "name" | "type">;

function extensionOf(name: string): string {
    const dot = name.lastIndexOf(".");
    return dot === -1 ? "" : name.slice(dot + 1).toLowerCase();
}

export function isAcceptedImageFile(file: FileLike): boolean {
    const type = file.type.toLowerCase();
    if (type) return ACCEPTED_TYPES.has(type);
    // Some systems leave the type empty
    return ACCEPTED_EXTENSIONS.has(extensionOf(file.name));
}

export function partitionImageFiles<T extends FileLike>(files: readonly T[]): { images: T[]; skipped: T[] } {
    const images: T[] = [];
    const skipped: T[] = [];
    for (const file of files) {
        (isAcceptedImageFile(file) ? images : skipped).push(file);
    }
    return { images, skipped };
}

export function skippedFilesMessage(skipped: number, added: number): string {
    if (added === 0) return `Only ${ACCEPTED_IMAGE_FORMATS} images can be added.`;
    const files = skipped === 1 ? "1 file" : `${skipped} files`;
    return `Skipped ${files}: only ${ACCEPTED_IMAGE_FORMATS} images can be added.`;
}

/** True while a drag carries files from outside the page (not text, links or in-app items). */
export function isFileDrag(dataTransfer: Pick<DataTransfer, "types"> | null): boolean {
    return !!dataTransfer && Array.from(dataTransfer.types).includes("Files");
}

export function getClipboardFiles(data: Pick<DataTransfer, "files" | "items"> | null): File[] {
    if (!data) return [];
    if (data.files && data.files.length > 0) return Array.from(data.files);
    const files: File[] = [];
    for (const item of Array.from(data.items ?? [])) {
        if (item.kind !== "file") continue;
        const file = item.getAsFile();
        if (file) files.push(file);
    }
    return files;
}

// Browsers name screenshots and copied pictures "image.png", which is a poor card name
const GENERIC_CLIPBOARD_NAME = /^image\.[a-z0-9]+$/i;

export function namePastedFile(file: File): File {
    if (file.name && !GENERIC_CLIPBOARD_NAME.test(file.name)) return file;
    const ext = extensionOf(file.name) || file.type.split("/")[1] || "png";
    return new File([file], `Pasted image.${ext}`, { type: file.type, lastModified: file.lastModified });
}
