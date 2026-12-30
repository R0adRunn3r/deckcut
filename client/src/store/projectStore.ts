import { liveQuery } from "dexie";
import { create } from "zustand";
import { db, type Json, type Project } from "../db";
import { DEFAULT_CARDBACK_ID, useSettingsStore, migrateLegacySettings, withoutOldSourcePreference, type Store as SettingsStore, type LegacySettingsState } from "./settings";
import { projectGameOf, projectGameOfCards } from "@/games/legacy";
import { useToastStore } from "./toast";
import { usePdfExportStore } from "./pdfExport";
import { useUndoRedoStore } from "./undoRedo";
import { useUserPreferencesStore } from "./userPreferences";
import { cancelAllProcessing } from "../helpers/cancellationService";
import { replaceMissingBacks } from "../helpers/missingBacks";
import { generateUUID } from "../helpers/uuid";
import type { CardOption } from "../../../shared/types";

interface ProjectState {
    currentProjectId: string | null;
    projects: Project[];
    isLoading: boolean;
    loadingMessage?: string;

    loadProjects: () => Promise<void>;
    /** @param more further fields the project record has from the start */
    createProject: (name: string, more?: Pick<Project, "shareId" | "linkImport">) => Promise<string>;
    switchProject: (id: string) => Promise<void>;
    updateProjectSettings: (settings: Partial<SettingsStore>) => Promise<void>;
    deleteProject: (id: string) => Promise<void>;
    renameProject: (id: string, name: string) => Promise<void>;
}

let settingsSaveTimer: ReturnType<typeof setTimeout> | null = null;

/** `projectId` null: the defaults. `at`: when the settings were read. */
interface SettingsSave {
    projectId: string | null;
    settings: Json;
    /** Names of the settings to write; absent: all */
    changed?: string[];
    at: number;
}

/**
 * The open project's settings as this page last read or wrote them. Only differences from it are
 * written, so changes made in another tab are kept.
 */
let settingsStored: { projectId: string | null; values: Record<string, string | undefined> } | null = null;

/** Records what the database holds for a project that is open or being opened. */
export function noteStoredSettings(projectId: string | null, settings: Json): void {
    settingsStored = { projectId, values: Object.fromEntries(Object.entries(settings ?? {}).map(([name, value]) => [name, JSON.stringify(value)])) };
}

/** Settings that differ from the database, as far as this page knows; undefined when unknown. */
function changedSettings(projectId: string | null, settings: object): string[] | undefined {
    if (!settingsStored || projectId === null || settingsStored.projectId !== projectId) return undefined;
    const { values } = settingsStored;
    return Object.entries(settings).filter(([name, value]) => JSON.stringify(value) !== values[name]).map(([name]) => name);
}

function hasUnsavedSettings(): boolean {
    const changed = changedSettings(useProjectStore.getState().currentProjectId, getPersistableSettings(useSettingsStore.getState()));
    return !changed || changed.length > 0;
}

/**
 * Set when a project is opened as the game its cards show instead of the stored one (games/legacy.ts
 * projectGameOfCards). Opening must not change stored data, so saves keep the stored game until a card
 * or a setting changes; from then on the shown game is stored, since the cards may stop showing it.
 */
let gameReadFromCards: {
    projectId: string;
    stored: string;
    /** Settings as opened, to tell a real change from the save that follows opening */
    opened: string;
    stopWatching: () => void;
} | null = null;

/** Keeps the stored game until something is written to the project. */
function holdGameReadFromCards(projectId: string, stored: string): void {
    releaseGameReadFromCards();

    const written = (card: Partial<CardOption> | undefined) => {
        if (card?.projectId !== projectId || gameReadFromCards?.projectId !== projectId) return;
        releaseGameReadFromCards();
        // In a separate task: the observed write is still in its transaction
        saveSettingsIn(0);
    };
    const onCreating = (_key: unknown, card: CardOption) => written(card);
    const onDeleting = (_key: unknown, card: CardOption) => written(card);
    const onUpdating = (changes: object, _key: unknown, card: CardOption) => {
        // Rebalancing on open changes only `order`, which does not count
        if (Object.keys(changes).some((field) => field !== "order")) written(card);
    };
    db.cards.hook("creating", onCreating);
    db.cards.hook("deleting", onDeleting);
    db.cards.hook("updating", onUpdating);
    gameReadFromCards = {
        projectId,
        stored,
        opened: JSON.stringify(getPersistableSettings(useSettingsStore.getState())),
        stopWatching: () => {
            db.cards.hook("creating").unsubscribe(onCreating);
            db.cards.hook("deleting").unsubscribe(onDeleting);
            db.cards.hook("updating").unsubscribe(onUpdating);
        },
    };
}

