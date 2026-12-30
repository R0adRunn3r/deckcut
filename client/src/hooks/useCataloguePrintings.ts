/**
 * The pictures a card can take: its printings in its game's catalogue, or for some games every card its name finds.
 * The result always belongs to the game and name of the current render, never to the previous card.
 * In a game where cards share names, a card that cannot be told apart gets the candidate cards instead,
 * and `choice` is set.
 */
import { useEffect, useRef, useState } from "react";
import { gameModule } from "@/games/registry";
import { CatalogueUnavailable } from "@/games/shared/failures";
import type { CardOption } from "../../../shared/types";
import type { Catalogue, Choices, GameId, KnownCard, Printing, ResolveContext } from "@/games/types";
import { useSettingsStore } from "@/store/settings";

/** What is known of the card besides its name; read only for games with shared names. */
export interface AskedCard extends KnownCard {
    /** The user has yet to choose among several cards */
    waits?: boolean;
}

export function askedOf(card: Pick<CardOption, "ref" | "set" | "number" | "awaitsChoice"> | null | undefined): AskedCard | undefined {
    if (!card) return undefined;
    // A back's reference ends in "/back"; the printing is the front's
    return { ref: card.ref?.replace(/\/back$/, ""), set: card.set, number: card.number, waits: card.awaitsChoice };
}

export function askedOfPrint(print: Printing): AskedCard {
    return { ref: print.ref.id, set: print.set, number: print.number };
}

export interface CataloguePrintingsResult {
    prints: Printing[];
    /** Set when `prints` are different cards the user must choose from: the reason for the choice */
    choice?: Choices["why"];
    isLoading: boolean;
    /** Whether the catalogue has answered, or failed, for this card */
    hasSearched: boolean;
    /** Why it could not answer, ready to show */
    problem?: string;
}

/** A name must stay this long before it is asked for, so skipping through cards sends no requests */
const ASK_PAUSE_MS = 100;

interface KnownList {
    prints: Printing[];
    choice?: Choices["why"];
}

/** By game, language and name, plus the card's identity where names are shared */
const known = new Map<string, KnownList>();

interface Asking {
    promise: Promise<KnownList>;
    controller: AbortController;
    /** Number of callers waiting; the request is aborted when it reaches 0 */
    waiting: number;
}
const asking = new Map<string, Asking>();

export function resetCataloguePrintingsForTests(): void {
    known.clear();
    for (const request of asking.values()) request.controller.abort();
    asking.clear();
}

const namesAreShared = (game: GameId) => gameModule(game).catalogue?.sharedNames === "ask";

/** The card's printings, or the candidate cards when it cannot be identified. */
async function askWhere(catalogue: Catalogue, name: string, context: ResolveContext, asked: AskedCard = {}): Promise<KnownList> {
    if (!asked.waits) {
        const { ref, set, number } = asked;
        const prints = await catalogue.printings(name, context, { ref, set, number });
        if (prints.length > 0) return { prints };
    }
    const { why, candidates } = await catalogue.choices?.(name, context) ?? { why: "same-name", candidates: [] };
    return candidates.length > 0 ? { prints: [...candidates], choice: why } : { prints: [] };
}

/** One request per list, shared by all callers. */
function ask(key: string, game: GameId, name: string, lang: string, asked?: AskedCard): Asking {
    const existing = asking.get(key);
    if (existing) return existing;
    const catalogue = gameModule(game).catalogue;
    const controller = new AbortController();
    const context = { lang, options: {}, preferredSets: [], signal: controller.signal };
    const promise = (async (): Promise<KnownList> => {
        if (!catalogue) return { prints: [] };
        const list = catalogue.cardPictures === "name-search" && catalogue.search
            ? { prints: await catalogue.search(name, context) }
            : catalogue.sharedNames === "ask"
                ? await askWhere(catalogue, name, context, asked)
                : { prints: await catalogue.printings(name, context) };
        known.set(key, list);
        // Also stored under each printing, so a card switched to another of its printings keeps its list
        if (catalogue.sharedNames === "ask" && !list.choice) {
            for (const print of list.prints) known.set(keyOf(game, name, lang, askedOfPrint(print))!, list);
        }
        return list;
    })();
    const request: Asking = { promise, controller, waiting: 0 };
    asking.set(key, request);
    const done = () => {
        if (asking.get(key) === request) asking.delete(key);
    };
    promise.then(done, done);
    return request;
}

