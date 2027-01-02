import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ImagePlus } from "lucide-react";
import { useToastStore } from "@/store/toast";
import {
    ACCEPTED_IMAGE_FORMATS,
    getClipboardFiles,
    isFileDrag,
    namePastedFile,
    partitionImageFiles,
    skippedFilesMessage,
} from "@/helpers/imageFiles";
import { isEditableTarget, isPageViewCovered } from "@/helpers/interactionGuards";
import { PROJECT_FILE_EXTENSION, isProjectFile } from "@/helpers/projectFile";
import { openProjectFromFile } from "@/components/ProjectSelector/projectFileCommands";
import { useImageFileImport } from "./useImageFileImport";

const prefersReducedMotion = () =>
    typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function fadeIn(el: HTMLElement | null) {
    if (!el || prefersReducedMotion() || typeof el.animate !== "function") return;
    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: "ease-out" });
}

function addedMessage(count: number, source: "drop" | "paste") {
    if (source === "paste") return count === 1 ? "pasted image" : `${count} pasted images`;
    return count === 1 ? "1 image" : `${count} images`;
}

/**
 * Adds cards from image files dropped anywhere on the window or pasted. Native drags that start inside the page
 * are ignored; card reordering uses pointer events and is not affected.
 */
export function ImageDropAndPaste() {
    const importImageFiles = useImageFileImport();
    const [isDragging, setIsDragging] = useState(false);

    // Open dragenter events; zero means that the drag has left the window
    const depthRef = useRef(0);
    const internalDragRef = useRef(false);
    // False while a dialog covers the pages
    const acceptRef = useRef(false);

    const addFiles = useCallback(async (files: File[], source: "drop" | "paste") => {
        const projectFiles = files.filter(isProjectFile);
        if (projectFiles.length > 0) {
            for (const file of projectFiles) await openProjectFromFile(file);
            return;
        }
        const { images, skipped } = partitionImageFiles(files);
        const toast = useToastStore.getState();
        if (skipped.length > 0) toast.showErrorToast(skippedFilesMessage(skipped.length, images.length));
        if (images.length === 0) return;
        await importImageFiles(images, "auto");
        toast.showSuccessToast(addedMessage(images.length, source));
    }, [importImageFiles]);

    useEffect(() => {
        const endDrag = () => {
            depthRef.current = 0;
            acceptRef.current = false;
            setIsDragging(false);
        };
        const isExternalFileDrag = (e: DragEvent) => !internalDragRef.current && isFileDrag(e.dataTransfer);

        const onDragStart = () => { internalDragRef.current = true; };
        const onDragEnd = () => {
            internalDragRef.current = false;
            endDrag();
        };

        const onDragEnter = (e: DragEvent) => {
            if (!isExternalFileDrag(e)) return;
            if (depthRef.current === 0) {
                acceptRef.current = !isPageViewCovered();
                setIsDragging(acceptRef.current);
            }
            depthRef.current += 1;
        };

        const onDragLeave = (e: DragEvent) => {
            if (!isExternalFileDrag(e) || depthRef.current === 0) return;
            depthRef.current -= 1;
            if (depthRef.current === 0) endDrag();
        };

        const onDragOver = (e: DragEvent) => {
            if (!isExternalFileDrag(e)) return;
            // Even when the drop is refused: the browser would open the file in place of the app
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = acceptRef.current ? "copy" : "none";
        };

        const onDrop = (e: DragEvent) => {
            if (!isExternalFileDrag(e)) return;
            e.preventDefault();
            const accept = acceptRef.current;
            endDrag();
            if (!accept) return;
            const files = Array.from(e.dataTransfer?.files ?? []);
            if (files.length > 0) void addFiles(files, "drop");
        };

        const onPaste = (e: ClipboardEvent) => {
            if (e.defaultPrevented) return;
            // Text fields keep their own paste
            if (isEditableTarget(e.target) || isEditableTarget(document.activeElement)) return;
            const files = getClipboardFiles(e.clipboardData);
            if (files.length === 0) return;
            if (isPageViewCovered()) return;
            e.preventDefault();
            void addFiles(files.map(namePastedFile), "paste");
        };

        window.addEventListener("dragstart", onDragStart);
        window.addEventListener("dragend", onDragEnd);
        window.addEventListener("dragenter", onDragEnter);
        window.addEventListener("dragleave", onDragLeave);
        window.addEventListener("dragover", onDragOver);
        window.addEventListener("drop", onDrop);
        document.addEventListener("paste", onPaste);
        return () => {
            window.removeEventListener("dragstart", onDragStart);
            window.removeEventListener("dragend", onDragEnd);
            window.removeEventListener("dragenter", onDragEnter);
            window.removeEventListener("dragleave", onDragLeave);
            window.removeEventListener("dragover", onDragOver);
            window.removeEventListener("drop", onDrop);
            document.removeEventListener("paste", onPaste);
        };
    }, [addFiles]);

    if (!isDragging) return null;

    // Visual only: the events are handled on the window
    return createPortal(
        <div
            ref={fadeIn}
            data-testid="image-drop-overlay"
            className="fixed inset-0 z-300000 p-4 pointer-events-none bg-gray-50/85 dark:bg-gray-900/85 backdrop-blur-sm"
        >
            <div className="h-full w-full flex flex-col items-center justify-center gap-3 text-center rounded-2xl border-2 border-dashed border-gray-400 dark:border-gray-500">
                <div className="p-4 rounded-full bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400">
                    <ImagePlus className="size-8" aria-hidden />
                </div>
                <p role="status" className="text-lg font-semibold text-gray-900 dark:text-white">
                    Drop images to add them as cards
                </p>
                <p className="text-sm text-gray-600 dark:text-gray-400">{ACCEPTED_IMAGE_FORMATS}</p>
                <p className="text-sm text-gray-600 dark:text-gray-400">A project file ({PROJECT_FILE_EXTENSION}) opens as a new project</p>
            </div>
        </div>,
        document.body,
    );
}
