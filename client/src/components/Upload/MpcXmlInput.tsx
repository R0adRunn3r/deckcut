import { forwardRef, type ChangeEvent } from "react";
import { parseMpcXml } from "@/helpers/importParsers";
import { useSettingsStore } from "@/store/settings";
import { useToastStore } from "@/store/toast";
import { useCardImport } from "@/hooks/useCardImport";

type Props = {
    onUploadComplete?: () => void;
    accept?: string;
};

async function readText(file: File): Promise<string> {
    return new Promise((resolve) => {
        const r = new FileReader();
        r.onloadend = () => resolve(String(r.result || ""));
        r.readAsText(file);
    });
}

/** The hidden file input that imports a saved list of pictures; the Upload Images menu opens it through the ref. */
export const MpcXmlInput = forwardRef<HTMLInputElement, Props>(function MpcXmlInput({ onUploadComplete, accept = ".xml,.txt,.csv,.log,text/xml,text/plain" }, ref) {
    const { processCards } = useCardImport({
        onComplete: () => {
            useSettingsStore.getState().setSortBy("manual");
            onUploadComplete?.();
        }
    });

    const handleImportMpcXml = async (e: ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        try {
            const text = await readText(file);
            const intents = parseMpcXml(text);

            if (intents.length === 0) {
                useToastStore.getState().showErrorToast("No cards found in the file.");
                return;
            }

            await processCards(intents);
        } catch (err) {
            console.error(err);
            useToastStore.getState().showErrorToast(
                err instanceof Error ? err.message : "Failed to parse file or import cards."
            );
        } finally {
            if (e.target) e.target.value = "";
        }
    };

    return (
        <input
            ref={ref}
            id="import-mpc-xml"
            type="file"
            accept={accept}
            onChange={handleImportMpcXml}
            onClick={(e) => ((e.target as HTMLInputElement).value = "")}
            className="hidden"
        />
    );
});
