import { Check, Download, FileText, LoaderCircle } from "lucide-react";
import { INSET, LINE, OK_TEXT, SURFACE, T1, T2, WARN_TEXT, cx } from "./classes";
import { S } from "./strings";
import { Button } from "./ui";

export type FileState = "idle" | "busy" | "done" | "error";

export function SheetFile({ fileName, state, onDownload }: { fileName: string; state: FileState; onDownload: () => void }) {
    return (
        <div className={cx("flex items-center gap-3 rounded-[10px] border px-3 py-2.5", SURFACE, LINE)}>
            <span className={cx("flex size-9 shrink-0 items-center justify-center rounded-lg", INSET, T2)} aria-hidden="true">
                <FileText className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
                <div className={cx("truncate text-[13px] font-medium", T1)} title={fileName}>{fileName}</div>
                <div className="mt-0.5 text-xs font-medium" aria-live="polite">
                    {state === "done" && <span className={cx("inline-flex items-center gap-1.5", OK_TEXT)}><Check className="size-3.5" aria-hidden="true" />{S.w3Downloaded}</span>}
                    {state === "busy" && <span className={cx("inline-flex items-center gap-1.5", T2)}><LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />{S.w3Preparing}</span>}
                    {state === "idle" && <span className={cx("font-normal", T2)}>{S.w3NotYet}</span>}
                    {state === "error" && <span className={WARN_TEXT}>{S.w3DownloadFailed}</span>}
                </div>
            </div>
            {state === "done" && (
                <Button size="sm" variant="neutral" onClick={onDownload} className="shrink-0">
                    <Download className="size-3.5" aria-hidden="true" />
                    {S.w3Again}
                </Button>
            )}
        </div>
    );
}
