import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "flowbite-react";
import { ModalBox } from "@/components/common/ModalBox";
import { useServerFeatures } from "@/store/serverStatus";
import { useToastStore } from "@/store/toast";
import {
    CACHE_CATEGORIES,
    clearCacheCategory,
    formatBytes,
    getStorageEstimate,
    measureCacheSizes,
    type CacheCategory,
    type CacheSizes,
    type StorageEstimate,
} from "@/helpers/storageUsage";

/** Share of the quota above which the usage line warns. */
const NEARLY_FULL = 0.8;

/** Clearing a cache keeps projects, cards, uploads and settings. */
export function StorageSettings() {
    // MPC Autofill needs the server: its cache is listed only with one, or when it holds data
    const serverFeatures = useServerFeatures();
    const [sizes, setSizes] = useState<CacheSizes | null>(null);
    const [estimate, setEstimate] = useState<StorageEstimate | null>(null);
    const [confirming, setConfirming] = useState<CacheCategory | null>(null);
    const [clearing, setClearing] = useState(false);
    const cancelRef = useRef<HTMLButtonElement>(null);
    // The button that opened the dialog, which gets the focus back
    const triggerRef = useRef<HTMLElement | null>(null);

    const refresh = useCallback(async () => {
        const [measured, browserEstimate] = await Promise.all([measureCacheSizes(), getStorageEstimate()]);
        setSizes(measured);
        setEstimate(browserEstimate);
    }, []);

    useEffect(() => {
        void refresh();
    }, [refresh]);

    useEffect(() => {
        if (confirming) cancelRef.current?.focus();
    }, [confirming]);

    const openConfirm = (category: CacheCategory, trigger: HTMLElement) => {
        triggerRef.current = trigger;
        setConfirming(category);
    };

    const closeConfirm = () => {
        setConfirming(null);
        triggerRef.current?.focus();
    };

    const confirmClear = async () => {
        if (!confirming) return;
        setClearing(true);
        try {
            await clearCacheCategory(confirming.id);
        } catch (error) {
            useToastStore.getState().showErrorToast(
                `Could not clear ${confirming.name}: ${error instanceof Error ? error.message : String(error)}`
            );
        } finally {
            setClearing(false);
            closeConfirm();
            await refresh();
        }
    };

    const categories = CACHE_CATEGORIES.filter((c) => c.id !== "mpc" || serverFeatures || (sizes?.mpc ?? 0) > 0);
    const nearlyFull = !!estimate && estimate.quota > 0 && estimate.usage / estimate.quota >= NEARLY_FULL;

    return (
        <div className="space-y-2">
            {estimate && (
                <p className={`text-sm ${nearlyFull ? "text-red-700 dark:text-red-400" : "text-gray-700 dark:text-gray-300"}`}>
                    {formatBytes(estimate.usage)} used of {formatBytes(estimate.quota)} available
                    {nearlyFull && ". Storage is almost full."}
                </p>
            )}

            <ul className="divide-y divide-gray-200 rounded-lg border border-gray-200 dark:divide-gray-600 dark:border-gray-600" aria-label="Caches">
                {categories.map((category) => {
                    const size = sizes?.[category.id];
                    return (
                        <li key={category.id} className="flex items-center gap-2 px-3 py-1.5">
                            <span className="flex-1 text-sm text-gray-900 dark:text-white">{category.label}</span>
                            <span className="text-sm tabular-nums text-gray-500 dark:text-gray-300">
                                {size === undefined ? "..." : formatBytes(size)}
                            </span>
                            <button
                                type="button"
                                onClick={(e) => openConfirm(category, e.currentTarget)}
                                disabled={!size}
                                aria-label={`Clear ${category.name}`}
                                className="no-active-translate rounded px-2 py-0.5 text-sm font-medium text-gray-700 hover:bg-gray-200 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent dark:text-gray-200 dark:hover:bg-gray-600 dark:hover:text-white"
                            >
                                Clear
                            </button>
                        </li>
                    );
                })}
            </ul>

            <p className="text-xs text-gray-500 dark:text-gray-300">
                Cleared caches fill up again as needed. Projects, cards, uploads and settings are kept.
            </p>

            {confirming && createPortal(
                <div className="fixed inset-0 z-100 bg-gray-900/50 flex items-center justify-center">
                    <ModalBox
                        label={`Clear ${confirming.name}?`}
                        onClose={() => { if (!clearing) closeConfirm(); }}
                        className="bg-white dark:bg-gray-800 p-6 rounded shadow-md w-96 text-center"
                    >
                        <div className="mb-4 text-lg font-semibold text-gray-800 dark:text-white">
                            Clear {confirming.name}?
                        </div>
                        <div className="mb-5 text-base font-normal text-gray-500 dark:text-gray-400 space-y-2">
                            <p>
                                This deletes {formatBytes(sizes?.[confirming.id] ?? 0)} of {confirming.contents}.
                                They are downloaded or rebuilt when needed.
                            </p>
                            <p>Projects, cards, uploads and settings are not deleted.</p>
                        </div>
                        <div className="flex justify-center gap-4">
                            <Button
                                color="failure"
                                className="bg-red-600 hover:bg-red-700 text-white"
                                onClick={confirmClear}
                                disabled={clearing}
                            >
                                {clearing ? "Clearing..." : "Clear"}
                            </Button>
                            <Button ref={cancelRef} color="gray" onClick={closeConfirm} disabled={clearing}>
                                Cancel
                            </Button>
                        </div>
                    </ModalBox>
                </div>,
                document.body
            )}
        </div>
    );
}
