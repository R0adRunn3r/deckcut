import { relayUrlNow, siteReach } from "@/games/availability";
import { failureMessage } from "@/games/shared/failures";
import { isAbortError } from "@/games/shared/pacedClient";
import { addressesFor, reachOf } from "@/games/shared/reach";
import type { GameModule, ListImporter, ListReading } from "@/games/types";
import { whenServerKnown } from "@/store/serverStatus";
import { listLinkStrings } from "./strings";

/** Timeout of one request to a site */
const PATIENCE_MS = 30_000;

/** Asks the site directly or by the importer's relay rules. Rejects with a message ready to show. */
async function ask(importer: ListImporter, address: string, signal?: AbortSignal): Promise<Response> {
    let problem = listLinkStrings.notHere(importer.name);
    // The server can stand in for a relay, and its status may still be unknown
    if (importer.relay) await whenServerKnown();
    for (const from of addressesFor(address, importer.relay ?? [], relayUrlNow())) {
        signal?.throwIfAborted();
        const controller = new AbortController();
        const stop = () => controller.abort();
        const timer = setTimeout(stop, PATIENCE_MS);
        signal?.addEventListener("abort", stop, { once: true });
        try {
            const answer = await fetch(from, { signal: controller.signal });
            if (answer.ok) return answer;
            problem = answer.status === 404 ? listLinkStrings.notFound(importer.name)
                : failureMessage(answer.status === 429 ? "busy" : "server", importer.name);
        } catch (error) {
            if (signal?.aborted && isAbortError(error)) throw error;
            problem = failureMessage("network", importer.name);
        } finally {
            clearTimeout(timer);
            signal?.removeEventListener("abort", stop);
        }
    }
    throw new Error(problem);
}

/** Rejects with a message ready to show, also when the list has no cards. */
export async function readLink(importer: ListImporter, url: string, signal?: AbortSignal): Promise<ListReading> {
    const reading = await importer.read(url, {
        fetchText: async (address) => (await ask(importer, address, signal)).text(),
        fetchJson: async <T>(address: string) => {
            const answer = await ask(importer, address, signal);
            try {
                return (await answer.json()) as T;
            } catch {
                throw new Error(failureMessage("server", importer.name));
            }
        },
        signal,
    });
    if (reading.lines.length === 0) throw new Error(listLinkStrings.empty);
    return reading;
}

export function linkProblem(error: unknown): string {
    return error instanceof Error ? error.message : listLinkStrings.failed;
}

/** Whether the text is one link and nothing else; a supported site's link counts without "https://" too. */
function isLink(text: string, importers: readonly ListImporter[]): boolean {
    return /^\S+$/.test(text) && (/^(?:https?:\/\/|www\.)/i.test(text) || importers.some((importer) => importer.matches(text)));
}

/**
 * The lines of a pasted text, or a message saying why there are none. A link goes to the game's importers first,
 * then to its list reader, which may know links that contain a whole list.
 *
 * @param onAsking called before the list is fetched from its site
 */
export async function readPaste(text: string, { list, capabilities }: GameModule, onAsking?: () => void): Promise<ListReading | { problem: string }> {
    if (!list) return { lines: [], leftOut: [] };
    const importers = capabilities.listImporters;
    if (!isLink(text, importers)) return list.read(text);

    const site = siteReach();
    const importer = importers.find((one) => one.matches(text));
    if (importer) {
        if (reachOf(importer, site) !== "ok") return { problem: listLinkStrings.notHere(importer.name) };
        onAsking?.();
        try {
            return await readLink(importer, text);
        } catch (error) {
            return { problem: linkProblem(error) };
        }
    }

    const reading = list.read(text);
    // A reader that accepts any line returns the address itself as a card
    if (reading.lines.some((line) => line.raw !== text)) return reading;
    return { problem: listLinkStrings.unknown(importers.filter((one) => reachOf(one, site) === "ok").map((one) => one.name)) };
}
