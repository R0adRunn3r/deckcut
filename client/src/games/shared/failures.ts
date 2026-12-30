import type { Choices, ResolveFailure, ResolveFailureKind } from "../types";

export function failureMessage(kind: Exclude<ResolveFailureKind, "bad-language">, sourceName: string): string {
    switch (kind) {
        case "not-found": return `Card not found at ${sourceName}.`;
        case "no-picture": return `No picture for this card at ${sourceName}.`;
        case "network": return `Could not reach ${sourceName}. Check your connection.`;
        case "busy": return `${sourceName} is busy. Try again in a minute.`;
        case "server": return `${sourceName} had a problem. Try again later.`;
    }
}

export function failure(kind: Exclude<ResolveFailureKind, "bad-language">, sourceName: string): ResolveFailure {
    return { kind, message: failureMessage(kind, sourceName) };
}

/** Shown on a card that waits for the user to choose among several cards. */
export function chooseMessage(why: Choices["why"], cards: number): string {
    switch (why) {
        case "same-name": return `${cards} cards have this name`;
        case "same-number": return `${cards} cards have this number`;
        case "none-exact": return "No card is exactly this";
    }
}

/** Whether a failure means the catalogue could not be asked (as opposed to having no such card). */
export function isUnavailable(kind: ResolveFailureKind): boolean {
    return kind === "network" || kind === "busy" || kind === "server";
}

export function failureKindOfError(error: { kind?: string } | unknown): Exclude<ResolveFailureKind, "bad-language" | "no-picture"> {
    const kind = (error as { kind?: string } | null)?.kind;
    if (kind === "network") return "network";
    if (kind === "rate-limited") return "busy";
    if (kind === "server") return "server";
    return "not-found";
}

/** Thrown when a catalogue could not be asked. The message is ready to show. */
export class CatalogueUnavailable extends Error {
    readonly kind: ResolveFailureKind;

    constructor(reason: ResolveFailure) {
        super(reason.message);
        this.name = "CatalogueUnavailable";
        this.kind = reason.kind;
    }
}
