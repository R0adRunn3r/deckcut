import type { ImportResult } from "@/store/printerProfiles";
import { profilesStrings as S } from "./strings";

export type ImportNotice =
    | { kind: "done"; title: string; body: string; profileId: string }
    | { kind: "clash"; title: string; body: string }
    | { kind: "refused"; title: string; body: string };

export function importNotice(result: ImportResult, fileName?: string): ImportNotice {
    switch (result.status) {
        case "added":
            return { kind: "done", title: S.result.added(result.profile.name || S.unnamed), body: S.result.otherPrinter, profileId: result.profile.id };
        case "replaced":
            return { kind: "done", title: S.result.replaced(result.profile.name || S.unnamed), body: S.result.otherPrinter, profileId: result.profile.id };
        case "clash": {
            const same = result.existing.id === result.incoming.id;
            const title = same ? S.result.dupSame(result.existing.name || S.unnamed) : S.result.dup(result.existing.name || S.unnamed);
            return { kind: "clash", title, body: S.result.dupHint };
        }
        case "error":
            return {
                kind: "refused",
                title: S.result.failedTitleFile(fileName),
                body: result.error === "newer-version" ? S.result.newer : result.error === "damaged" ? S.result.damaged : S.result.bad,
            };
    }
}
