/**
 * Maps picture sources to the two tab ids of the art window and the import pipeline. The ids are historical and apply to
 * every game: "scryfall" is the game's own catalogue, "mpc" a second source with its own search.
 */
import type { GameId, SourceId } from "./types";
import { gameModule } from "./registry";

export type ArtTab = "scryfall" | "mpc";

export const CATALOGUE_TAB: ArtTab = "scryfall";
export const SECOND_TAB: ArtTab = "mpc";

/** The game's first source is the catalogue's tab, any other the second. */
export function artTabOf(game: GameId, source: SourceId | undefined): ArtTab {
    const sources = gameModule(game).sources;
    return source !== undefined && sources.length > 1 && sources[0].id !== source && sources.some((s) => s.id === source)
        ? "mpc"
        : "scryfall";
}

export function hasSecondArtTab(game: GameId): boolean {
    return gameModule(game).sources.length > 1;
}
