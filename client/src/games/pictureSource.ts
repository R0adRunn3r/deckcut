/**
 * The picture source used for a game: the project's choice (also in share links), else this device's last choice for the
 * game, else the game's first source. A source that cannot be reached here is skipped on reading only, so the stored
 * choice applies again once a server or relay is available.
 */
import { useSettingsStore } from "@/store/settings";
import { useUserPreferencesStore } from "@/store/userPreferences";
import type { GameId, SourceId } from "./types";
import { gameModule } from "./registry";
import { projectGameOf, storedPictureSource } from "./legacy";
import { artTabOf, type ArtTab } from "./artTabs";
import { siteReach, useSiteReach } from "./availability";
import { reachOf } from "./shared/reach";

type SettingsForSource = Parameters<typeof storedPictureSource>[0];
type PreferencesForSource = { tcgPreferences?: Record<string, object | undefined> } | null | undefined;

/** `relayAvailable` defaults to the server's availability, because a server can stand in for the relay. */
export function pictureSourceFor(
    game: GameId,
    settings: SettingsForSource,
    preferences: PreferencesForSource,
    serverAvailable: boolean,
    relayAvailable: boolean = serverAvailable,
): SourceId | undefined {
    const sources = gameModule(game).sources;
    const site = { server: serverAvailable, relay: relayAvailable };
    const reachable = (source: (typeof sources)[number]) => reachOf(source, site) === "ok";
    const usable = (id: SourceId | undefined) => {
        const source = sources.find((s) => s.id === id);
        return source && reachable(source) ? source.id : undefined;
    };
    return usable(storedPictureSource(settings, game))
        ?? usable((preferences?.tcgPreferences?.[game] as { pictureSource?: string } | undefined)?.pictureSource)
        ?? (sources.find(reachable) ?? sources[0])?.id;
}

/** Defaults to the project's game; undefined for a game without sources. */
export function pictureSourceOf(game?: GameId): SourceId | undefined {
    const settings = useSettingsStore.getState();
    const { server, relay } = siteReach();
    return pictureSourceFor(game ?? projectGameOf(settings), settings, useUserPreferencesStore.getState().preferences, server, relay);
}

export function usePictureSource(game?: GameId): SourceId | undefined {
    const projectGame = useSettingsStore((s) => projectGameOf(s));
    const map = useSettingsStore((s) => s.pictureSourceByGame);
    const legacy = useSettingsStore((s) => (s as { preferredArtSource?: unknown }).preferredArtSource);
    const preferences = useUserPreferencesStore((s) => s.preferences);
    const { server, relay } = useSiteReach();
    return pictureSourceFor(game ?? projectGame, { pictureSourceByGame: map, preferredArtSource: legacy }, preferences, server, relay);
}

/** Sets it for this project, and as this device's default for projects that choose none. */
export function setPictureSource(game: GameId, source: SourceId): void {
    useSettingsStore.getState().setPictureSource(game, source);
    void useUserPreferencesStore.getState().setTcgPictureSource(game, source);
}

/** The tab of the picture source in use: where the art window and the import pipeline look first. */
export function artTabInUse(game?: GameId): ArtTab {
    const of = game ?? projectGameOf(useSettingsStore.getState());
    return artTabOf(of, pictureSourceOf(of));
}

export function useArtTabInUse(game?: GameId): ArtTab {
    const projectGame = useSettingsStore((s) => projectGameOf(s));
    const of = game ?? projectGame;
    return artTabOf(of, usePictureSource(of));
}
