import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { PrinterProfile } from "@/helpers/duplex/types";
import type { PageSize } from "@/helpers/duplex/model";
import { OnDemand } from "@/components/common/OnDemand";
import { focusRing } from "../common/styles";
import { LazyFineTuneBody, preloadFineTuneBody } from "../lazyParts";
import { fineStrings as S } from "./strings";

/**
 * "Fine-tune by hand": the correction values, saved in the profile and so shared by every project using it,
 * and the back offsets, saved in this project. `projectOnly` shows only the offsets.
 */
export function FineTune({ profile, page, projectOnly = false }: { profile: PrinterProfile | null; page: PageSize; projectOnly?: boolean }) {
    const [open, setOpen] = useState(false);
    const regionId = useId();
    return (
        <div>
            <button
                type="button"
                aria-expanded={open}
                aria-controls={regionId}
                onPointerEnter={() => { void preloadFineTuneBody(); }}
                onFocus={() => { void preloadFineTuneBody(); }}
                onClick={() => setOpen(!open)}
                className={`no-active-translate -mx-1 flex w-[calc(100%+0.5rem)] items-center justify-between rounded-md px-1 py-1 text-sm font-medium text-gray-900 hover:bg-gray-200 dark:text-white dark:hover:bg-gray-600 ${focusRing}`}
            >
                {S.title}
                <ChevronDown className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
            </button>
            {open && (
                <div id={regionId} className="mt-3 flex flex-col gap-4">
                    <OnDemand onMissing={() => setOpen(false)}>
                        <LazyFineTuneBody profile={profile} page={page} projectOnly={projectOnly} />
                    </OnDemand>
                </div>
            )}
        </div>
    );
}

