import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, cleanup } from "@testing-library/react";
import { useToastStore } from "@/store/toast";

const importFiles = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("./useImageFileImport", () => ({
    useImageFileImport: () => importFiles,
}));

const guards = vi.hoisted(() => ({ covered: false }));
vi.mock("@/helpers/interactionGuards", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/helpers/interactionGuards")>()),
    isPageViewCovered: () => guards.covered,
}));

const openProjectFromFile = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/components/ProjectSelector/projectFileCommands", () => ({ openProjectFromFile }));

import { ImageDropAndPaste } from "./ImageDropAndPaste";

const png = () => new File(["x"], "image.png", { type: "image/png" });
const pdf = () => new File(["x"], "rules.pdf", { type: "application/pdf" });

/** jsdom has no ClipboardEvent or DragEvent constructors */
function paste(files: File[], target: EventTarget = document.body) {
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: { files, items: [] } });
    target.dispatchEvent(event);
    return event;
}

function drag(type: string, types: string[], files: File[] = [], target: EventTarget = document.body) {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: { types, files, dropEffect: "none" } });
    act(() => { target.dispatchEvent(event); });
    return event;
}

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

describe("ImageDropAndPaste", () => {
    let success: ReturnType<typeof vi.spyOn>;
    let error: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        guards.covered = false;
        importFiles.mockClear();
        openProjectFromFile.mockClear();
        success = vi.spyOn(useToastStore.getState(), "showSuccessToast").mockImplementation(() => {});
        error = vi.spyOn(useToastStore.getState(), "showErrorToast").mockImplementation(() => {});
    });

    afterEach(() => {
        success.mockRestore();
        error.mockRestore();
        cleanup();
        document.body.innerHTML = "";
    });

    describe("paste", () => {
        it("adds a pasted image as an uploaded card with a readable name", async () => {
            render(<ImageDropAndPaste />);
            const event = paste([png()]);
            await flush();
            expect(event.defaultPrevented).toBe(true);
            expect(importFiles).toHaveBeenCalledTimes(1);
            const [files, mode] = importFiles.mock.calls[0] as unknown as [File[], string];
            expect(files.map((f) => f.name)).toEqual(["Pasted image.png"]);
            expect(mode).toBe("auto");
            expect(success).toHaveBeenCalledWith("pasted image");
        });

        it("leaves pastes in text fields alone", async () => {
            render(<ImageDropAndPaste />);
            const input = document.createElement("input");
            document.body.appendChild(input);
            input.focus();
            const event = paste([png()], input);
            await flush();
            expect(event.defaultPrevented).toBe(false);
            expect(importFiles).not.toHaveBeenCalled();
        });

        it("leaves pastes alone while a dialog covers the pages", async () => {
            guards.covered = true;
            render(<ImageDropAndPaste />);
            paste([png()]);
            await flush();
            expect(importFiles).not.toHaveBeenCalled();
        });

        it("ignores a clipboard without files", async () => {
            render(<ImageDropAndPaste />);
            const event = paste([]);
            await flush();
            expect(event.defaultPrevented).toBe(false);
            expect(importFiles).not.toHaveBeenCalled();
        });

        it("names the accepted formats when the file is not an image", async () => {
            render(<ImageDropAndPaste />);
            paste([pdf()]);
            await flush();
            expect(importFiles).not.toHaveBeenCalled();
            expect(error).toHaveBeenCalledWith("Only PNG, JPG, WebP, GIF, BMP or AVIF images can be added.");
        });
    });

    describe("drop", () => {
        it("shows the drop target while files are dragged over the window", () => {
            render(<ImageDropAndPaste />);
            drag("dragenter", ["Files"]);
            expect(screen.getByTestId("image-drop-overlay")).toBeDefined();
            expect(screen.getByText("Drop images to add them as cards")).toBeDefined();
            // Moving between elements inside the page keeps it
            drag("dragenter", ["Files"]);
            drag("dragleave", ["Files"]);
            expect(screen.queryByTestId("image-drop-overlay")).not.toBeNull();
            // Leaving the window hides it
            drag("dragleave", ["Files"]);
            expect(screen.queryByTestId("image-drop-overlay")).toBeNull();
        });

        it("adds dropped images and reports skipped files once", async () => {
            render(<ImageDropAndPaste />);
            drag("dragenter", ["Files"]);
            const over = drag("dragover", ["Files"]);
            expect(over.defaultPrevented).toBe(true);
            drag("drop", ["Files"], [png(), pdf(), png()]);
            await flush();
            expect(screen.queryByTestId("image-drop-overlay")).toBeNull();
            const [files] = importFiles.mock.calls[0] as unknown as [File[]];
            expect(files).toHaveLength(2);
            // Dropped files keep their own names
            expect(files[0].name).toBe("image.png");
            expect(error).toHaveBeenCalledTimes(1);
            expect(error.mock.calls[0][0]).toMatch(/^Skipped 1 file: only PNG/);
            expect(success).toHaveBeenCalledWith("2 images");
        });

        it("opens a dropped project file instead of adding cards", async () => {
            render(<ImageDropAndPaste />);
            drag("dragenter", ["Files"]);
            expect(screen.getByText("A project file (.deckcut) opens as a new project")).toBeDefined();
            const project = new File(["x"], "Lantern Tide.deckcut");
            drag("drop", ["Files"], [project, png()]);
            await flush();
            expect(openProjectFromFile).toHaveBeenCalledExactlyOnceWith(project);
            expect(importFiles).not.toHaveBeenCalled();
            expect(error).not.toHaveBeenCalled();
        });

        it("ignores drags that start inside the page, like reordering or dragging an image", () => {
            render(<ImageDropAndPaste />);
            drag("dragstart", ["text/uri-list", "Files"]);
            drag("dragenter", ["text/uri-list", "Files"]);
            expect(screen.queryByTestId("image-drop-overlay")).toBeNull();
            drag("drop", ["text/uri-list", "Files"], [png()]);
            expect(importFiles).not.toHaveBeenCalled();
            drag("dragend", []);
        });

        it("ignores drags of text and links", () => {
            render(<ImageDropAndPaste />);
            drag("dragenter", ["text/plain"]);
            expect(screen.queryByTestId("image-drop-overlay")).toBeNull();
            expect(drag("dragover", ["text/plain"]).defaultPrevented).toBe(false);
        });

        it("refuses the drop without a drop target while a dialog covers the pages", async () => {
            guards.covered = true;
            render(<ImageDropAndPaste />);
            drag("dragenter", ["Files"]);
            expect(screen.queryByTestId("image-drop-overlay")).toBeNull();
            const over = drag("dragover", ["Files"]);
            // Still claimed, so the browser does not open the file instead of the app
            expect(over.defaultPrevented).toBe(true);
            expect((over as unknown as { dataTransfer: DataTransfer }).dataTransfer.dropEffect).toBe("none");
            drag("drop", ["Files"], [png()]);
            await flush();
            expect(importFiles).not.toHaveBeenCalled();
        });
    });
});
