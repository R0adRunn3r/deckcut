import { useCallback } from "react";
import { inferCardNameFromFilename } from "@/helpers/mpc";
import { addUploadLibraryImage } from "@/helpers/dbUtils";
import type { ImportIntent } from "@/helpers/importParsers";
import { bucketDpiFromHeight } from "@/helpers/imageProcessing";
import { useLoadingStore } from "@/store/loading";
import { useToastStore } from "@/store/toast";
import { useCardImport } from "@/hooks/useCardImport";
import { db } from "@/db";

export type UploadMode = "standard" | "withBleed" | "cardback" | "auto";

async function addCardbacks(files: readonly File[]) {
    for (const file of files) {
        const imageId = `cardback_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        const cardbackName = file.name.replace(/\.[^/.]+$/, "");

        let dpi = 300;
        try {
            const bitmap = await createImageBitmap(file);
            dpi = bucketDpiFromHeight(bitmap.height);
            bitmap.close();
        } catch (e) {
            console.error("Failed to determine DPI for cardback:", e);
        }

        await db.cardbacks.add({
            id: imageId,
            originalBlob: file,
            displayName: cardbackName,
            hasBuiltInBleed: true,
            source: 'cardback',
            exportDpi: dpi,
        });
    }
    const count = files.length;
    useToastStore.getState().showSuccessToast(
        count === 1 ? "cardback to library" : `${count} cardbacks to library`
    );
}

/** Adds image files as cards of the current project, or as cardbacks in cardback mode. */
export function useImageFileImport(options: { onComplete?: () => void } = {}) {
    const { processCards } = useCardImport({ onComplete: options.onComplete });

    return useCallback(async (files: readonly File[], mode: UploadMode) => {
        if (files.length === 0) return;

        if (mode === "cardback") {
            await addCardbacks(files);
            return;
        }

        // "auto" leaves bleed detection to the processing pipeline
        const hasBuiltInBleed = mode === "auto" ? undefined : mode === "withBleed";
        const suffix = mode === "auto" ? "-auto" : hasBuiltInBleed ? "-mpc" : "-std";

        const { setLoadingTask } = useLoadingStore.getState();
        setLoadingTask("Processing Images");
        try {
            const intents: ImportIntent[] = [];
            for (const file of files) {
                const cardName = inferCardNameFromFilename(file.name) || `Custom Art`;
                const imageId = await addUploadLibraryImage(file, suffix, cardName, hasBuiltInBleed);
                intents.push({
                    name: cardName,
                    quantity: 1,
                    isToken: false,
                    localImageId: imageId,
                    hasBuiltInBleed,
                    sourcePreference: 'manual',
                });
            }
            await processCards(intents);
        } finally {
            setLoadingTask(null);
        }
    }, [processCards]);
}
