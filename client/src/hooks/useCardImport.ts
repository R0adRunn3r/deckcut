import { useRef, useCallback } from "react";
import { ImportOrchestrator } from "@/helpers/ImportOrchestrator";
import type { ImportIntent } from "@/helpers/importParsers";
import type { CorrectedName } from "@/helpers/streamCards";
import type { ReadLine } from "../../../shared/types";
import { useToastStore } from "@/store/toast";
import { handleAutoImportTokens } from "@/helpers/tokenImportHelper";

interface UseCardImportOptions {
    onComplete?: (report: ImportReport) => void;
}

export interface ImportReport {
    /** Names whose typing slip was corrected */
    corrected: readonly CorrectedName[];
    /** Cards whose requested printing does not exist, as requested: each got another printing */
    printingsNotFound: readonly string[];
    /** Number of cards not found, and number waiting for the user to choose */
    notFound: number;
    toChoose: number;
    /** Lines that gave no card because their catalogue could not be asked, and why; null when all were answered */
    unreached: { lines: ReadonlySet<ReadLine>; message: string } | null;
}

export interface ProcessOptions {
    /** Report unreachable lines in `unreached` so they can be retried, instead of adding error cards for them. */
    handBack?: boolean;
}

export interface UseCardImportReturn {
    /** Resolves to null when the import was stopped or failed. */
    processCards: (intents: ImportIntent[], options?: ProcessOptions) => Promise<ImportReport | null>;
    cancel: () => void;
}

/**
 * Processes import intents, with error toasts, automatic token import and cancellation.
 * Imports started through one instance are queued, so pressing Fetch twice loses no list.
 */
export function useCardImport(options: UseCardImportOptions = {}): UseCardImportReturn {
    const controllers = useRef(new Set<AbortController>());
    const queue = useRef<Promise<unknown>>(Promise.resolve());
    const onCompleteRef = useRef(options.onComplete);
    onCompleteRef.current = options.onComplete;

    const processCards = useCallback((intents: ImportIntent[], { handBack = false }: ProcessOptions = {}): Promise<ImportReport | null> => {
        if (intents.length === 0) {
            useToastStore.getState().showErrorToast("No valid cards found to import. Please check your input.");
            return Promise.resolve(null);
        }

        const controller = new AbortController();
        controllers.current.add(controller);

        const run = async (): Promise<ImportReport | null> => {
            if (controller.signal.aborted) return null;
            const corrected: CorrectedName[] = [];
            const printingsNotFound: string[] = [];
            let notFound = 0;
            let toChoose = 0;
            const unreached = new Set<ReadLine>();
            let whyUnreached = "";
            const report = (): ImportReport => ({
                corrected, printingsNotFound, notFound, toChoose,
                unreached: unreached.size > 0 ? { lines: unreached, message: whyUnreached } : null,
            });
            try {
                await ImportOrchestrator.process(intents, {
                    signal: controller.signal,
                    onCorrected: (name) => { corrected.push(name); },
                    onPrintingNotFound: (asked) => { printingsNotFound.push(asked); },
                    onNotFound: (copies) => { notFound += copies; },
                    onToChoose: (copies) => { toChoose += copies; },
                    ...(handBack ? {
                        onUnreached: (entries, message) => {
                            for (const { line } of entries) if (line) unreached.add(line);
                            whyUnreached ||= message;
                        },
                    } : {}),
                    onComplete: () => {
                        onCompleteRef.current?.(report());
                        void handleAutoImportTokens({ silent: true });
                    }
                });
                return controller.signal.aborted ? null : report();
            } catch (err: unknown) {
                if (controller.signal.aborted) return null;
                if (err instanceof Error && err.name !== "AbortError") {
                    useToastStore.getState().showErrorToast(err.message || "Something went wrong while fetching cards.");
                } else if (!(err instanceof Error)) {
                    useToastStore.getState().showErrorToast("An unknown error occurred while fetching cards.");
                }
                return null;
            } finally {
                controllers.current.delete(controller);
            }
        };

        const result = queue.current.then(run);
        queue.current = result;
        return result;
    }, []);

    const cancel = useCallback(() => {
        for (const controller of controllers.current) controller.abort();
        controllers.current.clear();
    }, []);

    return { processCards, cancel };
}
