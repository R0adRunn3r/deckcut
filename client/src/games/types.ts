/**
 * The contract every game module implements. Nothing outside `games/` tests which game or catalogue is in use:
 * it reads what the module declares. It fits a live API, a catalogue downloaded whole, and a game with no card search.
 */
import type { AttributeValue, CardInfo, CardOption, ReadLine, ScryfallCard, TokenPart } from "../../../shared/types";
import type { RelayRule } from "../../../shared/relay/types";
import type { CardSizePresetId } from "@/helpers/cardSize";

export type { AttributeValue, ReadLine, RelayRule };

/** A game's id, as stored with projects and cards. */
export type GameId = string;

/** A picture source's id, unique across every game, as stored on cards and pictures. */
export type SourceId = string;

/**
 * "catalogue": scans of printings. "community": print-ready pictures people share.
 * The "apply to" switches and the storage lines are grouped by this, not by source.
 */
export type PictureGroup = "catalogue" | "community";

/** A picture source as plain data, safe to read in workers. */
export interface PictureSourceInfo {
    id: SourceId;
    /** The name the source calls itself */
    name: string;
    /** Used where space is tight */
    shortName?: string;
    /** Its site, shown as a link */
    site: string;
    /** One line on what it is good for */
    goodFor: string;
    /** The colour of its tab while selected */
    accent: string;
    /** True when it can only be reached through the Deckcut server */
    needsServer: boolean;
    /** Whether its pictures stop at the card's edge or come with 1/8 inch of bleed */
    bleed: "none" | "built-in";
    group: PictureGroup;
    /** Every host its pictures can be at, those of `alternatives` included. Browsers may read them directly unless the source has `relay` rules. */
    hosts: readonly string[];
    /** Card lists this source's own tools read back, offered among the decklist exports of its game's projects */
    listExports?: readonly ListExport[];
    /** True when the source also has card backs, offered in the card back library */
    cardBacks?: boolean;
    /** Whether a stored picture id or address is one of this source's pictures */
    owns(pictureIdOrUrl: string): boolean;
    /** Identity of a picture address: equal for two addresses of the same picture */
    pictureId(url: string): string;
    /** Whether a picture address is of a card's second face; absent when addresses do not tell */
    isSecondFace?(pictureIdOrUrl: string): boolean;
    /**
     * Present: its pictures are always read through the relay, even for display. The rules cover its pictures, and its
     * card data when that needs the relay too.
     */
    relay?: readonly RelayRule[];
    /** Other addresses of the same picture, tried in order when the first fails. The card keeps the first. */
    alternatives?(address: string): readonly string[];
    /** Degrees clockwise to turn a landscape file for a portrait card; a portrait file on a landscape card turns the other way */
    turnsLandscape?: 90 | 270;
    /** The publisher forbids AI processing of its pictures */
    noAi?: true;
}

/** "picture-ids": each card's picture id at the source, copied or saved as text. "order-file": the source's own order file. */
export interface ListExport {
    kind: "picture-ids" | "order-file";
    label: string;
    description: string;
}

/** Wording that a publisher's or a source's terms require. */
export interface Notices {
    /** One line, shown where the game's pictures are listed */
    pictures: TextWithLinks;
    /** The full text, for the About window */
    about: TextWithLinks;
    /** Printed in the page margin of sheets that hold one of the game's cards; only where the terms ask for it */
    sheet?: string;
}

/** A game as plain data. */
export interface GameIdentity {
    id: GameId;
    /** The name the game uses for itself; never translated */
    name: string;
    /** Short forms people use, which general interface text must not contain either; an empty list states there are none */
    knownAs?: readonly string[];
    /** "own": made of the user's own pictures, with no catalogue. Only used to group the list of games. */
    kind: "catalogue" | "own";
    /** The usual size of this game's cards; null: the card size never follows the game */
    usualCardSize: Exclude<CardSizePresetId, "custom"> | null;
    /** The default catalogue source first, then at most one community source */
    sources: readonly PictureSourceInfo[];
    /** The required notices, or the reason there are none */
    notices: Notices | { none: string };
}

/** A line read from a list, or one built from a known card, which has no original text (`asked`). */
export type ListLine = Omit<ReadLine, "asked"> & Partial<Pick<ReadLine, "asked">>;