function releaseGameReadFromCards(): void {
    gameReadFromCards?.stopWatching();
    gameReadFromCards = null;
}

function currentSettingsSave(): SettingsSave {
    const state = useSettingsStore.getState();
    const projectId = useProjectStore.getState().currentProjectId;
    const settings = getPersistableSettings(state) as unknown as Record<string, Json>;
    if (gameReadFromCards && gameReadFromCards.projectId === projectId) {
        if (JSON.stringify(settings) === gameReadFromCards.opened) settings.activeTcg = gameReadFromCards.stored;
        else releaseGameReadFromCards();
    }
    return { projectId, settings, changed: changedSettings(projectId, settings), at: Date.now() };
}

async function writeSettings(save: SettingsSave): Promise<void> {
    if (save.projectId) {
        const { projectId, settings, changed } = save;
        if (!changed) {
            await db.projects.update(projectId, { settings });
        } else if (changed.length > 0) {
            const ours = Object.fromEntries(Object.entries(settings as Record<string, Json>).filter(([name]) => changed.includes(name)));
            await db.transaction('rw', db.projects, async () => {
                const project = await db.projects.get(projectId);
                if (project) await db.projects.update(projectId, { settings: { ...project.settings as Record<string, Json>, ...ours } });
            });
        }
    } else {
        await db.userPreferences.update('default', { settings: save.settings });
    }
}

/**
 * A page being closed cannot wait for IndexedDB, so each save is first written to localStorage and removed
 * once the database has it. Entries left by a closed page are written on the next start (applySettingsJournal).
 * One entry per project, plus one for the defaults, so tabs on different projects do not overwrite each other.
 */
const SETTINGS_JOURNAL_PREFIX = 'deckcut:settings-not-yet-saved:';

const journalKey = (projectId: string | null) => `${SETTINGS_JOURNAL_PREFIX}${projectId ?? ''}`;

/** Merges the save with an unwritten entry for the same project. Returns the merged save, which is what must be written. */
function writeJournal(save: SettingsSave): SettingsSave {
    const key = journalKey(save.projectId);
    const left = readJournal(key);
    const noted = left ? withChangesOf(left, save) : save;
    try {
        localStorage.setItem(key, JSON.stringify(noted));
    } catch {
        // Storage missing or full: the database write may still succeed
    }
    return noted;
}

/** A save plus the changes of an earlier one that it does not override. */
function withChangesOf(earlier: SettingsSave, save: SettingsSave): SettingsSave {
    // Always later than the earlier save, so that save's write does not clear this entry
    const at = Math.max(save.at, earlier.at + 1);
    const { changed } = save;
    if (!changed) return { ...save, at };
    const values = earlier.settings as Record<string, Json>;
    const more = (earlier.changed ?? Object.keys(values)).filter((name) => name in values && !changed.includes(name));
    return { ...save, at, settings: { ...save.settings as Record<string, Json>, ...Object.fromEntries(more.map((name) => [name, values[name]])) }, changed: [...changed, ...more] };
}

function readJournal(key: string): SettingsSave | null {
    try {
        const save = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<SettingsSave> | null;
        if (save && typeof save === 'object' && save.settings && typeof save.settings === 'object'
            && (save.projectId === null || typeof save.projectId === 'string')
            && journalKey(save.projectId) === key) {
            return { projectId: save.projectId, settings: save.settings, changed: Array.isArray(save.changed) ? save.changed : undefined, at: typeof save.at === 'number' ? save.at : 0 };
        }
    } catch {
        // unreadable: treat as absent
    }
    return null;
}

