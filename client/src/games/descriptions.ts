/**
 * Every game as plain data: no request, no store, so workers can use it. The modules are in registry.ts; a game must be
 * listed in both, in the same order.
 */
import type { GameId, GameIdentity, PictureGroup, PictureSourceInfo, RelayRule, SourceId } from "./types";
import { ownIdentity } from "./own/description";
import { alteredIdentity } from "./altered/description";
import { fabIdentity } from "./fab/description";
import { lorcanaIdentity } from "./lorcana/description";
import { mtgIdentity } from "./mtg/description";
import { onePieceIdentity } from "./onepiece/description";
import { pokemonIdentity } from "./pokemon/description";
import { riftboundIdentity } from "./riftbound/description";
import { sorceryIdentity } from "./sorcery/description";
import { swuIdentity } from "./swu/description";
import { yugiohIdentity } from "./yugioh/description";

const IDENTITIES: GameIdentity[] = [ownIdentity, alteredIdentity, lorcanaIdentity, fabIdentity, mtgIdentity, onePieceIdentity, pokemonIdentity, riftboundIdentity, sorceryIdentity, swuIdentity, yugiohIdentity];

/** The game of a project or card that names none: old projects did not store it. */
export const DEFAULT_GAME: GameId = mtgIdentity.id;

/** The own game first, then the others by name. */
export function gameIdentities(): readonly GameIdentity[] {
    return IDENTITIES;
}

export function isKnownGame(id: unknown): id is GameId {
    return typeof id === "string" && IDENTITIES.some((g) => g.id === id);
}

/** An unknown id (a project made by a later version) gives a stand-in with no sources and no usual size; the id is kept. */
export function gameIdentity(id: GameId | undefined | null): GameIdentity {
    const wanted = id ?? DEFAULT_GAME;
    const known = IDENTITIES.find((g) => g.id === wanted);
    if (known) return known;
    return { id: wanted, name: wanted, kind: "own", usualCardSize: null, sources: [], notices: { none: "a game this version does not know" } };
}

/** Test helper: inserts a game in its place in a list of games. Returns the function that removes it. */
export function addInOrderForTests<T extends GameIdentity>(list: T[], game: T): () => void {
    const after = list.findIndex((other) => other.kind === "catalogue" && other.name.localeCompare(game.name) > 0);
    list.splice(after < 0 ? list.length : after, 0, game);
    return () => {
        const at = list.indexOf(game);
        if (at >= 0) list.splice(at, 1);
    };
}

/** Test helper: the counterpart of addGameForTests (registry.ts). Returns the function that removes the game. */
export function addIdentityForTests(identity: GameIdentity): () => void {
    return addInOrderForTests(IDENTITIES, identity);
}

export function sourceInfo(id: SourceId | undefined | null): { game: GameId; source: PictureSourceInfo } | undefined {
    if (!id) return undefined;
    for (const game of IDENTITIES) {
        const source = game.sources.find((s) => s.id === id);
        if (source) return { game: game.id, source };
    }
    return undefined;
}

/**
 * The game and source a stored picture id or address belongs to; undefined when it does not tell. Sources that match by
 * host are asked before those that match by the shape of an id.
 */
export function ownerOfPicture(pictureIdOrUrl: string | undefined | null): { game: GameId; source: SourceId } | undefined {
    if (!pictureIdOrUrl) return undefined;
    const all = IDENTITIES.flatMap((game) => game.sources.map((source) => ({ game: game.id, source })));
    const byHost = all.filter((entry) => entry.source.hosts.length > 0);
    const byShape = all.filter((entry) => entry.source.hosts.length === 0);
    for (const entry of [...byHost, ...byShape]) {
        if (entry.source.owns(pictureIdOrUrl)) return { game: entry.game, source: entry.source.id };
    }
    return undefined;
}

/** False also when the source's addresses do not tell. */
export function isSecondFacePicture(pictureIdOrUrl: string | undefined | null): boolean {
    const source = sourceInfo(ownerOfPicture(pictureIdOrUrl)?.source)?.source;
    return !!pictureIdOrUrl && !!source?.isSecondFace?.(pictureIdOrUrl);
}

/** The game that has the source; `otherwise` for a picture from no game's source (an upload, a card back, none yet). */
export function gameOfSource(source: SourceId | undefined | null, otherwise: GameId): GameId {
    return sourceInfo(source)?.game ?? otherwise;
}

export function pictureGroupOf(source: SourceId | undefined | null): PictureGroup | undefined {
    return sourceInfo(source)?.source.group;
}

export function cardBackSources(): readonly PictureSourceInfo[] {
    return IDENTITIES.flatMap((game) => game.sources.filter((source) => source.cardBacks));
}

/** The first community source of any game, for a stored picture that is only a file id. */
export function communitySource(): PictureSourceInfo | undefined {
    return IDENTITIES.flatMap((game) => game.sources).find((source) => source.group === "community");
}

/** Hosts whose pictures a browser may read directly, without the relay. */
export function readablePictureHosts(): readonly string[] {
    return IDENTITIES.flatMap((game) => game.sources.filter((source) => !source.relay).flatMap((source) => source.hosts));
}

/** The relay rules of every picture source. relayRules (registry.ts) adds those of the list sites. */
export function sourceRelayRules(): readonly RelayRule[] {
    return IDENTITIES.flatMap((game) => game.sources.flatMap((source) => source.relay ?? []));
}
