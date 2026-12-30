import { useMemo } from "react";
import { useSettingsStore } from "@/store/settings";
import { usePrinterProfiles, useProjectPage } from "../panel/usePanelState";
import { twoSidedExportSummary, type TwoSidedExportSummary } from "./exportSummary";

export function useTwoSidedExportSummary(): TwoSidedExportSummary | null {
    const on = useSettingsStore((s) => s.twoSidedPrinting);
    const chosenId = useSettingsStore((s) => s.twoSidedProfileId);
    const copy = useSettingsStore((s) => s.twoSidedProfileCopy);
    const page = useProjectPage();
    const { profiles } = usePrinterProfiles();
    return useMemo(() => twoSidedExportSummary({ on, profiles, chosenId, copy, page }), [on, profiles, chosenId, copy, page]);
}
