import { AlertTriangle, Printer } from "lucide-react";
import { useTwoSidedWizardStore } from "@/store/twoSidedWizard";
import { StatusText } from "../common/ui";
import { linkButton } from "../common/styles";
import { runRemedy } from "../panel/usePanelState";
import type { Remedy } from "../panel/panelState";
import { paperName } from "../common/format";
import { useProjectPage } from "../panel/usePanelState";
import { panelStrings } from "../panel/strings";
import { revealTwoSidedPanel } from "../panel/reveal";
import type { TwoSidedExportSummary } from "./exportSummary";
import { exportStrings as S } from "./strings";

function RemedyLink({ remedy, setupLabel }: { remedy: Remedy; setupLabel: string }) {
    const label = remedy.kind === "use"
        ? panelStrings.remedy.use(remedy.profile.name)
        : remedy.kind === "continue" ? panelStrings.remedy.continue(remedy.step) : setupLabel;
    return <button type="button" className={`${linkButton} text-xs`} onClick={() => runRemedy(remedy)}>{label}</button>;
}

function ChangeLink() {
    return <button type="button" className={`${linkButton} text-xs`} onClick={() => revealTwoSidedPanel()}>{S.change}</button>;
}

/** The row under the export button: the profile in use and how to print, or why backs print without correction. */
export function TwoSidedExportRow({ summary, compact = false }: { summary: TwoSidedExportSummary; compact?: boolean }) {
    const page = useProjectPage();
    const paper = paperName(page);
    const row = summary.row;
    const remedy = summary.remedy;

    if (compact && row.kind === "profile") {
        return (
            <div className="flex items-center gap-2.5 text-[13px] text-gray-900 dark:text-white">
                <Printer className="size-4 shrink-0 text-gray-600 dark:text-gray-300" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{row.profile.name}</span>
                <StatusText tone={row.status.tone} className="shrink-0">{row.status.short}</StatusText>
            </div>
        );
    }

    const reminder = <p className="mt-0.5 text-xs text-gray-600 dark:text-gray-300">{row.reminder}</p>;

    if (row.kind === "notSetUp" || row.kind === "deleted" || row.kind === "inSetup") {
        // The device has a profile for this page, but none is chosen
        const chooseOne = row.kind === "notSetUp" && remedy.kind === "use";
        const title = chooseOne ? S.unchosen.title : row.kind === "notSetUp" ? S.uncal.title : row.kind === "deleted" ? S.deleted.title : S.inSetup.title;
        const body = chooseOne ? S.unchosen.body : row.kind === "notSetUp" ? S.uncal.body : row.kind === "deleted" ? S.deleted.body : S.inSetup.body;
        const action = row.kind === "inSetup"
            ? <button type="button" className={`${linkButton} text-xs`} onClick={() => useTwoSidedWizardStore.getState().open({ kind: "resume", profileId: row.profile.id })}>{S.inSetup.cta}</button>
            : <RemedyLink remedy={remedy} setupLabel={S.uncal.cta} />;
        return (
            <div className="flex items-start gap-2.5 text-[13px]" role="note">
                <AlertTriangle className="mt-px size-4 shrink-0 text-yellow-600 dark:text-yellow-300" aria-hidden="true" />
                <div className="min-w-0">
                    <p className="font-semibold text-gray-900 dark:text-white">{title}</p>
                    <p className="mt-0.5 text-xs text-gray-600 dark:text-gray-300">{body} {action}</p>
                    {reminder}
                </div>
            </div>
        );
    }

    const name = row.kind === "elsewhere" ? row.name : row.profile.name;
    return (
        <div className="flex items-start gap-2.5 text-[13px]">
            <Printer className="mt-px size-4 shrink-0 text-gray-600 dark:text-gray-300" aria-hidden="true" />
            <div className="min-w-0">
                <p className="font-semibold break-words text-gray-900 dark:text-white">{name}</p>
                {reminder}
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                    {row.kind === "profile" && <StatusText tone={row.status.tone}>{row.status.short}</StatusText>}
                    {row.kind === "mismatch" && <StatusText tone="warn">{S.mismatch(row.profilePaper)}</StatusText>}
                    {row.kind === "mismatch" && <RemedyLink remedy={remedy} setupLabel={panelStrings.mismatch.cta(paper)} />}
                    {row.kind === "elsewhere" && <StatusText tone="warn">{S.elsewhere}</StatusText>}
                    <ChangeLink />
                </div>
            </div>
        </div>
    );
}
