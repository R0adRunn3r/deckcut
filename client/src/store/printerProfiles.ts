/** Printer profiles of this device: an in-memory list, written through to the `printerProfiles` table. */
import { create } from "zustand";
import { db } from "@/db";
import {
    createDraftProfile, findImportClash, finishSetup, newProfileId, paperKey, parseProfileFile, profileFileName,
    serializeProfile, uniqueProfileName, type DraftInit, type ProfileFileError,
} from "@/helpers/duplex/profile";
import type { PrinterProfile } from "@/helpers/duplex/types";
import { triggerDownload } from "@/helpers/pdf/pdfOutput";

export type ImportChoice = "keep-both" | "replace";

export type ImportResult =
    | { status: "added"; profile: PrinterProfile }
    /** Took the place of an existing profile and its id, so projects still find it */
    | { status: "replaced"; profile: PrinterProfile }
    /** A profile with that name or id exists: import again with a choice */
    | { status: "clash"; existing: PrinterProfile; incoming: PrinterProfile }
    | { status: "error"; error: ProfileFileError };

interface PrinterProfilesState {
    profiles: PrinterProfile[];
    loaded: boolean;

    /** Always reads the table; see ensureLoaded. */
    load: () => Promise<void>;
    /** Loads once. */
    ensureLoaded: () => Promise<void>;
    get: (id: string | null | undefined) => PrinterProfile | undefined;

    /** Starts a setup: a new profile with status "incomplete". */
    createDraft: (init: DraftInit) => Promise<PrinterProfile>;
    save: (profile: PrinterProfile) => Promise<PrinterProfile>;
    /** Changes a profile with a function such as withReadings (helpers/duplex/profile.ts). */
    update: (id: string, change: (p: PrinterProfile) => PrinterProfile) => Promise<PrinterProfile | null>;
    /** Remembers the wizard's step, and answers to restore when it resumes. */
    setStep: (id: string, step: number, answers?: Record<string, unknown>) => Promise<PrinterProfile | null>;
    /** Finishes a setup under a name. A recalibration draft replaces its profile and keeps that id, so projects follow. */
    finishDraft: (id: string, name: string, opts?: { defaultForPaper?: boolean }) => Promise<PrinterProfile | null>;
    rename: (id: string, name: string) => Promise<PrinterProfile | null>;
    /** Projects using the profile print without correction. */
    remove: (id: string) => Promise<void>;
    /** Makes a profile the only default for a paper key (see paperKey); null clears the profile's defaults. */
    setDefaultFor: (id: string, key: string | null) => Promise<void>;

    profileFile: (id: string) => { fileName: string; text: string } | null;
    /** Downloads `name.deckcut-printer.json`. */
    exportToFile: (id: string) => { fileName: string } | null;
    /** Without a choice, a clash is returned instead of resolved. */
    importText: (text: string, choice?: ImportChoice) => Promise<ImportResult>;
    importFile: (file: Blob, choice?: ImportChoice) => Promise<ImportResult>;
}

const byCreation = (a: PrinterProfile, b: PrinterProfile) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

let loading: Promise<void> | null = null;

/** FileReader fallback where Blob.text is missing. */
function readText(file: Blob): Promise<string> {
    if (typeof file.text === "function") return file.text();
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(file);
    });
}

