import type { ReactNode } from "react";
import { usePrinterProfilesStore } from "@/store/printerProfiles";
import { withBackOrder } from "@/helpers/duplex/profile";
import type { TwoSidedResult } from "@/helpers/pdf/exportPdf";
import { ReinsertFigure } from "../illustrations/ReinsertFigure";
import { ghostButton, neutralButton } from "../common/styles";
import { exportStrings as S } from "./strings";

const fileList = (files: string[]) => files.join(", ");

function Step({ n, children }: { n: number; children: ReactNode }) {
    return (
        <li className="grid grid-cols-[1.375rem_1fr] gap-2.5 text-[13px] text-gray-900 dark:text-white">
            <span aria-hidden="true" className="flex size-[22px] items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-700 dark:bg-blue-400/20 dark:text-blue-300">{n}</span>
            <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
        </li>
    );
}

/**
 * Instructions shown after a manual two-sided export. Some printers stack the pile in the opposite order;
 * PileOrder then offers to write the backs starting from the last sheet.
 */
export function HowToPrint({ result, onExportAgain }: { result: TwoSidedResult; onExportAgain: () => void }) {
    const feed = result.manualFeed ?? "front";
    const fronts = result.documents.find((d) => d.role === "fronts")?.files ?? [];
    const backs = result.documents.find((d) => d.role === "backs")?.files ?? [];
    const n = result.sheets;
    const fileFirst = result.backOrder === "reverse" ? n : 1;
    const step2 = feed === "rear" ? S.howto.step2.rear : S.howto.step2.front;

    return (
        <section aria-labelledby="how-to-print-title" className="mt-3">
            <h3 id="how-to-print-title" className="mb-2 text-[13px] font-semibold text-gray-900 dark:text-white">{S.howto.title}</h3>
            <div className="mb-2.5 flex h-28 items-center justify-center overflow-hidden rounded-[10px] bg-white px-3 py-2 text-gray-700 dark:bg-gray-800 dark:text-gray-300">
                <ReinsertFigure feed={feed} className="h-full w-auto max-w-full" />
            </div>
            <ol className="flex flex-col gap-2.5">
                <Step n={1}>{S.howto.step1.before}<b className="font-semibold">{fileList(fronts)}</b>{S.howto.step1.after}</Step>
                <Step n={2}>{step2.before}<b className="font-semibold">{step2.bold}</b>{step2.after}{S.howto.step2.first(fileFirst)}</Step>
                <Step n={3}>{S.howto.step3.before}<b className="font-semibold">{fileList(backs)}</b>{S.howto.step3.after}</Step>
            </ol>
            <p className="mt-2.5 text-xs text-gray-600 dark:text-gray-300">{S.howto.note}</p>
            {n > 1 && result.profile && <PileOrder result={result} feed={feed} onExportAgain={onExportAgain} />}
        </section>
    );
}

function PileOrder({ result, feed, onExportAgain }: { result: TwoSidedResult; feed: "front" | "rear"; onExportAgain: () => void }) {
    const profile = usePrinterProfilesStore((s) => s.profiles.find((p) => p.id === result.profile?.id));
    const update = usePrinterProfilesStore((s) => s.update);
    if (!profile || profile.duplex.mode !== "manual") return null;
    const n = result.sheets;
    const saved = profile.duplex.manual?.backOrder ?? "same";
    const set = (order: "same" | "reverse") => { void update(profile.id, (p) => withBackOrder(p, order)); };

    if (saved !== result.backOrder) {
        // The order was changed after this file was written
        const first = saved === "reverse" ? n : 1;
        return (
            <div className="mt-3 border-t border-gray-300 pt-3 dark:border-gray-600" role="status">
                <p className="text-xs font-medium text-gray-900 dark:text-white">{S.howto.order.saved(first, profile.name)}</p>
                <p className="mt-0.5 text-xs text-gray-600 dark:text-gray-300">{S.howto.order.againHint(result.backOrder === "reverse" ? n : 1)}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button type="button" className={neutralButton("sm")} onClick={onExportAgain}>{S.howto.order.again}</button>
                    <button type="button" className={ghostButton("sm")} onClick={() => set(result.backOrder)}>{S.howto.order.undo}</button>
                </div>
            </div>
        );
    }
    const other = result.backOrder === "reverse" ? 1 : n;
    return (
        <div className="mt-3 border-t border-gray-300 pt-3 dark:border-gray-600">
            <p className="text-xs font-medium text-gray-900 dark:text-white">{S.howto.order.question(other, feed)}</p>
            <p className="mt-0.5 text-xs text-gray-600 dark:text-gray-300">{S.howto.order.explain(other)}</p>
            <button type="button" className={`${neutralButton("sm")} mt-2`} onClick={() => set(result.backOrder === "reverse" ? "same" : "reverse")}>
                {S.howto.order.write(other)}
            </button>
        </div>
    );
}
