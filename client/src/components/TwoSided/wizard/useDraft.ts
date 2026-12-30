import { useCallback, useEffect, useRef, useState } from "react";
import type { PrinterProfile } from "@/helpers/duplex/types";
import { usePrinterProfilesStore } from "@/store/printerProfiles";

/**
 * The draft profile while the setup is open. This state is the source of truth; changes are written to the
 * profiles store (IndexedDB) one at a time, and only the latest pending state is written.
 */
export function useDraft(initial: PrinterProfile | null) {
    const [draft, setDraft] = useState<PrinterProfile | null>(initial);
    const current = useRef<PrinterProfile | null>(initial);
    const pending = useRef<PrinterProfile | null>(null);
    const writing = useRef<Promise<void> | null>(null);

    const write = useCallback(() => {
        if (writing.current) return;
        writing.current = (async () => {
            // Without this, the finally block could run before writing.current is assigned
            await Promise.resolve();
            try {
                while (pending.current) {
                    const next = pending.current;
                    pending.current = null;
                    await usePrinterProfilesStore.getState().save(next);
                }
            } catch (err) {
                console.error("Two-sided setup: could not save the draft", err);
            } finally {
                writing.current = null;
            }
        })();
    }, []);

    const replace = useCallback((p: PrinterProfile | null, persist = true) => {
        current.current = p;
        setDraft(p);
        if (p && persist) {
            pending.current = p;
            write();
        }
    }, [write]);

    const change = useCallback((fn: (p: PrinterProfile) => PrinterProfile) => {
        const p = current.current;
        if (!p) return;
        const next = fn(p);
        if (next === p) return;
        replace(next);
    }, [replace]);

    /** Resolves when every change is stored. */
    const flush = useCallback(async () => {
        while (writing.current || pending.current) {
            if (!writing.current) write();
            await writing.current;
        }
    }, [write]);

    useEffect(() => () => { void flush(); }, [flush]);

    return { draft, change, replace, flush, current };
}
