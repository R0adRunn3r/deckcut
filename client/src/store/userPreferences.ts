import { create } from 'zustand';
import { db, type UserPreferences } from '../db';
import { useSettingsStore, usualPageSettings, withoutOldSourcePreference } from './settings';

interface UserPreferencesState {
    preferences: UserPreferences | null;
    isLoading: boolean;

    load: () => Promise<void>;
    /**
     * Call after another store writes lastProjectId to the database: preference saves write the whole
     * record and would otherwise restore the old id.
     */
    rememberLastProjectId: (projectId: string) => void;
    saveCurrentAsDefaults: () => Promise<void>;
    resetToBuiltIn: () => Promise<void>;
    toggleFavoriteMpcSource: (source: string) => Promise<void>;
    toggleFavoriteMpcTag: (tag: string) => Promise<void>;
    setFavoriteMpcDpi: (dpi: number | null) => Promise<void>;
    setFavoriteMpcSort: (sort: 'name' | 'dpi' | 'source' | null) => Promise<void>;
    setFavoriteMpcGroupBySource: (enabled: boolean) => Promise<void>;

    toggleFavoriteTcgSet: (tcg: string, set: string) => Promise<void>;
    setFavoriteTcgSort: (tcg: string, sort: 'name' | 'released' | null) => Promise<void>;
    setFavoriteTcgGroupBySet: (tcg: string, enabled: boolean) => Promise<void>;
    setFavoriteTcgSearchMode: (tcg: string, mode: 'cards' | 'prints' | null) => Promise<void>;
    /** The default for projects that choose no source */
    setTcgPictureSource: (tcg: string, source: string) => Promise<void>;

    setUploadLibrarySort: (sort: 'name' | 'date' | 'type' | null) => Promise<void>;
    setUploadLibrarySortDirection: (dir: 'asc' | 'desc') => Promise<void>;
    setFavoriteUploadLibraryGroupByType: (enabled: boolean) => Promise<void>;

    setFavoriteCardbackOrigins: (origins: string[]) => Promise<void>;
    toggleFavoriteCardbackOrigin: (origin: string) => Promise<void>;
    setFavoriteCardbackSources: (sources: string[]) => Promise<void>;
    toggleFavoriteCardbackSource: (source: string) => Promise<void>;
    setFavoriteCardbackSort: (sort: 'name' | 'source' | 'origin' | 'dpi' | null) => Promise<void>;
    setFavoriteCardbackGroupBy: (enabled: boolean) => Promise<void>;

    setSettingsPanelState: (state: { order: string[], collapsed: Record<string, boolean> }) => Promise<void>;
    setSettingsPanelWidth: (width: number) => Promise<void>;
    setIsSettingsPanelCollapsed: (collapsed: boolean) => Promise<void>;
    setIsUploadPanelCollapsed: (collapsed: boolean) => Promise<void>;
    setUploadPanelWidth: (width: number) => Promise<void>;
    setCardEditorSectionCollapsed: (collapsed: Record<string, boolean>) => Promise<void>;
    setCardEditorSectionOrder: (order: string[]) => Promise<void>;
    setFilterSectionCollapsed: (collapsed: Record<string, boolean>) => Promise<void>;
    /** Removes the panel's "New" mark */
    markTwoSidedPanelSeen: () => Promise<void>;
    /** "Print without setting up": the panel shows the back options instead of the setup card */
    setTwoSidedSetupSkipped: (skipped: boolean) => Promise<void>;
}

export const DEFAULT_SETTINGS_PANEL_ORDER = ['projects', 'layout', 'bleed', 'card', 'guides', 'darken', 'filterSort', 'twoSided', 'export', 'application'];

/** Adds Two-Sided Printing, right above Export, to a stored order that lacks it. */
export function withNewPanels(order: string[]): string[] {
    if (order.includes('twoSided')) return order;
    const next = [...order];
    const at = next.indexOf('export');
    if (at !== -1) next.splice(at, 0, 'twoSided');
    else {
        const app = next.indexOf('application');
        next.splice(app === -1 ? next.length : app, 0, 'twoSided');
    }
    return next;
}
type PrefsGetter = () => UserPreferencesState;
type PrefsSetter = (state: Partial<UserPreferencesState>) => void;
type ArrayPreferenceKey = Exclude<{
    [K in keyof UserPreferences]: UserPreferences[K] extends string[] | undefined ? K : never;
}[keyof UserPreferences], undefined>;

