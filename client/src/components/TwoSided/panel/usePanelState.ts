import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";
import { useSettingsStore } from "@/store/settings";
import { usePrinterProfilesStore } from "@/store/printerProfiles";
import { useUserPreferencesStore } from "@/store/userPreferences";
import { useTwoSidedWizardStore } from "@/store/twoSidedWizard";
import { acknowledgementKey, panelState, type PanelState, type Remedy } from "./panelState";
import { projectPage } from "../common/format";
import type { PageSize } from "@/helpers/duplex/model";

/** "Print without correction" is not persisted on purpose: the warning returns in the next session. */
export const useTwoSidedSessionStore = create<{ acknowledged: Record<string, true>; acknowledge: (key: string) => void }>((set) => ({
    acknowledged: {},
    acknowledge: (key) => set((s) => ({ acknowledged: { ...s.acknowledged, [key]: true } })),
}));

export function useProjectPage(): PageSize {
    const { pageWidth, pageHeight, pageSizeUnit } = useSettingsStore(useShallow((s) => ({
        pageWidth: s.pageWidth, pageHeight: s.pageHeight, pageSizeUnit: s.pageSizeUnit,
    })));
    return useMemo(() => projectPage({ pageWidth, pageHeight, pageSizeUnit }), [pageWidth, pageHeight, pageSizeUnit]);
}

export function usePrinterProfiles() {
    const profiles = usePrinterProfilesStore((s) => s.profiles);
    const loaded = usePrinterProfilesStore((s) => s.loaded);
    useEffect(() => {
        if (!loaded) void usePrinterProfilesStore.getState().ensureLoaded().catch((e) => console.error("Could not read printer profiles:", e));
    }, [loaded]);
    return { profiles, loaded };
}

export function useTwoSidedPanelState(): PanelState & { page: PageSize; ackKey: string } {
    const on = useSettingsStore((s) => s.twoSidedPrinting);
    const chosenId = useSettingsStore((s) => s.twoSidedProfileId);
    const copy = useSettingsStore((s) => s.twoSidedProfileCopy);
    const skipped = useUserPreferencesStore((s) => s.preferences?.twoSidedSetupSkipped ?? false);
    const page = useProjectPage();
    const { profiles, loaded } = usePrinterProfiles();
    const ackKey = acknowledgementKey(page, chosenId);
    const acknowledged = useTwoSidedSessionStore((s) => !!s.acknowledged[ackKey]);
    const state = useMemo(
        () => panelState({ on, loaded, profiles, chosenId, copy, page, skipped, acknowledged }),
        [on, loaded, profiles, chosenId, copy, page, skipped, acknowledged],
    );
    return { ...state, page, ackKey };
}

export function openNewSetup(): void {
    useTwoSidedWizardStore.getState().open({ kind: "new" });
}

export function runRemedy(remedy: Remedy): void {
    if (remedy.kind === "use") useSettingsStore.getState().setTwoSidedProfileId(remedy.profile.id);
    else if (remedy.kind === "continue") useTwoSidedWizardStore.getState().open({ kind: "resume", profileId: remedy.draft.id });
    else openNewSetup();
}
