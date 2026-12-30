import { CONSTANTS } from "@/constants/commonConstants";
import { paperInfo } from "@/helpers/duplex/profile";
import type { PageSize } from "@/helpers/duplex/model";
import type { PrinterProfile, ProfileDuplex } from "@/helpers/duplex/types";
import type { Store as SettingsState } from "@/store/settings";
import { commonStrings as S } from "./strings";

export function projectPage(s: Pick<SettingsState, "pageWidth" | "pageHeight" | "pageSizeUnit">): PageSize {
    const k = s.pageSizeUnit === "in" ? CONSTANTS.MM_PER_IN : 1;
    return { widthMm: s.pageWidth * k, heightMm: s.pageHeight * k };
}

/** "A4", "Letter landscape", "200 x 250 mm". */
export function paperName(page: PageSize): string {
    const info = paperInfo(page.widthMm, page.heightMm);
    if (info.name === "Custom") return S.customPaper(trim(page.widthMm, 1), trim(page.heightMm, 1));
    return info.landscape ? S.landscape(info.name) : info.name;
}

export function profilePaperName(p: Pick<PrinterProfile, "paper">): string {
    return paperName({ widthMm: p.paper.widthMm, heightMm: p.paper.heightMm });
}

/** True for papers defined in inches (Letter), where lengths are also shown in inches. */
export function isInchPaper(page: PageSize): boolean {
    return paperInfo(page.widthMm, page.heightMm).inch;
}

/** "Automatic, long edge", "Manual, front tray", ... */
export function modeName(d: ProfileDuplex): string {
    if (d.mode === "manual") return d.manual?.feed === "rear" ? S.mode.manualRear : S.mode.manualFront;
    return d.flip === "short" ? S.mode.autoShort : S.mode.autoLong;
}

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** "3 Dec 2026" */
export function formatDate(iso: string | null | undefined): string {
    if (!iso) return "";
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? "" : DATE.format(d);
}

/** At most `digits` decimals, without trailing zeros ("1.5", "0.25", "2"). */
export function trim(v: number, digits = 2): string {
    const r = Number(v.toFixed(digits));
    return Object.is(r, -0) ? "0" : String(r);
}

/** "0.06 in" for a length in millimetres; the sign is dropped. */
export function inches(mm: number): string {
    return S.inches(Math.abs(mm / CONSTANTS.MM_PER_IN).toFixed(2));
}

export type StatusTone = "ok" | "neutral" | "warn";

export interface StatusView {
    tone: StatusTone;
    /** "Checked 3 Dec 2026", "Changed by hand, not checked", ... */
    text: string;
    /** "Checked", "Not checked", ... for the export row and the pills */
    short: string;
}

export function profileStatus(p: Pick<PrinterProfile, "status" | "editedByHand" | "checkedAt" | "setup">): StatusView {
    if (p.status === "incomplete") return { tone: "warn", text: S.status.stopped(Math.max(1, p.setup?.step ?? 1)), short: S.short.notSet };
    if (p.editedByHand) return { tone: "warn", text: S.status.edited, short: S.short.edited };
    if (p.status === "checked") return { tone: "ok", text: p.checkedAt ? S.status.checked(formatDate(p.checkedAt)) : S.short.checked, short: S.short.checked };
    if (p.status === "checked-best") return { tone: "neutral", text: S.status.checkedBest(formatDate(p.checkedAt)), short: S.short.checkedBest };
    return { tone: "neutral", text: S.status.measured, short: S.short.notChecked };
}
