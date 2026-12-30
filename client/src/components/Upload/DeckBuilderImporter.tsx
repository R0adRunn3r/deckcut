import { useRef, useState } from "react";
import { TextInput } from "flowbite-react";
import { toIntent, type ImportIntent } from "@/helpers/importParsers";
import { useSiteReach } from "@/games/availability";
import { useArtTabInUse } from "@/games/pictureSource";
import { gameModule } from "@/games/registry";
import { projectGameOf } from "@/games/legacy";
import { reachOf } from "@/games/shared/reach";
import { useSettingsStore } from "@/store/settings";
import { deckLinkStrings, orList } from "../Games/strings";
import { useLoadingStore } from "@/store/loading";
import { useToastStore } from "@/store/toast";
import { useCardImport } from "@/hooks/useCardImport";
import { AutoTooltip } from "../common";
import { showImportSummary } from "./importSummary";
import { linkProblem, readLink } from "./readLink";
import { unreachedStrings } from "./strings";

type Props = {
    mobile?: boolean;
    onUploadComplete?: () => void;
};

/** Imports a list from a link to one of the deck sites the game supports. */
export function DeckBuilderImporter({ mobile, onUploadComplete }: Props) {
    const [deckUrl, setDeckUrl] = useState("");
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    /** Entries whose catalogue could not be reached: importing the same link again retries only these */
    const toAskAgain = useRef<{ url: string; intents: ImportIntent[] } | null>(null);

    const setLoadingTask = useLoadingStore((state) => state.setLoadingTask);
    const showToast = useToastStore((state) => state.showDoneToast);
    const preferredArtSource = useArtTabInUse();
    const { processCards } = useCardImport();
    const site = useSiteReach();
    const importers = gameModule(useSettingsStore((s) => projectGameOf(s))).capabilities.listImporters
        .filter((importer) => reachOf(importer, site) === "ok");
    const importer = importers.find((one) => one.matches(deckUrl));

    const handleImport = async () => {
        if (!importer) {
            setError(deckLinkStrings.pasteFrom(orList(importers.map((one) => one.name))));
            return;
        }
        setError(null);
        setIsLoading(true);
        setLoadingTask("Fetching cards");

        try {
            const url = deckUrl.trim();
            const isAgain = toAskAgain.current?.url === url;
            const { lines, leftOut } = isAgain ? { lines: [], leftOut: [] } : await readLink(importer, url);
            const intents = isAgain ? toAskAgain.current!.intents : lines.map(toIntent).map((intent) => ({
                ...intent,
                sourcePreference: intent.sourcePreference ?? preferredArtSource,
            }));
            toAskAgain.current = null;

            // The rest of the import does not block the page
            setLoadingTask(null);
            const cards = intents.reduce((sum, { quantity }) => sum + quantity, 0);
            showToast(cards === 1 ? "Importing one card from the list…" : `Importing ${cards} cards from the list…`);

            const report = await processCards(intents, { handBack: true });
            const unreached = report?.unreached;
            if (unreached) {
                const left = intents.filter(({ line }) => line && unreached.lines.has(line));
                toAskAgain.current = { url, intents: left };
                const problem = unreachedStrings.fromLink(unreached.message, left.reduce((sum, { quantity }) => sum + quantity, 0));
                setError(problem);
                if (mobile) useToastStore.getState().showErrorToast(problem);
            } else {
                setDeckUrl("");
            }
            onUploadComplete?.();
            if (report) showImportSummary(leftOut, report.corrected, report.printingsNotFound, report);
        } catch (err) {
            setError(linkProblem(err));
            setLoadingTask(null);
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className={`${mobile ? "landscape:space-y-1 space-y-2" : "space-y-4 mb-2"}`}>
            <div className={`flex items-center justify-between ${mobile ? 'landscape:hidden' : ''}`}>
                <h6 className="font-medium dark:text-white">Import Deck</h6>
                <AutoTooltip
                    content={
                        <span>
                            {deckLinkStrings.tooltip.before}
                            {importers.map((importer, i) => (
                                <span key={importer.id}>
                                    {i > 0 && (i === importers.length - 1 ? " or " : ", ")}
                                    <a href={importer.site} target="_blank" rel="noreferrer" className="underline">{importer.name}</a>
                                </span>
                            ))}
                            {deckLinkStrings.tooltip.after}
                        </span>
                    }
                    mobile={mobile}
                    tooltipClassName="w-[80%]"
                />
            </div>

            <div className={`flex flex-col gap-2 ${mobile ? 'landscape:gap-2' : ''}`}>
                <TextInput
                    type="text"
                    placeholder={deckLinkStrings.placeholder}
                    value={deckUrl}
                    onChange={(e) => {
                        setDeckUrl(e.target.value);
                        setError(null);
                    }}
                    disabled={isLoading}
                    className={`w-full ${mobile ? 'landscape:text-sm' : ''}`}
                    color={error ? "failure" : undefined}
                />
                <button
                    type="button"
                    onClick={handleImport}
                    disabled={isLoading || !importer}
                    className={`inline-block w-full text-center cursor-pointer rounded-md bg-blue-700 dark:bg-blue-600 ${mobile ? 'px-4 py-4 landscape:py-3' : 'px-4 py-3'} text-base font-medium text-white hover:bg-blue-800 dark:hover:bg-blue-700 active:translate-y-[2px] disabled:opacity-50 disabled:cursor-not-allowed disabled:active:translate-y-0`}
                >
                    {isLoading ? "Importing..." : "Import Deck"}
                </button>
            </div>

            {error && (
                <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>
            )}
        </div>
    );
}
