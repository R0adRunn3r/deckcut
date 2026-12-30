import { SetupFigure } from "../illustrations/SetupFigure";
import type { PrinterProfile } from "@/helpers/duplex/types";
import { cardClass, ghostButton, primaryButton } from "../common/styles";
import { panelStrings as S } from "./strings";
import { setupStep } from "./panelState";

export function SetupCard({ onSetup, onSkip }: { onSetup: () => void; onSkip: () => void }) {
    return (
        <section aria-labelledby="two-sided-setup-title" className={`${cardClass} flex flex-col gap-2.5`}>
            <div className="flex h-[110px] items-center justify-center overflow-hidden rounded-xl bg-gray-50 px-3 py-2 text-gray-700 dark:bg-gray-800 dark:text-gray-300">
                <SetupFigure className="h-full w-auto max-w-full" />
            </div>
            <div>
                <h3 id="two-sided-setup-title" className="text-[15px] font-semibold text-gray-900 dark:text-white">{S.setup.title}</h3>
                <p className="mt-0.5 text-[13px] text-gray-600 dark:text-gray-300">{S.setup.body}</p>
            </div>
            <button type="button" className={`${primaryButton()} w-full`} onClick={onSetup}>{S.setup.cta}</button>
            <button type="button" className={`${ghostButton()} self-center`} onClick={onSkip}>{S.setup.skip}</button>
        </section>
    );
}

/** Shown when a setup was closed before the end. */
export function ProgressCard({ draft, onContinue, onRestart }: { draft: PrinterProfile; onContinue: () => void; onRestart: () => void }) {
    const n = setupStep(draft);
    // The current step counts as half done
    const pct = Math.round(((n - 0.5) / 7) * 100);
    return (
        <section aria-labelledby="two-sided-progress-title" className={`${cardClass} flex flex-col gap-2.5`}>
            <div className="flex items-baseline justify-between gap-2">
                <h3 id="two-sided-progress-title" className="text-[15px] font-semibold text-gray-900 dark:text-white">{S.progress.title}</h3>
                <span className="text-xs text-gray-600 tabular-nums dark:text-gray-300">{S.progress.count(n)}</span>
            </div>
            <div
                role="progressbar"
                aria-labelledby="two-sided-progress-title"
                aria-valuemin={0}
                aria-valuemax={7}
                aria-valuenow={n}
                aria-valuetext={S.progress.count(n)}
                className="h-1.5 overflow-hidden rounded-full bg-gray-300 dark:bg-gray-600"
            >
                <div className="h-full rounded-full bg-blue-600" style={{ width: `${pct}%` }} />
            </div>
            <p className="text-[13px] text-gray-700 dark:text-gray-200">{S.progress.next(draft.setup?.step ?? 1, draft.duplex.mode === "manual")}</p>
            <button type="button" className={`${primaryButton()} w-full`} onClick={onContinue}>{S.progress.cta}</button>
            <button type="button" className={`${ghostButton()} self-center`} onClick={onRestart}>{S.progress.restart}</button>
        </section>
    );
}
