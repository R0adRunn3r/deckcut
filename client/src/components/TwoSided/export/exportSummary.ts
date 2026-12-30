/**
 * What the Export panel says about two-sided printing before an export.
 * Must use the same profile resolution as the export itself.
 */
import { resolveProfile } from "@/helpers/duplex/profile";
import type { PageSize } from "@/helpers/duplex/model";
import type { PrinterProfile, ProfileDuplex } from "@/helpers/duplex/types";
import { profilePaperName, profileStatus, type StatusView } from "../common/format";
import { remedyFor, type Remedy } from "../panel/panelState";
import { exportStrings as S } from "./strings";

export type ExportRow =
    | { kind: "profile"; profile: PrinterProfile; status: StatusView; reminder: string }
    | { kind: "notSetUp"; reminder: string }
    | { kind: "mismatch"; profile: PrinterProfile; profilePaper: string; reminder: string }
    | { kind: "elsewhere"; name: string; reminder: string }
    | { kind: "deleted"; reminder: string }
    | { kind: "inSetup"; profile: PrinterProfile; reminder: string };

export interface TwoSidedExportSummary {
    files: 1 | 2;
    sublabel: string;
    row: ExportRow;
    /** The action to offer when backs print without correction */
    remedy: Remedy;
}

export function reminderFor(d: Pick<ProfileDuplex, "mode" | "flip">): string {
    if (d.mode === "manual") return S.reminder.manual;
    return d.flip === "short" ? S.reminder.short : S.reminder.long;
}

export function twoSidedExportSummary(input: {
    on: boolean;
    profiles: PrinterProfile[];
    chosenId: string | null;
    copy: PrinterProfile | null;
    page: PageSize;
}): TwoSidedExportSummary | null {
    if (!input.on) return null;
    const resolved = resolveProfile({ chosenId: input.chosenId, profiles: input.profiles, page: input.page });
    const p = resolved.profile;
    // Same default as resolveTwoSided in the export
    const duplex = p?.duplex ?? { mode: "automatic" as const, flip: "long" as const };
    const files = duplex.mode === "manual" ? 2 : 1;
    const reminder = reminderFor(duplex);
    const sublabel = files === 2 ? S.sub.twoFiles : S.sub.oneFile;

    let row: ExportRow;
    if (p && p.status === "incomplete") row = { kind: "inSetup", profile: p, reminder };
    else if (p && resolved.skipped === "paper-mismatch") row = { kind: "mismatch", profile: p, profilePaper: profilePaperName(p), reminder };
    else if (p) row = { kind: "profile", profile: p, status: profileStatus(p), reminder };
    else if (resolved.missing) {
        const copy = input.copy && input.copy.id === input.chosenId ? input.copy : null;
        row = copy ? { kind: "elsewhere", name: copy.name, reminder } : { kind: "deleted", reminder };
    } else row = { kind: "notSetUp", reminder };
    return { files, sublabel, row, remedy: remedyFor(input.profiles, input.page) };
}
