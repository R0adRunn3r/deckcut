import { ImportOrchestrator } from "./ImportOrchestrator";
import { useSettingsStore } from "@/store/settings";

export interface AutoTokenOptions {
    signal?: AbortSignal;
    onComplete?: () => void;
    onNoTokens?: () => void;
    /** Runs after an import and not on request: only if autoImportTokens is on, without the tokens already there, and without throwing */
    silent?: boolean;
}

export async function handleAutoImportTokens(options: AutoTokenOptions = {}) {
    const { silent = false } = options;

    if (silent && !useSettingsStore.getState().autoImportTokens) {
        return;
    }

    try {
        await ImportOrchestrator.importMissingTokens({
            skipExisting: silent,
            signal: options.signal,
            onComplete: options.onComplete,
            onNoTokens: options.onNoTokens,
        });
    } catch (err: unknown) {
        if (err instanceof Error && err.name === "AbortError") {
            return;
        }
        console.error("Failed to auto-import tokens:", err);
        if (!silent) {
            throw err;
        }
    }
}
