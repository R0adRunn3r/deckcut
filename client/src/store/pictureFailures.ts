import { create } from "zustand";

/** A retry request; a new object each time, so repeated requests are noticed. */
export interface AskedAgain {
    imageIds: readonly string[];
}

type PictureFailuresStore = {
    /** imageIds that could not be loaded and have no earlier version to show */
    failed: ReadonlySet<string>;
    /** Watched by hooks/useImageProcessing.ts */
    askedAgain: AskedAgain | null;
    noteFailed: (imageId: string) => void;
    noteLoaded: (imageId: string) => void;
    /** Called when another project opens */
    clear: () => void;
    /** Retries these pictures, or all; they stop counting as failed until the answer. */
    tryAgain: (imageIds?: readonly string[]) => void;
};

export const usePictureFailures = create<PictureFailuresStore>((set) => {
    const without = (failed: ReadonlySet<string>, imageIds: readonly string[]) => new Set([...failed].filter((id) => !imageIds.includes(id)));
    return {
        failed: new Set(),
        askedAgain: null,
        noteFailed: (imageId) => set((state) => (state.failed.has(imageId) ? state : { failed: new Set([...state.failed, imageId]) })),
        noteLoaded: (imageId) => set((state) => (state.failed.has(imageId) ? { failed: without(state.failed, [imageId]) } : state)),
        clear: () => set({ failed: new Set(), askedAgain: null }),
        tryAgain: (asked) => set((state) => {
            const imageIds = (asked ?? [...state.failed]).filter((id) => state.failed.has(id));
            return imageIds.length > 0 ? { failed: without(state.failed, imageIds), askedAgain: { imageIds } } : state;
        }),
    };
});
