import { useState } from "react";
import { OnDemand } from "@/components/common/OnDemand";
import { useSettingsStore } from "@/store/settings";
import type { CardOption } from "@/types";
import { usePrinterProfilesStore } from "@/store/printerProfiles";
import { useTwoSidedWizardStore } from "@/store/twoSidedWizard";
import { useUserPreferencesStore } from "@/store/userPreferences";
import { SwitchRow } from "../common/ui";
import { LazyProfilesDialog } from "../lazyParts";
import { BackOptions } from "./BackOptions";
import { FineTune } from "./FineTune";
import { ProfileBlock } from "./ProfileBlock";
import { ProgressCard, SetupCard } from "./SetupCards";
import { adjustedPositions } from "./panelState";
import { openNewSetup, useTwoSidedPanelState } from "./usePanelState";
import { panelStrings as S } from "./strings";

export function TwoSidedSection({ cards = [] }: { cards?: CardOption[] }) {
    const state = useTwoSidedPanelState();
    const on = useSettingsStore((s) => s.twoSidedPrinting);
    const setOn = useSettingsStore((s) => s.setTwoSidedPrinting);
    const [profilesOpen, setProfilesOpen] = useState(false);
    const { view, page } = state;

    const startOver = async (draftId: string) => {
        await usePrinterProfilesStore.getState().remove(draftId);
        useTwoSidedWizardStore.getState().open({ kind: "new" });
    };

    return (
        <div className="flex flex-col gap-4">
            <SwitchRow id="two-sided-switch" checked={on} onChange={setOn} label={S.switchLabel} hint={S.switchHint} />

            {view.kind === "off" && <OldBackOffsets page={page} />}
            {view.kind === "setup" && (
                <SetupCard onSetup={openNewSetup} onSkip={() => { void useUserPreferencesStore.getState().setTwoSidedSetupSkipped(true); }} />
            )}
            {view.kind === "progress" && (
                <ProgressCard
                    draft={view.draft}
                    onContinue={() => useTwoSidedWizardStore.getState().open({ kind: "resume", profileId: view.draft.id })}
                    onRestart={() => { void startOver(view.draft.id); }}
                />
            )}
            {view.kind !== "off" && view.kind !== "loading" && view.kind !== "setup" && view.kind !== "progress" && (
                <ProfileBlock state={state} onOpenProfiles={() => setProfilesOpen(true)} />
            )}

            {state.showBackOptions && (
                <>
                    <div className="-mx-4 border-t border-gray-200 dark:border-gray-600" />
                    <BackOptions page={page} cards={cards} />
                    <FineTune profile={view.kind === "ready" ? view.profile : null} page={page} />
                </>
            )}

            {profilesOpen && (
                <OnDemand onMissing={() => setProfilesOpen(false)}>
                    <LazyProfilesDialog open onClose={() => setProfilesOpen(false)} />
                </OnDemand>
            )}
        </div>
    );
}

/**
 * With two-sided printing off, the back offsets stay reachable while they are in use or the export
 * prints "Backs only", because they move those backs too.
 */
function OldBackOffsets({ page }: { page: ReturnType<typeof useTwoSidedPanelState>["page"] }) {
    const own = useSettingsStore((s) => s.useCustomBackOffset);
    const adjusted = useSettingsStore((s) => adjustedPositions(s.perCardBackOffsets));
    const backsOnly = useSettingsStore((s) => s.exportMode === "backs");
    if (!own && adjusted === 0 && !backsOnly) return null;
    return (
        <>
            <div className="-mx-4 border-t border-gray-200 dark:border-gray-600" />
            <FineTune profile={null} page={page} projectOnly />
        </>
    );
}
