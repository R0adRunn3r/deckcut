/** Keeps a record of an import's progress, for each numbered entry (`entry` of an ImportIntent and a CardInfo). */
export interface ImportRecorder {
    /**
     * Runs one of the import's writes to the project's cards in a transaction. The other methods must
     * be called inside `work`, so that record and cards stay consistent; `work` may await only the database.
     */
    write<T>(work: () => Promise<T>): Promise<T>;
    /**
     * A placeholder card was added for the entry. Returns the card that stands for it: when there
     * already is one, the new card is removed.
     */
    waiting(entry: number, uuid: string): Promise<string>;
    /**
     * The sides of the placeholder that are unchanged since the import last wrote them, and may be
     * written. Undefined when the answer is not needed: another page brought it, or the card was removed.
     */
    open(entry: number, uuid: string): Promise<OpenSides | undefined>;
    /**
     * The entry's answer is on this card ("unavailable": the catalogue could not be asked).
     * Returns false when the card was removed because the entry is already in the project.
     * @param written the sides the import has written; default: both
     */
    answered(entry: number, uuid: string, answer: "found" | "not-found" | "unavailable", written?: OpenSides): Promise<boolean>;
}

/** Sides of a card that an import may write. */
export interface OpenSides {
    front: boolean;
    back: boolean;
}

export const BOTH_SIDES: OpenSides = { front: true, back: true };

export const NO_RECORDER: ImportRecorder = {
    write: (work) => work(),
    waiting: async (_entry, uuid) => uuid,
    open: async () => BOTH_SIDES,
    answered: async () => true,
};
