/** The state of the two-sided printing panel, derived from the project's settings and this device's printer profiles. */
import { paperKey, profileMatchesPage, resolveProfile } from "@/helpers/duplex/profile";
import type { PageSize } from "@/helpers/duplex/model";
import type { PrinterProfile } from "@/helpers/duplex/types";

export interface PanelInput {
    on: boolean;
    loaded: boolean;
    profiles: PrinterProfile[];
    chosenId: string | null;
    /** The copy of the chosen profile stored in the project */
    copy: PrinterProfile | null;
    page: PageSize;
    /** "Print without setting up" was chosen on this device */
    skipped: boolean;
    /** "Print without correction" was chosen for this project and paper in this session */
    acknowledged: boolean;
}

export type PanelView =
    | { kind: "off" }
    | { kind: "loading" }
    /** No profiles and no setup started */
    | { kind: "setup" }
    /** A setup was started and not finished */
    | { kind: "progress"; draft: PrinterProfile }
    /** "Print without setting up" was chosen */
    | { kind: "unset" }
    /** Profiles for this paper exist, but none is chosen or default */
    | { kind: "choose" }
    /** Only profiles measured on other papers */
    | { kind: "otherPaper"; papers: string[] }
    | { kind: "ready"; profile: PrinterProfile; recalibration: PrinterProfile | null }
    /** The chosen profile was measured on another paper */
    | { kind: "mismatch"; profile: PrinterProfile }
    /** The project's profile is not on this device, but the project carries a copy */
    | { kind: "elsewhere"; copy: PrinterProfile }
    /** The project's profile is not on this device and there is no copy */
    | { kind: "deleted" };

export interface PanelState {
    view: PanelView;
    /** Finished profiles, those for this paper first */
    options: PrinterProfile[];
    /** "" shows the picker's placeholder */
    selectedId: string;
    /** Card backs, cut guides, the bleed advice and "Fine-tune by hand" */
    showBackOptions: boolean;
    /** The view's warning was answered "Print without correction" */
    acknowledged: boolean;
    remedy: Remedy;
}

/**
 * The action to offer when the project has no usable profile: a finished profile for this page
 * (the paper's default, else the last checked), else a setup in progress for this page, else a new setup.
 */
export type Remedy =
    | { kind: "use"; profile: PrinterProfile; /** Other profiles measured on this page */ others: number }
    | { kind: "continue"; draft: PrinterProfile; step: number }
    | { kind: "setup" };

const newest = (a: PrinterProfile, b: PrinterProfile) => (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt);

/** The newest setup in progress that does not recalibrate an existing profile. */
export function pendingDraft(profiles: PrinterProfile[], page?: PageSize): PrinterProfile | null {
    const drafts = profiles
        .filter((p) => p.status === "incomplete" && !p.setup?.replaces)
        .filter((p) => !page || profileMatchesPage(p, page))
        .sort(newest);
    return drafts[0] ?? null;
}

/** The unfinished recalibration of this profile, if any. */
export function recalibrationOf(profiles: PrinterProfile[], id: string): PrinterProfile | null {
    return profiles.filter((p) => p.status === "incomplete" && p.setup?.replaces === id).sort(newest)[0] ?? null;
}

export function pickerOptions(profiles: PrinterProfile[], page: PageSize): PrinterProfile[] {
    const rank = (p: PrinterProfile) => (profileMatchesPage(p, page) ? 0 : 1);
    return profiles
        .filter((p) => p.status !== "incomplete")
        .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

const lastChecked = (a: PrinterProfile, b: PrinterProfile) =>
    (b.checkedAt ?? "").localeCompare(a.checkedAt ?? "") || (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt);

export function remedyFor(profiles: PrinterProfile[], page: PageSize): Remedy {
    const key = paperKey(page.widthMm, page.heightMm);
    const here = profiles.filter((p) => p.status !== "incomplete" && profileMatchesPage(p, page));
    if (here.length > 0) {
        const best = here.find((p) => p.defaultFor.includes(key)) ?? [...here].sort(lastChecked)[0];
        return { kind: "use", profile: best, others: here.length - 1 };
    }
    const draft = pendingDraft(profiles, page);
    if (draft) return { kind: "continue", draft, step: setupStep(draft) };
    return { kind: "setup" };
}

/** The step n of "n of 7"; the welcome screen counts as step 1. */
export function setupStep(p: Pick<PrinterProfile, "setup">): number {
    return Math.min(7, Math.max(1, p.setup?.step ?? 1));
}

/** Key under which "Print without correction" is remembered: per paper and profile. */
export function acknowledgementKey(page: PageSize, profileId: string | null): string {
    return `${paperKey(page.widthMm, page.heightMm)}|${profileId ?? ""}`;
}

export function panelState(input: PanelInput): PanelState {
    const options = pickerOptions(input.profiles, input.page);
    const remedy = remedyFor(input.profiles, input.page);
    const base = { options, selectedId: "", showBackOptions: true, acknowledged: input.acknowledged, remedy };
    if (!input.on) return { ...base, view: { kind: "off" }, showBackOptions: false };
    if (!input.loaded) return { ...base, view: { kind: "loading" }, showBackOptions: false };

    const resolved = resolveProfile({ chosenId: input.chosenId, profiles: input.profiles, page: input.page });
    const p = resolved.profile;

    if (p && p.status === "incomplete") {
        return { ...base, view: { kind: "progress", draft: p }, showBackOptions: false };
    }
    if (p && !resolved.matchesPage) {
        return { ...base, selectedId: p.id, view: { kind: "mismatch", profile: p } };
    }
    if (p) {
        return { ...base, selectedId: p.id, view: { kind: "ready", profile: p, recalibration: recalibrationOf(input.profiles, p.id) } };
    }

    if (resolved.missing) {
        const copy = input.copy && input.copy.id === input.chosenId ? input.copy : null;
        if (copy) return { ...base, view: { kind: "elsewhere", copy } };
        return { ...base, view: { kind: "deleted" } };
    }

    // No profile chosen and no default for this paper
    const forPage = options.filter((o) => profileMatchesPage(o, input.page));
    if (forPage.length > 0) return { ...base, view: { kind: "choose" } };

    const draft = pendingDraft(input.profiles, options.length > 0 ? input.page : undefined);
    if (draft) return { ...base, view: { kind: "progress", draft }, showBackOptions: false };

    if (options.length > 0) {
        const papers = [...new Set(options.map((o) => paperKey(o.paper.widthMm, o.paper.heightMm)))];
        if (input.skipped) return { ...base, view: { kind: "unset" } };
        return { ...base, view: { kind: "otherPaper", papers } };
    }
    if (input.skipped) return { ...base, view: { kind: "unset" } };
    return { ...base, view: { kind: "setup" }, showBackOptions: false };
}

/** How many grid positions have their own back offset. */
export function adjustedPositions(offsets: Record<number, { x: number; y: number; rotation: number }>): number {
    return Object.values(offsets).filter((o) => o && (o.x !== 0 || o.y !== 0 || o.rotation !== 0)).length;
}
