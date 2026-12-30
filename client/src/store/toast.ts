import { create } from "zustand";
import { useSettingsStore } from "./settings";
import { onStorageFull } from "@/helpers/storageQuota";
import type { GameId } from "@/games/types";

export interface Toast {
    id: string;
    /** "info": neither done nor wrong */
    type: "processing" | "metadata" | "success" | "copy" | "info" | "error";
    message: string;
    dismissible: boolean;
    /** Identifies a message that must not be shown twice */
    key?: string;
}

export const STORAGE_FULL_TOAST_KEY = "storage-full";
export const STORAGE_FULL_MESSAGE =
    "Browser storage is full and some data was not saved. Free space under Storage in the Application settings.";
/** After the storage message is closed, further failures stay quiet for this long. */
const STORAGE_FULL_QUIET_MS = 2 * 60 * 1000;
const ERROR_TOAST_MS = 8000;
/** Time left once the pointer or focus leaves a held toast. */
const RESUME_MS = 4000;

const timers = new Map<string, ReturnType<typeof setTimeout>>();
const durations = new Map<string, number>();
let storageFullShownAt = -Infinity;
let lastId = 0;

function clearTimer(id: string): void {
    const handle = timers.get(id);
    if (handle !== undefined) clearTimeout(handle);
    timers.delete(id);
}

type ToastStore = {
    toasts: Toast[];
    /** Games whose cards are being requested, one entry per request; ToastContainer shows which card list is awaited. */
    asking: readonly GameId[];
    /** Returns a function that ends the request. */
    askFor: (games: Iterable<GameId>) => () => void;
    addToast: (toast: Omit<Toast, "id">) => string;
    removeToast: (id: string) => void;
    clearToasts: () => void;
    showProcessingToast: () => void;
    hideProcessingToast: () => void;
    showMetadataToast: () => void;
    hideMetadataToast: () => void;
    /** @param added name or count, shown as "Added …" */
    showSuccessToast: (added: string) => void;
    /** Shows the message as it is */
    showDoneToast: (message: string) => void;
    showCopyToast: (message: string) => void;
    showInfoToast: (message: string) => void;
    showErrorToast: (message: string) => void;
    /** One message only; repeats stay quiet for a while after it is closed. */
    showStorageFullToast: () => void;
    /** Removes the toast after `ms`, unless it is held. */
    scheduleRemoval: (id: string, ms: number) => void;
    /** Keeps a toast open while the pointer or focus is on it. */
    holdToast: (id: string) => void;
    /** Lets a held toast close again after a few seconds. */
    releaseToast: (id: string) => void;
};

export const useToastStore = create<ToastStore>((set, get) => ({
    toasts: [],
    asking: [],

    askFor: (games) => {
        let mine = [...new Set(games)];
        set((state) => ({ asking: [...state.asking, ...mine] }));
        return () => {
            const left = [...get().asking];
            for (const game of mine) if (left.includes(game)) left.splice(left.indexOf(game), 1);
            // Further calls do nothing
            mine = [];
            set({ asking: left });
        };
    },

    addToast: (toast) => {
        const id = `${toast.type}-${++lastId}`;
        set((state) => ({
            toasts: [...state.toasts, { ...toast, id }],
        }));
        return id;
    },

    removeToast: (id) => {
        clearTimer(id);
        durations.delete(id);
        set((state) => ({
            toasts: state.toasts.filter((t) => t.id !== id),
        }));
    },

    clearToasts: () => {
        for (const id of [...timers.keys()]) clearTimer(id);
        durations.clear();
        set({ toasts: [] });
    },

    showProcessingToast: () => {
        if (!useSettingsStore.getState().showProcessingToasts) return;

        const { toasts, addToast } = get();
        if (!toasts.some((t) => t.type === "processing")) {
            addToast({
                type: "processing",
                message: "Processing images...",
                dismissible: true,
            });
        }
    },

    hideProcessingToast: () => {
        set((state) => ({
            toasts: state.toasts.filter((t) => t.type !== "processing"),
        }));
    },

    showMetadataToast: () => {
        if (!useSettingsStore.getState().showProcessingToasts) return;

        const { toasts, addToast } = get();
        if (!toasts.some((t) => t.type === "metadata")) {
            addToast({
                type: "metadata",
                message: "Fetching metadata...",
                dismissible: true,
            });
        }
    },

    hideMetadataToast: () => {
        set((state) => ({
            toasts: state.toasts.filter((t) => t.type !== "metadata"),
        }));
    },

    showSuccessToast: (added: string) => get().showDoneToast(`Added ${added}`),

    showDoneToast: (message: string) => {
        const { toasts, addToast, removeToast } = get();
        toasts.filter(t => t.type === "success").forEach(t => removeToast(t.id));
        const id = addToast({
            type: "success",
            message,
            dismissible: false,
        });
        setTimeout(() => {
            removeToast(id);
        }, 2000);
    },

    showInfoToast: (message: string) => {
        const { toasts, addToast, removeToast } = get();
        toasts.filter(t => t.type === "info").forEach(t => removeToast(t.id));
        const id = addToast({
            type: "info",
            message,
            dismissible: true,
        });
        setTimeout(() => {
            removeToast(id);
        }, 4000);
    },

    showCopyToast: (message: string) => {
        const { toasts, addToast, removeToast } = get();
        toasts.filter(t => t.type === "copy").forEach(t => removeToast(t.id));
        const id = addToast({
            type: "copy",
            message,
            dismissible: false,
        });
        setTimeout(() => {
            removeToast(id);
        }, 2000);
    },

    showErrorToast: (message: string) => {
        const { toasts, addToast, removeToast, scheduleRemoval } = get();
        // The storage message has a key and stays
        toasts.filter(t => t.type === "error" && !t.key).forEach(t => removeToast(t.id));
        const id = addToast({
            type: "error",
            message,
            dismissible: true,
        });
        scheduleRemoval(id, ERROR_TOAST_MS);
    },

    showStorageFullToast: () => {
        const { toasts, addToast } = get();
        if (toasts.some((t) => t.key === STORAGE_FULL_TOAST_KEY)) return;
        if (Date.now() - storageFullShownAt < STORAGE_FULL_QUIET_MS) return;
        storageFullShownAt = Date.now();
        // Stays until closed: the user has to act on it
        addToast({ type: "error", key: STORAGE_FULL_TOAST_KEY, message: STORAGE_FULL_MESSAGE, dismissible: true });
    },

    scheduleRemoval: (id, ms) => {
        clearTimer(id);
        durations.set(id, ms);
        timers.set(id, setTimeout(() => get().removeToast(id), ms));
    },

    holdToast: (id) => {
        clearTimer(id);
    },

    releaseToast: (id) => {
        const ms = durations.get(id);
        if (ms === undefined || timers.has(id)) return;
        get().scheduleRemoval(id, Math.min(ms, RESUME_MS));
    },
}));

export function resetStorageFullToastForTests(): void {
    storageFullShownAt = -Infinity;
}

onStorageFull(() => useToastStore.getState().showStorageFullToast());