/** The result of reading a pasted list. */
export interface ListReading {
    /** In the order of the list */
    lines: readonly ReadLine[];
    /** Lines that are neither a card, a heading nor known noise, as written */
    leftOut: readonly string[];
}

/** The format of this game's pasted lists. */
export interface ListFormat {
    /** Example lines shown in the empty list box */
    placeholder: string;
    /** Accepted line formats with examples, for the help under the box */
    formats: readonly { label: string; examples: readonly string[] }[];
    /** Headings that start a section of the list */
    sections?: readonly string[];
    /** Reads a whole paste, including a single link or code that stands for a whole list. Makes no request. */
    read(text: string): ListReading;
    /**
     * Writes a card as a line of the game's own lists; `read` must give the same card back. Absent: exported lists use
     * the app's common form.
     *
     * Catalogue.recall has run by then, but may have found nothing stored: the line must then say more, never be wrong.
     *
     * @param language the language of the project's cards. A card in another language states its own on the line, so
     * that it does not read back as its counterpart.
     */
    write?(card: Pick<CardOption, "name" | "set" | "number" | "lang" | "ref" | "variant">, quantity: number, language?: string): string;
}

/** A printing's place in its catalogue. */
export interface PrintRef {
    game: GameId;
    source: SourceId;
    /** The catalogue's own id of the printing */
    id: string;
}

/** The cards a name or a line can stand for. */
export interface Choices {
    /** As in an "ambiguous" Resolution */
    why: "same-name" | "same-number" | "none-exact";
    /** The default printing of each card; empty when nothing comes near */
    candidates: readonly Printing[];
}

/** What is known of a card already in a project, for finding it again in its catalogue. */
export interface KnownCard {
    /** Its printing's id (CardOption.ref). Stays valid when the card's name is translated or edited. */
    ref?: string;
    set?: string;
    number?: string;
}

/** One printing of a card, as a catalogue describes it. */
export interface Printing {
    ref: PrintRef;
    /** With Catalogue.sharedNames "ask", the full name that is unique to the card, as the game's own lists write it. */
    name: string;
    /** With `number`, identifies the card in shared links */
    set: string;
    setName?: string;
    number: string;
    lang: string;
    released?: string;
    rarity?: string;
    variant?: string;
    /** Exists only in a digital game */
    digital?: boolean;
    promo?: boolean;
    /** The faces of a two-faced card, front first */
    faces?: readonly { name: string }[];
    /** Whether each face is read sideways, front first; absent when none is. Does not tell the orientation of the picture file. */
    landscape?: readonly boolean[];
    /** Picture addresses given by the catalogue itself, one entry per face */
    pictures?: readonly { full: string; thumb?: string }[];
    /** What filters and sorts read; each game has its own keys */
    attributes: Record<string, AttributeValue | undefined>;
}

/** The card fields a module fills from a printing. */
export type CardFields = Pick<CardOption,
    "name" | "set" | "number" | "lang" | "colors" | "cmc" | "type_line" | "rarity" | "mana_cost"
    | "token_parts" | "needs_token" | "isToken" | "game" | "source" | "ref" | "variant" | "attributes">;

/** Why a line gave no card. */
export type ResolveFailureKind = "not-found" | "no-picture" | "bad-language" | "network" | "busy" | "server";

export interface ResolveFailure {
    kind: ResolveFailureKind;
    /** Ready to show on the card */
    message: string;
}

export type Resolution =
    | {
        line: ListLine;
        status: "found";
        print: Printing;
        /** The card's other printings, when the answer already carried them */
        others?: readonly Printing[];
        /** The card's name, when a typing slip in the line's name was corrected */
        readAs?: string;
        /** The line asked for a printing the card does not have; `print` is another one, and the user is told */
        printingNotFound?: true;
    }
    | {
        line: ListLine;
        status: "ambiguous";
        /**
         * "same-name": several cards have the name. "same-number": several have the number or code, and no name says
         * which. "none-exact": no exact match, or name and number are of different cards; the candidates come nearest.
         */
        why: "same-name" | "same-number" | "none-exact";
        /** The default printing of each card */
        candidates: readonly Printing[];
    }
    /** "not-found": the catalogue answered and has no such card. "unavailable": the catalogue could not be asked. */
    | { line: ListLine; status: "not-found" | "unavailable"; reason: ResolveFailure };

