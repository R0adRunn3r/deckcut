import { ImageProcessor } from "./imageProcessor";
import { useToastStore } from "../store/toast";

let enrichmentAbortController = new AbortController();

export function getEnrichmentAbortController(): AbortController {
    return enrichmentAbortController;
}

function resetEnrichmentAbortController(): void {
    enrichmentAbortController = new AbortController();
}

export function cancelAllProcessing(): void {
    ImageProcessor.getInstance().cancelAll();

    enrichmentAbortController.abort();
    resetEnrichmentAbortController(); // an aborted controller cannot be reused

    useToastStore.getState().clearToasts();
}