/** The last caller to leave aborts the request. */
function leave(key: string, request: Asking): void {
    if (--request.waiting <= 0 && asking.get(key) === request) {
        request.controller.abort();
        asking.delete(key);
    }
}

const NOTHING: Printing[] = [];

function keyOf(game: GameId, name: string, lang: string, asked?: AskedCard): string | null {
    if (!name || !gameModule(game).catalogue) return null;
    const key = `${game}|${lang}|${name}`;
    if (!namesAreShared(game)) return key;
    const { ref, set, number, waits } = asked ?? {};
    return `${key}|${waits ? "waits" : ref ? `ref ${ref}` : set && number ? `number ${set}/${number}` : ""}`;
}

/** Loads a card's list before it is shown. Shares the request and the answer with every other caller. */
export async function prefetchCataloguePrintings(game: GameId, name: string, lang: string, signal: AbortSignal, asked?: AskedCard): Promise<Printing[]> {
    const wanted = name.trim();
    const key = keyOf(game, wanted, lang, asked);
    if (!key || signal.aborted) return NOTHING;
    const kept = known.get(key);
    if (kept) return kept.prints;
    const request = ask(key, game, wanted, lang, asked);
    request.waiting++;
    let waiting = true;
    const done = () => {
        if (waiting) leave(key, request);
        waiting = false;
    };
    signal.addEventListener("abort", done, { once: true });
    try {
        return (await request.promise).prints;
    } finally {
        signal.removeEventListener("abort", done);
        done();
    }
}

/** @param asked what is known of the card besides its name */
export function useCataloguePrintings(game: GameId, name: string, enabled = true, asked?: AskedCard): CataloguePrintingsResult {
    const lang = useSettingsStore((s) => s.globalLanguage ?? "en");
    const wanted = name.trim();
    const key = enabled ? keyOf(game, wanted, lang, asked) : null;
    // Read through a ref: everything relevant in it is part of the key
    const askedNow = useRef(asked);
    askedNow.current = asked;
    /** How the last request ended, and for which key; only valid while that equals `key` */
    const [ended, setEnded] = useState<{ key: string; failed: boolean; problem?: string } | null>(null);

    useEffect(() => {
        if (!key || known.has(key)) return;
        // Clears an earlier failure of the same list, which is asked for again
        setEnded((before) => (before?.key === key ? null : before));
        let request: Asking | undefined;
        let left = false;
        const timer = setTimeout(() => {
            // Another caller may have loaded the list during the pause
            if (known.has(key)) {
                setEnded({ key, failed: false });
                return;
            }
            request = ask(key, game, wanted, lang, askedNow.current);
            request.waiting++;
            request.promise.then(
                () => { if (!left) setEnded({ key, failed: false }); },
                (error: unknown) => { if (!left) setEnded({ key, failed: true, problem: error instanceof CatalogueUnavailable ? error.message : undefined }); },
            );
        }, ASK_PAUSE_MS);
        return () => {
            left = true;
            clearTimeout(timer);
            if (request) leave(key, request);
        };
    }, [key, game, wanted, lang]);

    if (!key) return { prints: NOTHING, isLoading: false, hasSearched: false };
    const list = known.get(key);
    if (list) return { ...list, isLoading: false, hasSearched: true };
    const failed = ended?.key === key && ended.failed;
    return { prints: NOTHING, isLoading: !failed, hasSearched: failed, ...(failed && ended.problem ? { problem: ended.problem } : {}) };
}
