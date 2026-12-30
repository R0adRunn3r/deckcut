/** The only list of game modules. descriptions.ts lists the same games as plain data and must keep the same order. */
import type { GameId, GameModule, PictureSource, RelayRule, SourceId } from "./types";
import { DEFAULT_GAME, addIdentityForTests, addInOrderForTests, gameIdentity, sourceRelayRules } from "./descriptions";
import { ownModule } from "./own";
import { alteredModule } from "./altered";
import { fabModule } from "./fab";
import { lorcanaModule } from "./lorcana";
import { mtgModule } from "./mtg";
import { onePieceModule } from "./onepiece";
import { pokemonModule } from "./pokemon";
import { riftboundModule } from "./riftbound";
import { sorceryModule } from "./sorcery";
import { swuModule } from "./swu";
import { yugiohModule } from "./yugioh";

export { DEFAULT_GAME, isKnownGame, ownerOfPicture, pictureGroupOf } from "./descriptions";

const MODULES: GameModule[] = [ownModule, alteredModule, lorcanaModule, fabModule, mtgModule, onePieceModule, pokemonModule, riftboundModule, sorceryModule, swuModule, yugiohModule];

/** Every game, the own game first, then the others by name. */
export function games(): readonly GameModule[] {
    return MODULES;
}

/**
 * No id gives the default game. An unknown id (a project made by a later version) gives a stand-in with no catalogue,
 * list or sources, so that the project still opens and prints; the id is kept.
 */
export function gameModule(id: GameId | undefined | null): GameModule {
    const wanted = id ?? DEFAULT_GAME;
    const known = MODULES.find((module) => module.id === wanted);
    if (known) return known;
    return {
        ...gameIdentity(wanted),
        sources: [],
        pageFilters: [],
        pageSorts: ownModule.pageSorts,
        capabilities: ownModule.capabilities,
        toCard: (print) => ({ ...ownModule.toCard(print), game: wanted }),
    };
}

export function sourceOf(id: SourceId | undefined | null): { game: GameModule; source: PictureSource } | undefined {
    if (!id) return undefined;
    for (const game of MODULES) {
        const source = game.sources.find((s) => s.id === id);
        if (source) return { game, source };
    }
    return undefined;
}

/** Everything the relay may fetch: for every picture source and every site lists are imported from. */
export function relayRules(): readonly RelayRule[] {
    return [...sourceRelayRules(), ...MODULES.flatMap((game) => game.capabilities.listImporters.flatMap((site) => site.relay ?? []))];
}

/** Test helper: registers one more game. Returns the function that removes it. */
export function addGameForTests(module: GameModule): () => void {
    const removeModule = addInOrderForTests(MODULES, module);
    const removeIdentity = addIdentityForTests(module);
    return () => {
        removeModule();
        removeIdentity();
    };
}

/** False for the own game and for an unknown id. */
export function hasCatalogue(id: GameId | undefined | null): boolean {
    return !!gameModule(id).catalogue;
}
