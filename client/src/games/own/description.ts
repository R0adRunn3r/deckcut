/** "My own game": cards made from the user's own pictures. No catalogue, no picture source. */
import type { GameId, GameIdentity } from "../types";

export const OWN: GameId = "own-game";

export const ownIdentity: GameIdentity = {
    id: OWN,
    name: "My own game",
    kind: "own",
    usualCardSize: null,
    sources: [],
    notices: { none: "its pictures are the person's own" },
};