/** Options on which printing a name gets. */
export type PrintingOptionId = "excludeDigital" | "includePromos";

export interface ResolveContext {
    /** Language for lines that ask for none */
    lang: string;
    /** A missing option takes its default */
    options: Partial<Record<PrintingOptionId, boolean>>;
    /** Sets to prefer for a line that names none */
    preferredSets: readonly string[];
    signal?: AbortSignal;
}

export interface SetInfo {
    id: string;
    name: string;
    released?: string;
    cardCount?: number;
    digital?: boolean;
    /** The address of the set's symbol */
    icon?: string;
}

export interface SearchContext extends ResolveContext {
    /** The chosen option of each facet with scope "search", by facet id; a missing one takes the facet's initial option */
    choices?: Readonly<Record<string, string>>;
}

/** Text with links in it, in reading order. */
export type TextWithLinks = readonly (string | { label: string; url: string })[];

/** Options of Catalogue.resolveList. */
export interface ResolveListOptions {
    /** Language for entries that do not ask for one */
    language?: string;
    /** Set codes to prefer for entries that name no printing */
    preferredSets?: string[];
    /** Which printing an entry that names none gets */
    printing?: { excludeDigital?: boolean; includePromos?: boolean };
    signal?: AbortSignal;
    /** `query` is the entry as passed in; `printingNotFound` as in a Resolution. Awaited, so cards arrive one at a time. */
    onCard: (card: ScryfallCard, query: CardInfo, printingNotFound?: true) => void | Promise<void>;
    /** `message` is ready to show on the card; `unavailable`: the catalogue could not be asked */
    onError: (query: CardInfo, message: string, unavailable: boolean) => void | Promise<void>;
    /** Called after every entry, found or not */
    onProgress?: (processed: number, total: number) => void;
}

/** Catalogue data for a card that is already in a project. */
export interface CardData {
    name: string;
    set?: string;
    number?: string;
    lang?: string;
    colors?: string[];
    cmc?: number;
    type_line?: string;
    rarity?: string;
    mana_cost?: string;
    /** The tokens the card makes; empty when it makes none, absent when not known */
    token_parts?: TokenPart[];
    /** Both faces of a two-faced card, front first */
    faces?: readonly {
        name: string;
        type_line?: string;
        mana_cost?: string;
        colors?: string[];
        /** The address of the face's picture */
        picture?: string;
    }[];
}

/** How a catalogue downloaded whole is fetched, checked and reduced. Runs in a worker. */
export interface BulkRules<R> {
    /** Also the name the copy is stored under */
    game: GameId;
    /** Raise whenever `read` gives records of another form: stored copies of an older form are not used */
    shape: number;
    /**
     * When a newer copy is looked for. "ask": by a small request for the published version, at most once a day.
     * "days": when the copy reaches this age. "fixed": only when the app itself changes.
     */
    version: { ask(fetchText: (url: string) => Promise<string>): Promise<string> } | { days: number } | { fixed: string };
    /** The files of a version, all needed */
    addresses(version: string): readonly string[];
    /** Further files named by the first one's answer, for a paged source */
    more?(first: string): readonly string[];
    /** Approximate total size of the unpacked files, for the loading percentage */
    bytes: number;
    /**
     * Turns the files' text, in the order of `addresses` then `more`, into the records to keep. Throws on an invalid file.
     * @param leaveOut told how many entries are left out on purpose (printings without a picture); may be called repeatedly
     */
    read(texts: readonly string[], leaveOut?: (count: number) => void): readonly R[];
    /** Whether a record has the form the module relies on; one invalid record refuses the copy */
    isRecord(record: unknown): record is R;
    /** A copy with fewer records is refused */
    minRecords: number;
    /** A copy larger than this, as JSON, is refused */
    maxBytes: number;
}

/** Loading state of a catalogue downloaded whole. */
export interface BulkState {
    /** "none": nothing stored or requested. "loading": the first copy is on its way. "ready": usable. "failed": no copy, and the last try failed. */
    phase: "none" | "loading" | "ready" | "failed";
    /** 0 to 99 while loading, when known */
    percent?: number;
    /** Records in the copy in use */
    records?: number;
    /** Entries left out on purpose, when `read` counts them */
    leftOut?: number;
    /** When the copy was fetched */
    asOf?: number;
    /** Why the last try failed, ready to show; also with "ready", when only the refresh failed */
    problem?: string;
}