function removeJournal(key: string): void {
    try {
        localStorage.removeItem(key);
    } catch {
        // Storage is not available
    }
}

/** Removes the entry once the database has `save`. A newer entry stays: its own write is still to come. */
function clearJournalUpTo(save: SettingsSave): void {
    const key = journalKey(save.projectId);
    const noted = readJournal(key);
    if (noted && noted.at <= save.at) removeJournal(key);
}

function journalKeys(): string[] {
    try {
        const keys: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key?.startsWith(SETTINGS_JOURNAL_PREFIX)) keys.push(key);
        }
        return keys;
    } catch {
        return [];
    }
}

async function saveSettingsNow(): Promise<void> {
    const save = currentSettingsSave();
    const noted = writeJournal(save);
    // Before the write, so a change back during it also counts as a change
    noteStoredSettings(save.projectId, save.settings);
    try {
        await writeSettings(noted);
        clearJournalUpTo(noted);
    } catch (e) {
        // The database state is unknown now, so the next save writes everything
        if (settingsStored?.projectId === save.projectId) settingsStored = null;
        console.error('[ProjectStore] Failed to save settings:', e);
    }
}

/** Debounced save. */
function saveSettingsIn(ms: number): void {
    if (settingsSaveTimer) clearTimeout(settingsSaveTimer);
    settingsSaveTimer = setTimeout(() => {
        settingsSaveTimer = null;
        void saveSettingsNow();
    }, ms);
}

/** Writes settings left in the journal by a page closed before it could save. Called before a project is opened. */
export async function applySettingsJournal(): Promise<void> {
    for (const key of journalKeys()) {
        const save = readJournal(key);
        if (!save) {
            removeJournal(key);
            continue;
        }
        try {
            await writeSettings(save);
            clearJournalUpTo(save);
        } catch (e) {
            // The entry stays for the next start, or until a later save replaces it
            console.error('[ProjectStore] Could not apply the settings noted before the page went away:', e);
        }
    }
}

/**
 * Writes a waiting debounced save at once: before the page is hidden or closed, or another project opens.
 * Returns undefined when nothing was waiting.
 */
export function flushPendingSettingsSave(): Promise<void> | undefined {
    if (!settingsSaveTimer) return undefined;
    clearTimeout(settingsSaveTimer);
    settingsSaveTimer = null;
    return saveSettingsNow();
}

let startProject: Promise<unknown> = Promise.resolve();

/** Registers the opening of the startup project; startProjectOpened() waits for `work`. */
export function openingStartProject(work: Promise<void>): void {
    const done = work.catch((e) => console.error('[ProjectStore] Could not open the project the app starts with:', e));
    startProject = Promise.all([startProject, done]);
}

/** Resolves when the startup project is open. A project opened earlier would be replaced by it, possibly in mid-import. */
export async function startProjectOpened(): Promise<void> {
    // Effects of the first render call this before openingStartProject has run
    await Promise.resolve();
    await startProject;
}

/** Shows the settings the open project has in the database, after another tab changed them. */
export function showStoredSettings(settings: Json): void {
    noteStoredSettings(useProjectStore.getState().currentProjectId, settings);
    useSettingsStore.getState().loadProjectSettings(migrateLegacySettings(settings as LegacySettingsState));
}

/** Data fields of the settings store, without the actions */
type SettingsDataKey = {
    [K in keyof SettingsStore]: SettingsStore[K] extends (...args: never[]) => unknown ? never : K
}[keyof SettingsStore];

/** The type getPersistableSettings returns */
type PersistableSettings = Omit<Pick<SettingsStore, SettingsDataKey>, 'hasHydrated'>;

export function getPersistableSettings(state: SettingsStore): PersistableSettings {
    const result: Record<string, unknown> = {};
    for (const key in state) {
        const value = state[key as keyof SettingsStore];
        if (typeof value !== 'function' && key !== 'hasHydrated') {
            result[key] = value;
        }
    }
    return result as PersistableSettings;
}

const beingOpened: string[] = [];

export function isProjectInUse(projectId: string): boolean {
    return useProjectStore.getState().currentProjectId === projectId || beingOpened.includes(projectId);
}

