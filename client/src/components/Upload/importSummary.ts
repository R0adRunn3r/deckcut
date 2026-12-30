import { cutAtWord } from "@/helpers/cutText";
import type { CorrectedName } from "@/helpers/streamCards";
import { useToastStore } from "@/store/toast";
import { importSummaryStrings } from "./strings";

/** Lines or names written out; the rest are counted */
const NAMED = 3;
const LINE_LENGTH = 60;
/** The message stays for the longer of a minimum and a time per letter */
const SHOWN_MS = 12_000;
const SHOWN_MS_A_LETTER = 60;

const short = (line: string) => cutAtWord(line, LINE_LENGTH);

/** Imported cards without a picture: not found, or awaiting the user's choice. */
export interface CardsWithout {
    notFound?: number;
    toChoose?: number;
}

/**
 * The message shown when an import ends; null when there is nothing to report.
 * @param notFound cards whose requested printing does not exist, as the user wrote them; they got another one
 */
export function importSummary(leftOut: readonly string[], corrected: readonly CorrectedName[], notFound: readonly string[] = [], without: CardsWithout = {}): string | null {
    const parts = [
        ...(without.notFound ? [importSummaryStrings.cardsNotFound(without.notFound)] : []),
        ...(without.toChoose ? [importSummaryStrings.cardsToChoose(without.toChoose)] : []),
        ...(leftOut.length > 0 ? [importSummaryStrings.leftOut(leftOut.slice(0, NAMED).map(short), leftOut.length)] : []),
        ...(corrected.length > 0 ? [importSummaryStrings.corrected(corrected.slice(0, NAMED).map(({ asked, name }) => ({ asked: short(asked), name })), corrected.length)] : []),
        ...(notFound.length > 0 ? [importSummaryStrings.printingsNotFound(notFound.slice(0, NAMED).map(short), notFound.length)] : []),
    ];
    return parts.length > 0 ? parts.join(" ") : null;
}

export function showImportSummary(leftOut: readonly string[], corrected: readonly CorrectedName[], notFound: readonly string[] = [], without: CardsWithout = {}): void {
    const message = importSummary(leftOut, corrected, notFound, without);
    if (!message) return;
    const toasts = useToastStore.getState();
    toasts.scheduleRemoval(toasts.addToast({ type: "info", message, dismissible: true }), Math.max(SHOWN_MS, message.length * SHOWN_MS_A_LETTER));
}