/** What the interface needs of a catalogue downloaded whole. */
export interface BulkHandle {
    state(): BulkState;
    /** Called at every change of state; returns the unsubscribe function */
    subscribe(listener: () => void): () => void;
    /** Loads the first copy, or looks for a newer one when due. Resolves when a copy is usable. */
    load(signal?: AbortSignal): Promise<void>;
}

/** A game's card data. */
export interface Catalogue {
    /** When several cards have a line's name. "ask": the card waits for the user to choose. "first": the first that fits. */
    sharedNames: "ask" | "first";
    /** The cards a name can stand for, from a card's original text or its name. Required with `sharedNames: "ask"`. */
    choices?(asked: string, context: ResolveContext): Promise<Choices>;
    /** Present for a catalogue downloaded whole */
    bulk?: BulkHandle;
    /** What works with no connection: answers already received, or everything once downloaded */
    offline: "cached-answers" | "whole-catalogue";
    /** Deletes every answer stored on this device (clearing card data in the storage settings) */
    forget?(): Promise<void>;
    /**
     * Reads what is stored on this device into memory, without any request. Awaited before cards are written as a list,
     * which can happen before anything else needed the catalogue.
     */
    recall?(): Promise<void>;
    /**
     * Free search, best matches first; absent when the game has none. Rejects with CatalogueUnavailable
     * (shared/failures.ts) when the catalogue could not be asked, so that it is not mistaken for "no card".
     */
    search?(query: string, context: SearchContext): Promise<Printing[]>;
    /** Whether a query is still being written (a filter with no value yet): the search then waits */
    unfinished?(query: string): boolean;
    /** A line of help for the search box */
    searchHint?: TextWithLinks;
    /**
     * The most likely printing when no card has exactly that name, offered for a card whose lookup failed. Null when
     * nothing comes close or the catalogue could not be asked.
     */
    closest?(name: string, context: ResolveContext): Promise<Printing | null>;
    /**
     * The same printing, in the same language, with everything `toCard` reads. Absent when `search` and `printings`
     * already give complete ones. Rejects with CatalogueUnavailable when the catalogue could not be asked.
     */
    complete?(print: Printing, context: ResolveContext): Promise<Printing>;
    /** The id (`ref.id`) of the printing with this set and number, the usual one when several have them */
    printingId(set: string, number: string): string;
    /** Card names that start with `prefix` */
    suggest?(prefix: string, signal?: AbortSignal): Promise<string[]>;
    /** Turns lines into cards: exactly one result per line, in any order, each as soon as it is known. */
    resolve(lines: readonly ListLine[], context: ResolveContext): AsyncIterable<Resolution>;
    /**
     * Replaces `resolve` for whole lists in a catalogue with its own batching, order and name corrections. Results
     * arrive through the callbacks.
     */
    resolveList?(entries: CardInfo[], options: ResolveListOptions): Promise<void>;
    /**
     * Card data by name, for pictures that carry none (uploads, community pictures). Keys are lower-case names.
     * Absent: such pictures are not looked up.
     */
    cardData?(names: string[], signal?: AbortSignal): Promise<Map<string, ScryfallCard>>;
    /**
     * Data for cards already in a project that have none of their own: one answer each, in the order asked, null when
     * there is no such card. Rejects when the catalogue could not be asked, so that the cards are asked for again later.
     */
    enrich?(cards: readonly { name: string; set?: string; number?: string }[], signal?: AbortSignal): Promise<(CardData | null)[]>;
    /**
     * Every printing of a card, by the name of the card or of one of its faces. Two-faced printings have both faces,
     * front first, each with its picture. Where names are not unique or not in one language, `card` is matched first.
     */
    printings(name: string, context: ResolveContext, card?: KnownCard): Promise<Printing[]>;
    /**
     * What the art window lists for a card: its own printings (default), or the results of `search` with its name
     * ("name-search"), for games where many cards share a name. A card that takes another card's picture takes its name too.
     */
    cardPictures?: "printings" | "name-search";
    sets?(lang: string, signal?: AbortSignal): Promise<SetInfo[]>;
    /** The tokens each card makes: one answer per card the catalogue knows, by name. Only with `capabilities.tokens`. */
    tokens?(cards: { name: string; set?: string; number?: string }[], signal?: AbortSignal): Promise<{ name: string; token_parts?: TokenPart[] }[]>;
    /**
     * The card a name stands for, used to identify the user's own picture. Rejects when there is no such card.
     * Absent: pictures cannot be identified in this game.
     */
    identify?(name: string, signal?: AbortSignal): Promise<ScryfallCard>;
    /** Cards that go with a card (the tokens it makes), as lines to resolve */
    related?(cards: readonly Pick<CardOption, "name" | "set" | "number">[], signal?: AbortSignal): Promise<ListLine[]>;
}

