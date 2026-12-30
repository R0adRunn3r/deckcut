/** State of the running or last PDF export; in a store so it survives closing the export panel. */
import { create } from "zustand";
import type { PdfExportProgress, PdfExportResult } from "@/helpers/pdf/exportPdf";

export type PdfExportState =
    | { status: "idle" }
    | { status: "running"; progress: PdfExportProgress | null; startedAt: number }
    | { status: "done"; result: PdfExportResult }
    | { status: "cancelled" }
    | { status: "failed"; message: string };

interface PdfExportStore {
    state: PdfExportState;
    controller: AbortController | null;
    setState: (state: PdfExportState) => void;
    setController: (controller: AbortController | null) => void;
    cancel: () => void;
    dismiss: () => void;
}

export const usePdfExportStore = create<PdfExportStore>((set, get) => ({
    state: { status: "idle" },
    controller: null,
    setState: (state) => set({ state }),
    setController: (controller) => set({ controller }),
    cancel: () => get().controller?.abort(),
    dismiss: () => {
        if (get().state.status !== "running") set({ state: { status: "idle" } });
    },
}));
