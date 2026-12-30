/** Stricter than Json. */
export type SettingValue =
    | string
    | number
    | boolean
    | string[]
    | number[]
    | Record<string, boolean>
    | Record<string, string>;

export interface TypedSetting<K extends string, V extends SettingValue> {
    id: K;
    value: V;
}

export type KnownSettings = {
    sortBy: string;
    sortOrder: 'asc' | 'desc';
    preferredArtSource: 'scryfall' | 'mpc';
    globalLanguage: string;
    autoImportTokens: boolean;
    filterManaCost: number[];
    filterColors: string[];
    filterTypes: string[];
    filterCategories: string[];
    filterMatchType: 'any' | 'all';
    favoriteMpcSources: string[];
    favoriteMpcTags: string[];
    minMpcDpi: number;
};
