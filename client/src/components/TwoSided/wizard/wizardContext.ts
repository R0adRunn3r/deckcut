import { createContext, useContext } from "react";
import type { PageSize } from "@/helpers/duplex/model";
import type { PrinterProfile } from "@/helpers/duplex/types";
import type { Answers } from "./flow";

export interface WizardApi {
    draft: PrinterProfile;
    answers: Answers;
    /** Applies a pure function to the draft and stores the result */
    change: (fn: (p: PrinterProfile) => PrinterProfile) => void;
    /** The project's current page */
    projectPage: PageSize;
    /** The page the draft is measured on */
    page: PageSize;
    /** Inch paper: lengths are also shown in inches */
    inch: boolean;
    touch: boolean;
    /** The draft recalibrates an existing profile */
    recal: boolean;
    toWelcome: () => void;
    goBack: () => void;
    close: () => void;
    /** Saves the profile, uses it in the project and closes; false when saving failed */
    finish: (name: string, useDefault: boolean) => Promise<boolean>;
}

export const WizardContext = createContext<WizardApi | null>(null);

export function useWizard(): WizardApi {
    const api = useContext(WizardContext);
    if (!api) throw new Error("useWizard outside the two-sided setup");
    return api;
}
