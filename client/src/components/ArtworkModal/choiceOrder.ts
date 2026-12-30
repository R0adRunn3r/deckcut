/**
 * Orders the choices made in the artwork modal. A choice is applied asynchronously and can write several faces;
 * each face keeps the latest choice made for it, whatever order the answers arrive in.
 */

/** A side of a card, keyed by the front's uuid, so that a back has a key before it exists. */
export type FaceKey = string;

export function faceKey(frontUuid: string, side: "front" | "back"): FaceKey {
    return `${side}:${frontUuid}`;
}

/** The key of a stored card: a linked back is the back of its front, any other card a front. */
export function faceKeyOf(card: { uuid: string; linkedFrontId?: string }): FaceKey {
    return card.linkedFrontId ? faceKey(card.linkedFrontId, "back") : faceKey(card.uuid, "front");
}

export interface Choice {
    /** Declares the faces the choice is for, as soon as they are known. Earlier choices for them no longer stand. */
    claim(faces: Iterable<FaceKey>): void;
    /**
     * Whether the choice may be written on a face: no later choice was made for it or written on it.
     * Must be called in the writing transaction, right before writing.
     */
    stands(face: FaceKey): boolean;
    /** Records a write on a face that was not claimed (the back that comes with a front). */
    wrote(face: FaceKey): void;
    /** The choice failed. The one it replaced does not come back, but a guess is possible again. */
    drop(): void;
}

// The number of the latest user choice, write and guess for each face
const chosen = new Map<FaceKey, number>();
/** Faces with a user choice pending or written: no guess is made for them */
const held = new Map<FaceKey, number>();
const written = new Map<FaceKey, number>();
const guessed = new Map<FaceKey, number>();
let last = 0;

/** A choice by the user, ordered by the moment of this call. */
export function newChoice(faces: Iterable<FaceKey> = []): Choice {
    const ticket = ++last;
    const claimed = new Set<FaceKey>();
    const choice: Choice = {
        claim(keys) {
            for (const key of keys) {
                claimed.add(key);
                if ((chosen.get(key) ?? 0) >= ticket) continue;
                chosen.set(key, ticket);
                held.set(key, ticket);
            }
        },
        stands: (key) => (chosen.get(key) ?? 0) <= ticket && (written.get(key) ?? 0) <= ticket,
        wrote(key) {
            if ((written.get(key) ?? 0) < ticket) written.set(key, ticket);
        },
        drop() {
            for (const key of claimed) if (held.get(key) === ticket) held.delete(key);
        },
    };
    choice.claim(faces);
    return choice;
}

/**
 * An automatic guess for a face with no picture. Any user choice wins over it: null when one is pending
 * or applied, and it stops standing as soon as one is made.
 */
export function newGuess(face: FaceKey): Choice | null {
    if (held.has(face)) return null;
    const ticket = ++last;
    guessed.set(face, ticket);
    return {
        claim: () => { },
        stands: (key) => !held.has(key) && (written.get(key) ?? 0) <= ticket && (guessed.get(key) ?? ticket) === ticket,
        wrote(key) {
            if ((written.get(key) ?? 0) < ticket) written.set(key, ticket);
        },
        drop() {
            if (guessed.get(face) === ticket) guessed.delete(face);
        },
    };
}

export function resetChoiceOrderForTests(): void {
    chosen.clear();
    held.clear();
    written.clear();
    guessed.clear();
    last = 0;
}
