/**
 * Mount point of the two-sided setup, which is a separate chunk loaded on first opening,
 * or in idle time when two-sided printing is on.
 */
import { lazy, useEffect } from "react";
import { OnDemand } from "@/components/common/OnDemand";
import { useSettingsStore } from "@/store/settings";
import { useTwoSidedWizardStore } from "@/store/twoSidedWizard";

const load = () => import("./TwoSidedWizard");
const Wizard = lazy(() => load().then((m) => ({ default: m.TwoSidedWizard })));

type IdleWindow = Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
};

export function TwoSidedWizardMount() {
    const open = useTwoSidedWizardStore((s) => s.request !== null);
    const likely = useSettingsStore((s) => s.twoSidedPrinting);

    useEffect(() => {
        if (!likely) return;
        const w = window as IdleWindow;
        if (w.requestIdleCallback) {
            const id = w.requestIdleCallback(() => void load(), { timeout: 4000 });
            return () => w.cancelIdleCallback?.(id);
        }
        const t = setTimeout(() => void load(), 2000);
        return () => clearTimeout(t);
    }, [likely]);

    if (!open) return null;
    return (
        <OnDemand onMissing={() => useTwoSidedWizardStore.getState().close()}>
            <Wizard />
        </OnDemand>
    );
}
