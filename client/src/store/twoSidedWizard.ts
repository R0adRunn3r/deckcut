/** Open state of the two-sided printing setup. The wizard is mounted once, at the page root. */
import { create } from "zustand";

export type TwoSidedWizardRequest =
    /** First setup, or "New profile" */
    | { kind: "new" }
    /** Continues a profile with status "incomplete" */
    | { kind: "resume"; profileId: string }
    /** Measures an existing profile again */
    | { kind: "recalibrate"; profileId: string };

interface TwoSidedWizardState {
    request: TwoSidedWizardRequest | null;
    open: (request: TwoSidedWizardRequest) => void;
    close: () => void;
}

export const useTwoSidedWizardStore = create<TwoSidedWizardState>((set) => ({
    request: null,
    open: (request) => set({ request }),
    close: () => set({ request: null }),
}));
