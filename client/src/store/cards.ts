import { create } from "zustand";
import { db } from "../db";
import { cancelAllProcessing } from "../helpers/cancellationService";
import { usePdfExportStore } from "./pdfExport";
import { useUndoRedoStore } from "./undoRedo";
import { revokeAllCardbackUrls } from "../helpers/cardbackLibrary";
import { useProjectStore } from "./projectStore";

type Store = {
  clearAllCardsAndImages: () => Promise<void>;
};

export const useCardsStore = create<Store>()(() => ({
  clearAllCardsAndImages: async () => {
    const projectId = useProjectStore.getState().currentProjectId;
    if (!projectId) return;

    cancelAllProcessing();

    useUndoRedoStore.getState().clearHistory();

    // Blob URLs leak unless revoked
    revokeAllCardbackUrls();

    await db.transaction("rw", db.cards, db.images, async () => {
      await db.cards.where('projectId').equals(projectId).delete();

      await db.images.clear();
    });

    usePdfExportStore.getState().dismiss();

    // db.cardbacks is a library shared by all projects, so it is kept
  },
}));