export const usePrinterProfilesStore = create<PrinterProfilesState>((set, get) => {
    const put = async (profile: PrinterProfile): Promise<PrinterProfile> => {
        await db.printerProfiles.put(profile);
        set((s) => ({ profiles: [...s.profiles.filter((p) => p.id !== profile.id), profile].sort(byCreation) }));
        return profile;
    };

    return {
        profiles: [],
        loaded: false,

        load: async () => {
            const profiles = await db.printerProfiles.toArray();
            set({ profiles: profiles.sort(byCreation), loaded: true });
        },

        ensureLoaded: async () => {
            if (get().loaded) return;
            if (!loading) loading = get().load().finally(() => { loading = null; });
            await loading;
        },

        get: (id) => (id ? get().profiles.find((p) => p.id === id) : undefined),

        createDraft: async (init) => put(createDraftProfile(init)),

        save: async (profile) => put({ ...profile, updatedAt: new Date().toISOString() }),

        update: async (id, change) => {
            await get().ensureLoaded();
            const current = get().get(id);
            if (!current) return null;
            return put(change(current));
        },

        setStep: async (id, step, answers) => get().update(id, (p) => ({
            ...p,
            setup: { ...(p.setup ?? { step }), step, ...(answers ? { answers } : {}) },
            updatedAt: new Date().toISOString(),
        })),

        finishDraft: async (id, name, opts = {}) => {
            await get().ensureLoaded();
            const draft = get().get(id);
            if (!draft) return null;
            const replaces = draft.setup?.replaces ? get().get(draft.setup.replaces) : undefined;
            let done = finishSetup(draft, name);
            if (replaces) {
                done = { ...done, id: replaces.id, createdAt: replaces.createdAt, defaultFor: replaces.defaultFor };
                await db.printerProfiles.delete(draft.id);
                set((s) => ({ profiles: s.profiles.filter((p) => p.id !== draft.id) }));
            }
            const saved = await put(done);
            if (opts.defaultForPaper) await get().setDefaultFor(saved.id, paperKey(saved.paper.widthMm, saved.paper.heightMm));
            return get().get(saved.id) ?? saved;
        },

        rename: async (id, name) => get().update(id, (p) => ({ ...p, name: name.trim() || p.name, updatedAt: new Date().toISOString() })),

        remove: async (id) => {
            await db.printerProfiles.delete(id);
            set((s) => ({ profiles: s.profiles.filter((p) => p.id !== id) }));
        },

        setDefaultFor: async (id, key) => {
            await get().ensureLoaded();
            const now = new Date().toISOString();
            const changed: PrinterProfile[] = [];
            for (const p of get().profiles) {
                let defaultFor = p.defaultFor;
                if (p.id === id) defaultFor = key === null ? [] : [...new Set([...p.defaultFor, key])];
                else if (key !== null && p.defaultFor.includes(key)) defaultFor = p.defaultFor.filter((k) => k !== key);
                if (defaultFor !== p.defaultFor) changed.push({ ...p, defaultFor, updatedAt: now });
            }
            if (changed.length === 0) return;
            await db.printerProfiles.bulkPut(changed);
            const byId = new Map(changed.map((p) => [p.id, p]));
            set((s) => ({ profiles: s.profiles.map((p) => byId.get(p.id) ?? p) }));
        },

        profileFile: (id) => {
            const p = get().get(id);
            return p ? { fileName: profileFileName(p), text: serializeProfile(p) } : null;
        },

        exportToFile: (id) => {
            const file = get().profileFile(id);
            if (!file) return null;
            triggerDownload(new Blob([file.text], { type: "application/json" }), file.fileName);
            return { fileName: file.fileName };
        },

        importText: async (text, choice) => {
            await get().ensureLoaded();
            const parsed = parseProfileFile(text);
            if (!parsed.ok) return { status: "error", error: parsed.error };
            const incoming = parsed.profile;
            const existing = get().profiles;
            // An imported profile only becomes the default for papers that have none
            const claimed = new Set(existing.flatMap((p) => p.defaultFor));
            const fresh: PrinterProfile = { ...incoming, defaultFor: incoming.defaultFor.filter((k) => !claimed.has(k)), updatedAt: new Date().toISOString() };
            const clash = findImportClash(existing, incoming);
            if (!clash) return { status: "added", profile: await put(fresh) };
            if (!choice) return { status: "clash", existing: clash, incoming };
            if (choice === "replace") {
                const replaced = { ...fresh, id: clash.id, defaultFor: clash.defaultFor, createdAt: clash.createdAt };
                return { status: "replaced", profile: await put(replaced) };
            }
            const kept: PrinterProfile = {
                ...fresh,
                id: existing.some((p) => p.id === incoming.id) ? newProfileId() : incoming.id,
                name: uniqueProfileName(existing, incoming.name),
            };
            return { status: "added", profile: await put(kept) };
        },

        importFile: async (file, choice) => get().importText(await readText(file), choice),
    };
});
