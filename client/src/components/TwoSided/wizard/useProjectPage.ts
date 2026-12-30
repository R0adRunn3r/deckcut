import { useMemo } from "react";
import type { PageSize } from "@/helpers/duplex/model";
import { useSettingsStore } from "@/store/settings";

export function useProjectPage(): PageSize {
    const w = useSettingsStore((s) => s.pageWidth);
    const h = useSettingsStore((s) => s.pageHeight);
    const unit = useSettingsStore((s) => s.pageSizeUnit);
    return useMemo(() => {
        const k = unit === "in" ? 25.4 : 1;
        return { widthMm: w * k, heightMm: h * k };
    }, [w, h, unit]);
}
