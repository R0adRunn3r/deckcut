import { useCallback, useState } from "react";
import type { SheetFile } from "@/helpers/duplex/sheets";
import { triggerDownload } from "@/helpers/pdf/pdfOutput";
import type { FileState } from "./SheetFile";

/** `downloaded` is stored in the draft, so it survives closing the setup; `onDone` must set it there. */
export function useSheetDownload(build: () => Promise<SheetFile>, downloaded: boolean, onDone: () => void) {
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const download = useCallback(async () => {
        setBusy(true);
        setFailed(false);
        try {
            const file = await build();
            triggerDownload(file.blob, file.fileName);
            onDone();
        } catch (err) {
            console.error("Two-sided setup: could not make the sheet", err);
            setFailed(true);
        } finally {
            setBusy(false);
        }
    }, [build, onDone]);
    const state: FileState = busy ? "busy" : failed ? "error" : downloaded ? "done" : "idle";
    return { state, busy, download };
}
