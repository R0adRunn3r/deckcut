import { db } from "@/db";
import { useSettingsStore } from "@/store/settings";
import type { CardOption } from "../../../shared/types";
import { KNOWN_BUILTIN_CARDBACKS, builtinCardbackFor } from "./cardbackLibrary";

export interface DefaultCardback {
    id: string;
    name: string;
    hasBuiltInBleed: boolean;
}

/** @param id the project's default card back, when the project is not the open one */
export async function defaultCardBack(id: string = useSettingsStore.getState().defaultCardbackId): Promise<DefaultCardback> {
    const builtin = await builtinCardbackFor(id);
    if (builtin) return { id: builtin.id, name: builtin.name, hasBuiltInBleed: builtin.hasBuiltInBleed ?? false };
    const stored = await db.cardbacks.get(id);
    return { id, name: stored?.displayName ?? "Default", hasBuiltInBleed: stored?.hasBuiltInBleed ?? id.startsWith(COMMUNITY_CARDBACK) };
}

/** Id prefix of the community's card backs, whose pictures always have built-in bleed */
const COMMUNITY_CARDBACK = "cardback_mpc_";

/** Whether a back changes with the project's default. One that does not record it follows the default while it shows it. */
export function followsDefaultCardback(back: Pick<CardOption, "usesDefaultCardback" | "imageId">, defaultCardbackId: string): boolean {
    return back.usesDefaultCardback ?? (!!back.imageId && back.imageId === defaultCardbackId);
}

/** Whether the card back is one of the community's, which any device can download by its id. */
export const isCommunityCardback = (id: string) => id.startsWith(COMMUNITY_CARDBACK);

/** Whether a card back, or what builtinCardbackFor gives in its place, is available on any device. */
const isShared = (id: string) => isCommunityCardback(id) || KNOWN_BUILTIN_CARDBACKS.some((cardback) => cardback.id === id);

/**
 * A share link does not record its project's default card back: it is taken to be the one more than half of its
 * card backs use. Undefined when there is none, or it is one of the sender's uploads.
 */
export function defaultCardbackOfLink(cardbackIds: readonly string[]): string | undefined {
    const count = new Map<string, number>();
    for (const id of cardbackIds) count.set(id, (count.get(id) ?? 0) + 1);
    const [id] = [...count].find(([, times]) => times * 2 > cardbackIds.length) ?? [];
    return id && isShared(id) ? id : undefined;
}