export interface FacetOption {
    value: string;
    label: string;
    /** A line on what choosing it does */
    description?: string;
}

/** One thing results can be narrowed by. */
export interface Facet {
    id: string;
    label: string;
    /** "set", "rarity", "lang", or a key of a printing's attributes */
    field: string;
    /** "choice": one option at a time. "toggle": off or on; its two options are the wording for off, then on. */
    control: "set-list" | "chips" | "icons" | "range" | "toggle" | "choice";
    options: "from-results" | readonly FacetOption[];
    /** Favourites of this facet are remembered per game */
    remembered?: boolean;
    /** "search": the chosen option is sent with the search (SearchContext.choices). Absent: the facet narrows the results at hand. */
    scope?: "search";
    /** The preselected option of a "choice" */
    initial?: string;
    /** For a "toggle" that narrows the results at hand: whether a printing is kept while it is on */
    keeps?(print: Printing, query: string): boolean;
}

export interface SortOption {
    id: string;
    label: string;
    field: string;
    firstDirection: "asc" | "desc";
}

/** A picture source with what the art window needs to show it. */
export interface PictureSource extends PictureSourceInfo {
    /** The address of a printing's picture at this source; null when it has none */
    pictureUrl(print: Printing, size: "thumb" | "full", face?: 0 | 1): string | null;
    /** Width in pixels of the "thumb" pictures, when the art window's tiles should use them. Absent: tiles show the full ones. */
    tileWidthPx?: number;
    /** Filters and sorts of this source's tab in the art window */
    filters: readonly Facet[];
    sorts: readonly SortOption[];
}

export interface PrintingOption {
    id: PrintingOptionId;
    label: string;
    hint: string;
    default: boolean;
}

/** A site whose lists can be imported from a link. */
export interface ListImporter {
    id: string;
    name: string;
    site: string;
    needsServer: boolean;
    /** Relay rules for its requests, for a site that does not answer browsers */
    relay?: readonly RelayRule[];
    matches(url: string): boolean;
    /** The list at the address. Rejects with an Error whose message is ready to show. */
    read(url: string, tools: ImporterTools): Promise<ListReading>;
}

/** Requests go directly, or by the importer's own relay rules when it has them. */
export interface ImporterTools {
    fetchText(url: string): Promise<string>;
    fetchJson<T>(url: string): Promise<T>;
    signal?: AbortSignal;
}

/** What the interface offers for a game: it shows or hides things from this alone. */
export interface Capabilities {
    /** Cards can have tokens that go with them */
    tokens: boolean;
    twoFaced: boolean;
    /** Languages cards can be asked in; empty when there is only one */
    languages: readonly { code: string; label: string }[];
    languageHelp?: { label: string; url: string };
    printingOptions: readonly PrintingOption[];
    listImporters: readonly ListImporter[];
    /** A saved list of pictures that can be imported as a file */
    pictureListImport: { label: string; description: string; accept: string; needsServer: boolean } | null;
    /** Tips that only make sense for this game. The tip about importing lists is built from listImporters instead. */
    tips: readonly GameTip[];
}

export interface GameTip {
    id: string;
    /** True when the tip is about something that goes through the Deckcut server */
    needsServer: boolean;
    segments: readonly (string | { label: string; url: string })[];
}

export interface GameModule extends GameIdentity {
    sources: readonly PictureSource[];
    /** Absent: the game has no list box */
    list?: ListFormat;
    /** Absent: the game has no card search */
    catalogue?: Catalogue;
    /** Filters and sorts of the project's cards */
    pageFilters: readonly Facet[];
    pageSorts: readonly SortOption[];
    capabilities: Capabilities;
    /** The card fields of a printing, with its game and source */
    toCard(print: Printing, line?: ListLine): CardFields;
}