/** Projects deleted by the user in this tab */
const deletedHere = new Set<string>();

let stopWatchingOpenProject = () => { };

/** Another tab can delete the open project or replace it with a new version of its share link: switch to another project then. */
function watchOpenProject(project: Project): void {
    stopWatchingOpenProject();
    const watching = liveQuery(() => db.projects.where('id').equals(project.id).count()).subscribe({
        next: (count) => {
            if (count === 0) void leaveMissingProject(project);
        },
        error: (e) => console.error('[ProjectStore] Could not tell whether the open project is still there:', e),
    });
    stopWatchingOpenProject = () => watching.unsubscribe();
}

/** Serializes the calls, so concurrent callers do not each open a project */
let openingAnother: Promise<unknown> = Promise.resolve();

/**
 * Opens a replacement for a project that is gone (null: for one that could not be opened): the project that
 * now has its share link, else the most recent one, else a new one. Does nothing when another project is already open.
 */
export function openAnotherProject(gone: string | null, shareId?: string): Promise<Project | undefined> {
    const opened = openingAnother.then(() => openInPlaceOf(gone, shareId));
    openingAnother = opened.catch(() => { });
    return opened;
}

async function openInPlaceOf(gone: string | null, shareId?: string): Promise<Project | undefined> {
    const { loadProjects, createProject, switchProject } = useProjectStore.getState();
    // Retried, since the chosen project can disappear too
    for (let attempt = 0; attempt < 5 && useProjectStore.getState().currentProjectId === gone; attempt++) {
        await loadProjects();
        const { projects } = useProjectStore.getState();
        const next = projects.find((project) => shareId && project.shareId === shareId)
            // Skip unfinished link updates
            ?? projects.find((project) => !project.linkImport?.replaces)
            ?? projects[0];
        if (!next && attempt === 0 && gone && !deletedHere.has(gone)) {
            // The tab that deleted the last project creates a new one: wait for it instead of creating a second
            await new Promise((resolve) => setTimeout(resolve, 1000));
            continue;
        }
        await switchProject(next?.id ?? await db.transaction('rw', db.projects, db.userPreferences, async () => (
            (await db.projects.toCollection().first())?.id ?? await createProject("My Project")
        )));
    }
    return db.projects.get(useProjectStore.getState().currentProjectId ?? '');
}

async function leaveMissingProject(missing: Project): Promise<void> {
    const { currentProjectId, projects } = useProjectStore.getState();
    if (currentProjectId !== missing.id) return;
    // The project may have been shared since it was opened
    const shareId = projects.find((project) => project.id === missing.id)?.shareId ?? missing.shareId;
    const opened = await openAnotherProject(missing.id, shareId);
    if (!opened || opened.id === missing.id || deletedHere.has(missing.id)) return;
    // Move cards added here before the deletion was noticed
    await db.cards.where('projectId').equals(missing.id).modify({ projectId: opened.id });
    useToastStore.getState().showInfoToast(shareId && opened.shareId === shareId
        ? `"${missing.name}" was updated in another window. The new version is open now.`
        : `"${missing.name}" was deleted in another window. "${opened.name}" is open now.`);
}

