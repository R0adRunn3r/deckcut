/**
 * Runs bulkStore.ts off the main thread: a catalogue is up to 20 MB of text. Modules are found by file name (bulk.ts),
 * and whatever that file imports ends up in the worker.
 */
import type { BulkRules } from "../types";
import { sourceRelayRules } from "../descriptions";
import { refreshCatalogue } from "./bulkStore";
import type { BulkRequest, BulkReport } from "./openBulk";

const found = Object.values(import.meta.glob<{ bulk: BulkRules<unknown> }>("../*/bulk.ts", { eager: true })).map((file) => file.bulk);

self.onmessage = async ({ data }: MessageEvent<BulkRequest>) => {
    const report = (message: BulkReport) => self.postMessage(message);
    const rules = found.find((one) => one.game === data.game);
    try {
        const trouble = rules
            ? await refreshCatalogue(rules, { ...data, relayRules: sourceRelayRules(), onProgress: (percent) => report({ percent }) })
            : "broken";
        report({ done: true, trouble });
    } catch (error) {
        console.error("[Catalogue] The worker failed:", error);
        report({ done: true, trouble: "storage" });
    }
};
