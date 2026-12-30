/**
 * Reads projects saved in old shapes. Pure functions, usable in workers; nothing is written, so opening an old project
 * does not change it.
 *
 * Old shapes:
 * - a card has no `game`, and its `source` is "scryfall" for every picture with an address, Pokemon's included;
 * - a picture record has the same wrong `source` as its card;
 * - a project's settings may have no game, and one source preference (`preferredArtSource`) that applies to Magic only.
 */
import type { CardOption } from "../../../shared/types";
import type { GameId, SourceId } from "./types";
import { DEFAULT_GAME, gameIdentity, ownerOfPicture, sourceInfo } from "./descriptions";
import { MTG } from "./mtg/description";
import { OWN } from "./own/description";
import { POKEMON } from "./pokemon/description";

/** Fixed by the share link format: never add a game. */
const EARLY_GAMES: ReadonlySet<GameId> = new Set([OWN, MTG, POKEMON]);

/**
 * Whether share links leave the game's name out where the card's picture already tells it. They always name other games,
 * on each card and in the settings, because a version of the app that does not know the game would take its cards for
 * Magic's. The page also lists the card types of early games without their module declaring it.
 */
export function isEarlyGame(game: GameId): boolean {
    return EARLY_GAMES.has(game);
}

/** The game of a project, from its settings; the default game when none is stored. An unknown id is returned as it is. */
export function projectGameOf(settings: { activeTcg?: unknown } | null | undefined): GameId {
    const stored = settings?.activeTcg;
    return typeof stored === "string" && stored.length > 0 ? stored : DEFAULT_GAME;
}

type CardForGame = Pick<CardOption, "game" | "imageId" | "isUserUpload" | "linkedFrontId">;

/**
 * Corrects a stored game that is wrong: old versions could save a project with the game of the project opened before it.
 *
 * The cards override the stored game only when all that tell a game tell the same other one, and at least one of them
 * was saved without a `game` (cards that name theirs were made after the bug). Stored games without a catalogue are never
 * wrong, because the bug predates them.
 */
export function projectGameOfCards(stored: GameId, cards: Iterable<Pick<CardOption, "game" | "imageId" | "isUserUpload">>): GameId {
    if (gameIdentity(stored).kind !== "catalogue") return stored;
    let shown: GameId | undefined;
    let savedWithoutGame = false;
    for (const card of cards) {
        const game = card.game || (card.isUserUpload ? undefined : ownerOfPicture(card.imageId)?.game);
        if (!game) continue;
        if (game === stored || (shown !== undefined && shown !== game)) return stored;
        shown = game;
        savedWithoutGame ||= !card.game;
    }
    return shown !== undefined && savedWithoutGame ? shown : stored;
}

/**
 * The game of a card: the one it names; for a linked back, its front's; else the one its picture belongs to; else the
 * project's (uploads, card backs, failed lookups).
 *
 * @param front the card's front, when the card is a linked back and the caller has it
 */
export function gameOfCard(card: CardForGame, projectGame: GameId, front?: CardForGame): GameId {
    if (card.game) return card.game;
    if (card.linkedFrontId && front) return gameOfCard(front, projectGame);
    if (!card.isUserUpload) {
        const owner = ownerOfPicture(card.imageId);
        if (owner) return owner.game;
    }
    return projectGame;
}

/** The project's game, then the games of its cards. Linked backs are skipped: they follow their fronts. */
export function gamesInProject(projectGame: GameId, cards: Iterable<CardForGame>): GameId[] {
    const games = new Set<GameId>([projectGame]);
    for (const card of cards) {
        if (!card.linkedFrontId) games.add(gameOfCard(card, projectGame));
    }
    return [...games];
}

/**
 * The real source of a card's picture. For a picture of a game's source its address is trusted over the card's `source`,
 * which old versions could store wrong. Uploads and card backs are what the card says.
 */
export function sourceOfCard(card: Pick<CardOption, "game" | "source" | "imageId" | "isUserUpload">): string | undefined {
    if (card.isUserUpload || (card.game && card.source && !sourceInfo(card.source))) return card.source;
    return ownerOfPicture(card.imageId)?.source ?? card.source;
}

/** The fields to write on a card so that it names its game and the real source of its picture. */
export function explicitGameOf(
    card: CardForGame & Pick<CardOption, "source">,
    projectGame: GameId,
    front?: CardForGame,
): Pick<CardOption, "game" | "source"> {
    return { game: gameOfCard(card, projectGame, front), source: sourceOfCard(card) };
}

/** The counterpart of sourceOfCard for a picture record. */
export function sourceOfImage(image: { id?: string; sourceUrl?: string; source?: string } | null | undefined): string | undefined {
    if (!image) return undefined;
    if (image.source && !sourceInfo(image.source)) return image.source;
    return ownerOfPicture(image.sourceUrl ?? image.id)?.source ?? image.source;
}

/** The picture source a project's settings choose for a game. The old `preferredArtSource` counts for Magic when the map has no entry. */
export function storedPictureSource(
    settings: { pictureSourceByGame?: unknown; preferredArtSource?: unknown } | null | undefined,
    game: GameId,
): SourceId | undefined {
    const map = settings?.pictureSourceByGame;
    if (map && typeof map === "object") {
        const chosen = (map as Record<string, unknown>)[game];
        if (typeof chosen === "string" && chosen) return chosen;
    }
    if (game === MTG && typeof settings?.preferredArtSource === "string" && settings.preferredArtSource) {
        return settings.preferredArtSource;
    }
    return undefined;
}