export const useProjectStore = create<ProjectState>((set, get) => ({
    currentProjectId: null,
    projects: [],
    isLoading: false,

    loadProjects: async () => {
        const projects = await db.projects.orderBy('lastOpenedAt').reverse().toArray();
        set({ projects });
    },

    createProject: async (name, more) => {
        const id = generateUUID();

        const userPrefs = await db.userPreferences.get('default');
        // An old single source preference in the defaults would override the source last used on this device
        const defaultSettings = withoutOldSourcePreference((userPrefs?.settings || {}) as Record<string, Json>);

        const project: Project = {
            id,
            name,
            createdAt: Date.now(),
            lastOpenedAt: Date.now(),
            cardCount: 0,
            settings: { defaultCardbackId: DEFAULT_CARDBACK_ID, ...defaultSettings },
            ...more,
        };

        await db.projects.add(project);
        await get().loadProjects();

        // Does not switch: callers decide
        return id;
    },

    switchProject: async (targetProjectId: string) => {
        const { currentProjectId } = get();

        if (currentProjectId === targetProjectId) return;

        set({ isLoading: true, loadingMessage: "Switching project..." });
        beingOpened.push(targetProjectId);

        try {
            // Changes of the last second belong to the project being left. Then what a closed page could not save.
            await flushPendingSettingsSave();
            await applySettingsJournal();

            // Deleted in another tab: leave everything as it is
            if (await db.projects.where('id').equals(targetProjectId).count() === 0) {
                await get().loadProjects();
                throw new Error(`Project ${targetProjectId} not found`);
            }

            // Undo steps must not cross projects
            useUndoRedoStore.getState().clearHistory();

            // Dismisses the outcome of the previous project's export; a running export continues
            usePdfExportStore.getState().dismiss();

            cancelAllProcessing();

            // Null on the initial load, where the cached images may belong to this very project
            if (currentProjectId !== null) {
                await db.images.clear();
            }

            const project = await db.projects.get(targetProjectId);
            if (!project) throw new Error(`Project ${targetProjectId} not found`);

            // The stored game, unless the cards show it was wrongly taken from another project (games/legacy.ts)
            const migratedSettings = migrateLegacySettings(project.settings as LegacySettingsState);
            const storedGame = projectGameOf(migratedSettings);
            const game = projectGameOfCards(storedGame, await db.cards.where('projectId').equals(targetProjectId).toArray());
            // A change made during the awaits above still belongs to the project being left
            void flushPendingSettingsSave();
            useSettingsStore.getState().setHasHydrated(false);
            useSettingsStore.getState().loadProjectSettings(game === storedGame ? migratedSettings : { ...migratedSettings, activeTcg: game });
            noteStoredSettings(targetProjectId, project.settings);
            if (game === storedGame) releaseGameReadFromCards();
            else holdGameReadFromCards(targetProjectId, storedGame);
            useSettingsStore.getState().setHasHydrated(true);
            useUndoRedoStore.getState().clearHistory(); // loading a project is not an undoable "Reset settings"

            set({ currentProjectId: targetProjectId });
            watchOpenProject(project);

            // Before the database write, so a concurrent preference save cannot restore the previous project id
            useUserPreferencesStore.getState().rememberLastProjectId(targetProjectId);

            await db.transaction('rw', db.projects, db.userPreferences, async () => {
                await db.projects.update(targetProjectId, { lastOpenedAt: Date.now() });
                await db.userPreferences.update('default', { lastProjectId: targetProjectId });
            });

            await replaceMissingBacks(targetProjectId);
        } catch (e) {
            console.error('[ProjectStore] Failed to switch project:', e);
        } finally {
            beingOpened.splice(beingOpened.indexOf(targetProjectId), 1);
            set({ isLoading: false, loadingMessage: undefined });
        }
    },

    updateProjectSettings: async (_settings) => {
        saveSettingsIn(1000);
    },

    deleteProject: async (id: string) => {
        set({ isLoading: true, loadingMessage: "Deleting project..." });
        deletedHere.add(id);

        try {
            await db.transaction('rw', db.projects, db.cards, db.images, async () => {
                await db.cards.where('projectId').equals(id).delete();

                await db.projects.delete(id);
            });

            await get().loadProjects();

            if (get().currentProjectId === id) await openAnotherProject(id);

        } catch (e) {
            deletedHere.delete(id);
            console.error('[ProjectStore] Delete failed:', e);
        } finally {
            set({ isLoading: false });
        }
    },

    renameProject: async (id: string, name: string) => {
        await db.projects.update(id, { name });
        await get().loadProjects();
    },

}));

// Opening a project changes the store without unsaved settings: writing them back could overwrite another tab's change
useSettingsStore.subscribe((state) => {
    if (state.hasHydrated && hasUnsavedSettings()) {
        useProjectStore.getState().updateProjectSettings(state);
    }
});

// Saves the last second of changes when the page is closed or hidden
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    window.addEventListener('pagehide', () => { void flushPendingSettingsSave(); });
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') void flushPendingSettingsSave();
    });
}