export function getTcgPrefs(prefs: UserPreferences | null, tcgId: string) {
    return prefs?.tcgPreferences?.[tcgId] ?? {};
}

async function updatePreference<K extends keyof UserPreferences>(
    key: K, value: UserPreferences[K], get: PrefsGetter, set: PrefsSetter,
) {
    const prefs = get().preferences;
    if (!prefs) return;
    const newPrefs = { ...prefs, [key]: value };
    await db.userPreferences.put(newPrefs);
    set({ preferences: newPrefs });
}

async function toggleArrayPreference(
    key: ArrayPreferenceKey, item: string, get: PrefsGetter, set: PrefsSetter,
) {
    const prefs = get().preferences;
    if (!prefs) return;
    const current = (prefs[key] as string[] | undefined) || [];
    const updated = current.includes(item)
        ? current.filter(s => s !== item)
        : [...current, item];
    const newPrefs = { ...prefs, [key]: updated };
    await db.userPreferences.put(newPrefs);
    set({ preferences: newPrefs });
}

export const useUserPreferencesStore = create<UserPreferencesState>((set, get) => ({
    preferences: null,
    isLoading: false,

    load: async () => {
        set({ isLoading: true });
        try {
            // One readwrite transaction: StrictMode runs load() twice at once, and a separate get + add would race on the insert
            const prefs = await db.transaction('rw', db.userPreferences, db.projects, async () => {
                const existing = await db.userPreferences.get('default');
                if (existing) return existing;

                const builtInDefaults = useSettingsStore.getState();
                // Drops the functions
                const settingsData = JSON.parse(JSON.stringify(builtInDefaults));
                // New browser: the usual paper of the user's region
                if (await db.projects.count() === 0) Object.assign(settingsData, usualPageSettings());

                const created: UserPreferences = {
                    id: 'default',
                    settings: settingsData,
                    favoriteCardbacks: [],
                    favoriteMpcSources: [],
                    favoriteMpcTags: [],
                    favoriteMpcDpi: null,
                    favoriteMpcSort: null,
                    favoriteScryfallSets: [],
                    favoriteScryfallSort: null,
                    favoriteCardbackOrigins: [],
                    favoriteCardbackSources: [],
                    tcgPreferences: {
                        mtg: { favoriteSets: [], favoriteSort: null, favoriteGroupBySet: false, favoriteSearchMode: null },
                        pokemon: { favoriteSets: [], favoriteSort: null, favoriteGroupBySet: false }
                    }
                };
                await db.userPreferences.add(created);
                return created;
            });

            if (!prefs.tcgPreferences) {
                prefs.tcgPreferences = {};
                // Legacy flat fields
                prefs.tcgPreferences['mtg'] = {
                    favoriteSets: prefs.favoriteScryfallSets ?? [],
                    favoriteSort: prefs.favoriteScryfallSort ?? null,
                    favoriteGroupBySet: prefs.favoriteScryfallGroupBySet ?? false,
                    favoriteSearchMode: prefs.favoriteScryfallSearchMode ?? null,
                };
                prefs.tcgPreferences['pokemon'] = {
                    favoriteSets: prefs.favoritePokemonSets ?? [],
                    favoriteSort: prefs.favoritePokemonSort ?? null,
                    favoriteGroupBySet: prefs.favoritePokemonGroupBySet ?? false,
                };
            }
            if (!prefs.favoriteMpcSources) prefs.favoriteMpcSources = [];
            if (!prefs.favoriteMpcTags) prefs.favoriteMpcTags = [];
            if (!prefs.favoriteCardbackOrigins) prefs.favoriteCardbackOrigins = [];
            if (!prefs.favoriteCardbackSources) prefs.favoriteCardbackSources = [];

            /* eslint-disable @typescript-eslint/no-explicit-any */
            if ((prefs as any).customUploadSort) {
                (prefs as any).uploadLibrarySort = (prefs as any).customUploadSort;
                delete (prefs as any).customUploadSort;
            }
            if ((prefs as any).favoriteCustomGroupByType !== undefined) {
                (prefs as any).favoriteUploadLibraryGroupByType = (prefs as any).favoriteCustomGroupByType;
                delete (prefs as any).favoriteCustomGroupByType;
            }
            /* eslint-enable @typescript-eslint/no-explicit-any */

            const defaultOrder = DEFAULT_SETTINGS_PANEL_ORDER;

            if (!prefs.settingsPanelState) {
                prefs.settingsPanelState = {
                    order: defaultOrder,
                    collapsed: {}
                };
            } else {
                if (!prefs.settingsPanelState.collapsed) {
                    prefs.settingsPanelState.collapsed = {};
                }
                // Orders saved by older versions hold display names ("Application") instead of ids
                const validIds = new Set(defaultOrder);
                const hasInvalidIds = prefs.settingsPanelState.order.some(id => !validIds.has(id));

                if (hasInvalidIds) {
                    const newOrder: string[] = [];
                    const seen = new Set<string>();

                    const safeAdd = (id: string) => {
                        if (validIds.has(id) && !seen.has(id)) {
                            newOrder.push(id);
                            seen.add(id);
                        }
                    };

                    for (const oldId of prefs.settingsPanelState.order) {
                        if (validIds.has(oldId)) {
                            safeAdd(oldId);
                        } else {
                            if (oldId === 'Application') safeAdd('application');
                            if (oldId === 'Layout') safeAdd('layout');
                            if (oldId === 'Bleed & Guides') { safeAdd('bleed'); safeAdd('guides'); }
                            if (oldId === 'Card Backs' || oldId === 'Card') safeAdd('card');
                            if (oldId === 'Export') safeAdd('export');
                        }
                    }

                    for (const defId of defaultOrder) {
                        safeAdd(defId);
                    }

                    const projectsIndex = newOrder.indexOf('projects');
                    if (projectsIndex > -1) {
                        newOrder.splice(projectsIndex, 1);
                        newOrder.unshift('projects');
                    }

                    const appIndex = newOrder.indexOf('application');
                    if (appIndex > -1) {
                        newOrder.splice(appIndex, 1);
                        newOrder.push('application');
                    }

                    prefs.settingsPanelState.order = newOrder;
                }
                prefs.settingsPanelState.order = withNewPanels(prefs.settingsPanelState.order);
            }

            if (prefs.settingsPanelWidth === undefined) prefs.settingsPanelWidth = 320;
            if (prefs.isSettingsPanelCollapsed === undefined) prefs.isSettingsPanelCollapsed = false;
            if (prefs.isUploadPanelCollapsed === undefined) prefs.isUploadPanelCollapsed = false;
            if (prefs.uploadPanelWidth === undefined) prefs.uploadPanelWidth = 320;
            // Must match the SECTION_CONFIG keys in CardEditorModal
            const defaultEditorSectionOrder = ['basic', 'enhance', 'darkPixels', 'holographic', 'colorReplace', 'gamma', 'colorEffects', 'borderEffects'];
            if (!prefs.cardEditorSectionCollapsed) prefs.cardEditorSectionCollapsed = {};
            // Older versions stored display names
            if (!prefs.cardEditorSectionOrder || prefs.cardEditorSectionOrder.some(id => !defaultEditorSectionOrder.includes(id))) {
                prefs.cardEditorSectionOrder = defaultEditorSectionOrder;
            }
            if (!prefs.filterSectionCollapsed) prefs.filterSectionCollapsed = { "Source": false, "Quality": false };

            set({ preferences: prefs });
        } catch (error) {
            console.error('Failed to load user preferences:', error);
        } finally {
            set({ isLoading: false });
        }
    },

    rememberLastProjectId: (projectId: string) => {
        const prefs = get().preferences;
        if (!prefs || prefs.lastProjectId === projectId) return;
        set({ preferences: { ...prefs, lastProjectId: projectId } });
    },

    saveCurrentAsDefaults: async () => {
        const currentSettings = useSettingsStore.getState();
        // Left out of the defaults: the printer profile, since new projects use the default one for their paper, and the
        // picture sources, which would override the ones last used on this device (tcgPreferences) in every new project
        const { hasHydrated: _hasHydrated, twoSidedProfileId: _profileId, twoSidedProfileCopy: _profileCopy, pictureSourceByGame: _sources, ...settingsToSave } = currentSettings;
        const cleanSettings = JSON.parse(JSON.stringify(withoutOldSourcePreference(settingsToSave)));

        const currentPrefs = get().preferences;

        const newPrefs: UserPreferences = {
            ...(currentPrefs || {}),
            id: 'default',
            settings: cleanSettings,
            favoriteCardbacks: currentPrefs?.favoriteCardbacks || [],
            favoriteMpcSources: currentPrefs?.favoriteMpcSources || [],
            favoriteMpcTags: currentPrefs?.favoriteMpcTags || [],
            favoriteMpcDpi: currentPrefs?.favoriteMpcDpi ?? null,
            favoriteMpcSort: currentPrefs?.favoriteMpcSort ?? null,
            favoriteScryfallSets: currentPrefs?.favoriteScryfallSets || [],
            favoriteScryfallSort: currentPrefs?.favoriteScryfallSort ?? null,
            uploadLibrarySort: currentPrefs?.uploadLibrarySort ?? null,
            uploadLibrarySortDirection: currentPrefs?.uploadLibrarySortDirection,
            favoriteUploadLibraryGroupByType: currentPrefs?.favoriteUploadLibraryGroupByType ?? false,
            favoriteCardbackOrigins: currentPrefs?.favoriteCardbackOrigins || [],
            favoriteCardbackSources: currentPrefs?.favoriteCardbackSources || [],
            favoriteCardbackSort: currentPrefs?.favoriteCardbackSort ?? null,
            favoriteCardbackGroupBy: currentPrefs?.favoriteCardbackGroupBy ?? false,
            tcgPreferences: currentPrefs?.tcgPreferences ?? {},
        };

        await db.userPreferences.put(newPrefs);
        set({ preferences: newPrefs });
    },

    resetToBuiltIn: async () => {
        useSettingsStore.getState().resetSettings();

        await get().saveCurrentAsDefaults();
    },

    toggleFavoriteMpcSource: async (source: string) => toggleArrayPreference('favoriteMpcSources', source, get, set),
    toggleFavoriteMpcTag: async (tag: string) => toggleArrayPreference('favoriteMpcTags', tag, get, set),
    setFavoriteMpcDpi: async (dpi: number | null) => updatePreference('favoriteMpcDpi', dpi, get, set),
    setFavoriteMpcSort: async (sort: 'name' | 'dpi' | 'source' | null) => updatePreference('favoriteMpcSort', sort, get, set),
    setSettingsPanelState: async (state: { order: string[], collapsed: Record<string, boolean> }) => updatePreference('settingsPanelState', state, get, set),
    setSettingsPanelWidth: async (width: number) => updatePreference('settingsPanelWidth', width, get, set),
    setIsSettingsPanelCollapsed: async (collapsed: boolean) => updatePreference('isSettingsPanelCollapsed', collapsed, get, set),
    setIsUploadPanelCollapsed: async (collapsed: boolean) => updatePreference('isUploadPanelCollapsed', collapsed, get, set),
    setUploadPanelWidth: async (width: number) => updatePreference('uploadPanelWidth', width, get, set),
    setCardEditorSectionCollapsed: async (collapsed: Record<string, boolean>) => updatePreference('cardEditorSectionCollapsed', collapsed, get, set),
    setCardEditorSectionOrder: async (order: string[]) => updatePreference('cardEditorSectionOrder', order, get, set),
    setFilterSectionCollapsed: async (collapsed: Record<string, boolean>) => updatePreference('filterSectionCollapsed', collapsed, get, set),
    markTwoSidedPanelSeen: async () => {
        if (get().preferences?.twoSidedPanelSeen) return;
        await updatePreference('twoSidedPanelSeen', true, get, set);
    },
    setTwoSidedSetupSkipped: async (skipped: boolean) => updatePreference('twoSidedSetupSkipped', skipped, get, set),

    toggleFavoriteTcgSet: async (tcg: string, setKey: string) => {
        const prefs = get().preferences;
        if (!prefs) return;
        const currentTcgPrefs = getTcgPrefs(prefs, tcg);
        const currentSets = currentTcgPrefs.favoriteSets || [];
        const updated = currentSets.includes(setKey)
            ? currentSets.filter(s => s !== setKey)
            : [...currentSets, setKey];

        const newPrefs: UserPreferences = {
            ...prefs,
            tcgPreferences: {
                ...(prefs.tcgPreferences || {}),
                [tcg]: { ...currentTcgPrefs, favoriteSets: updated }
            }
        };

        if (tcg === 'mtg') newPrefs.favoriteScryfallSets = updated;
        if (tcg === 'pokemon') newPrefs.favoritePokemonSets = updated;
        await db.userPreferences.put(newPrefs);
        set({ preferences: newPrefs });
    },
    setFavoriteTcgSort: async (tcg: string, sort: 'name' | 'released' | null) => {
        const prefs = get().preferences;
        if (!prefs) return;
        const currentTcgPrefs = getTcgPrefs(prefs, tcg);
        const newPrefs: UserPreferences = {
            ...prefs,
            tcgPreferences: {
                ...(prefs.tcgPreferences || {}),
                [tcg]: { ...currentTcgPrefs, favoriteSort: sort }
            }
        };

        if (tcg === 'mtg') newPrefs.favoriteScryfallSort = sort;
        if (tcg === 'pokemon') newPrefs.favoritePokemonSort = sort;
        await db.userPreferences.put(newPrefs);
        set({ preferences: newPrefs });
    },
    setFavoriteTcgGroupBySet: async (tcg: string, enabled: boolean) => {
        const prefs = get().preferences;
        if (!prefs) return;
        const currentTcgPrefs = getTcgPrefs(prefs, tcg);
        const newPrefs: UserPreferences = {
            ...prefs,
            tcgPreferences: {
                ...(prefs.tcgPreferences || {}),
                [tcg]: { ...currentTcgPrefs, favoriteGroupBySet: enabled }
            }
        };

        if (tcg === 'mtg') newPrefs.favoriteScryfallGroupBySet = enabled;
        if (tcg === 'pokemon') newPrefs.favoritePokemonGroupBySet = enabled;
        await db.userPreferences.put(newPrefs);
        set({ preferences: newPrefs });
    },
    setFavoriteTcgSearchMode: async (tcg: string, mode: 'cards' | 'prints' | null) => {
        const prefs = get().preferences;
        if (!prefs) return;
        const currentTcgPrefs = getTcgPrefs(prefs, tcg);
        const newPrefs: UserPreferences = {
            ...prefs,
            tcgPreferences: {
                ...(prefs.tcgPreferences || {}),
                [tcg]: { ...currentTcgPrefs, favoriteSearchMode: mode }
            }
        };

        if (tcg === 'mtg') newPrefs.favoriteScryfallSearchMode = mode;
        await db.userPreferences.put(newPrefs);
        set({ preferences: newPrefs });
    },

    setTcgPictureSource: async (tcg: string, source: string) => {
        const prefs = get().preferences;
        if (!prefs) return;
        const current = getTcgPrefs(prefs, tcg);
        if (current.pictureSource === source) return;
        const newPrefs: UserPreferences = {
            ...prefs,
            tcgPreferences: {
                ...(prefs.tcgPreferences || {}),
                [tcg]: { ...current, pictureSource: source }
            }
        };
        await db.userPreferences.put(newPrefs);
        set({ preferences: newPrefs });
    },


    setFavoriteMpcGroupBySource: async (enabled: boolean) => updatePreference('favoriteMpcGroupBySource', enabled, get, set),
    setUploadLibrarySort: async (sort: 'name' | 'date' | 'type' | null) => updatePreference('uploadLibrarySort', sort, get, set),
    setUploadLibrarySortDirection: async (dir: 'asc' | 'desc') => updatePreference('uploadLibrarySortDirection', dir, get, set),
    setFavoriteUploadLibraryGroupByType: async (enabled: boolean) => updatePreference('favoriteUploadLibraryGroupByType', enabled, get, set),
    setFavoriteCardbackOrigins: async (origins: string[]) => updatePreference('favoriteCardbackOrigins', origins, get, set),
    toggleFavoriteCardbackOrigin: async (origin: string) => toggleArrayPreference('favoriteCardbackOrigins', origin, get, set),
    setFavoriteCardbackSources: async (sources: string[]) => updatePreference('favoriteCardbackSources', sources, get, set),
    toggleFavoriteCardbackSource: async (source: string) => toggleArrayPreference('favoriteCardbackSources', source, get, set),
    setFavoriteCardbackSort: async (sort: 'name' | 'source' | 'origin' | 'dpi' | null) => updatePreference('favoriteCardbackSort', sort, get, set),
    setFavoriteCardbackGroupBy: async (enabled: boolean) => updatePreference('favoriteCardbackGroupBy', enabled, get, set),
}));
