/**
 * What a module's conformance test fills in, and the check that it has
 * something to prove everything the module declares.
 */
import { vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { RECORDING, readRecording, recordAnswers, serveRecording, type AnswerLog } from "../recordedAnswers.testutil";
import type { BulkRules, Choices, GameModule, ReadLine, Resolution, ResolveContext, ResolveFailureKind } from "../types";

/**
 * Subjects of the suite that are not complete yet, each in its own file of
 * this folder. While one is here only the first two games may be registered
 * beside the own game (registry.test.ts): a new game could not be proved.
 */
export const PENDING: readonly string[] = [];

/** The two games the app had before games were modules. Some of what they do is theirs alone, and no new game may do it. */
export const FIRST_TWO: readonly string[] = ["mtg", "pokemon"];

/** A real paste, and what it must read as. At least one for each format the module declares. */
export interface ListSample {
    /** Which of `list.formats` it is, by label; "whole" for a code or link that holds a list */
    format: string;
    text: string;
    /** Copies in all, and lines that are cards */
    copies: number;
    entries: number;
    /** Some of its lines, the awkward ones: each must be among the lines read, with these members */
    includes: readonly Partial<ReadLine>[];
    /** Lines reported as left out; none when absent */
    leftOut?: readonly string[];
    /**
     * How many lines are headings with no card in them, and the lines that are
     * passed over as noise, as they are written. Together with the cards and
     * the lines left out they are every line of the text, so that none is
     * passed over that nobody meant to be. Not for a "whole" sample.
     */
    headings?: number;
    noise?: readonly string[];
}

/** A line of a list, and what the catalogue must make of it. */
export type LineCase =
    | {
        line: string;
        expect: "found";
        /** The name of the printing */
        card: string;
        /** The printing's id, when the line names a printing or the usual one matters */
        ref?: string;
        lang?: string;
        /** The corrected name, when the line has a typing slip */
        readAs?: string;
        /** The line asks for a printing that is not there, and the card comes with another one */
        printingNotFound?: true;
    }
    | {
        line: string;
        expect: "choose";
        why: Choices["why"];
        /** The candidates' names, or how many there are */
        cards: readonly string[] | number;
    }
    | { line: string; expect: "not-found"; kind?: ResolveFailureKind }
    /** A heading, a title, a credit: no card at all */
    | { line: string; expect: "no-card" };

export interface ConformanceSetup {
    module: GameModule;
    /** Folder of the module's source files */
    folder: string;

    // What every game with a catalogue gives

    lists?: readonly ListSample[];
    lines?: readonly LineCase[];
    /** A card name the catalogue does not have */
    unknownName?: string;
    /** The exact name of a card: searched for, asked for its data, and its first printing's name asked for its printings */
    searchFor?: string;
    /** Sizes measured on real files, one for each kind of picture the module's sources have */
    pictureSizes?: readonly { address: string; width: number; height: number }[];

    // A catalogue that is asked live

    /** File of answers recorded from the real catalogue */
    recording?: string;
    /** Forget everything the module's data code remembers (called before each test) */
    reset?: () => Promise<void> | void;
    /** The least time between two requests the module keeps to, in ms */
    minSpacingMs?: number;

    // A catalogue that is one download

    bulk?: {
        rules: BulkRules<unknown>;
        /** The version the files are of */
        version: string;
        /** Address → file in the module's fixtures: every file of the version, and the request for the version if there is one */
        files: Readonly<Record<string, string>>;
        /** Records in those files, which are cut down: it stands in for `minRecords` */
        records: number;
        /** Records the whole catalogue gives today, counted on its real files: `minRecords` is a little under it */
        allRecords: number;
        /**
         * For a `read` that counts what it leaves out: how many things of these files, and of the whole catalogue
         * today, which are to be few beside `allRecords`. Not given for one that does not count.
         */
        leftOut?: { files: number; all: number };
    };

    // Each given exactly when the module declares the thing

    /**
     * A line whose name several cards have, for a catalogue that asks which. Left out only where no two cards share a
     * name: then the names of the files' cards are checked to be all different.
     */
    sharedName?: { line: string; cards: number };
    /** A line with one typing slip, for a catalogue that asks which */
    typo?: { line: string; readAs: string };
    /**
     * A line with a card's name, and with an id or a number that no printing has; the name of the card. Optional: when
     * given, the card has to come all the same, and with it the word that its printing is another one.
     */
    unknownPrinting?: { line: string; card: string };
    /** A line of a card in another language than English, for a game with languages */
    otherLanguage?: { line: string; lang: string };
    /** A line of a two-faced card, for a game with two-faced cards */
    twoFacedLine?: string;
    /** A line of a card read sideways, for a game with a source that turns its landscape files */
    landscapeLine?: string;
    /** A card that has tokens, for a game with tokens */
    cardWithTokens?: { name: string; set?: string; number?: string };
    /**
     * For each site lists are imported from: a link, the answers to the requests it takes (address → file in the
     * module's fixtures), and the copies in the list. Each file is what the site itself answers: for a rule that gives
     * "text" the page as it is, which is then reduced by the rule's `extract` as the relay does it.
     */
    importers?: readonly { url: string; answers: Readonly<Record<string, string>>; copies: number }[];
}

/**
 * What a setup leaves out that its module says it can do. A module proves
 * everything it declares: a capability or a function of the catalogue with
 * nothing here to try it on fails the run, instead of being passed over.
 */
export function missingProofs({ module, ...setup }: ConformanceSetup): string[] {
    const { catalogue, capabilities } = module;
    if (!catalogue) return [];
    const asks = catalogue.sharedNames === "ask";
    const turns = module.sources.some((source) => source.turnsLandscape !== undefined);
    const catalogueSources = module.sources.filter((source) => source.group === "catalogue");
    const needed: [declares: string, isDeclared: boolean, proof: keyof Omit<ConformanceSetup, "module">][] = [
        ["a catalogue", true, "lists"],
        ["a catalogue", true, "lines"],
        ["a catalogue", true, "unknownName"],
        ["a catalogue", true, "pictureSizes"],
        ["a catalogue asked live", !catalogue.bulk, "recording"],
        ["a catalogue asked live", !catalogue.bulk, "reset"],
        ["a catalogue asked live", !catalogue.bulk, "minSpacingMs"],
        ["a catalogue that is one download", !!catalogue.bulk, "bulk"],
        // (of a catalogue that is one download it is checked that it has none, names.testutil.ts)
        ["names that several cards share", asks && !catalogue.bulk, "sharedName"],
        ["names that several cards share", asks, "typo"],
        ["languages", capabilities.languages.length > 0, "otherLanguage"],
        ["two-faced cards", capabilities.twoFaced, "twoFacedLine"],
        ["a source that turns landscape files", turns, "landscapeLine"],
        ["tokens", capabilities.tokens || !!catalogue.tokens || !!catalogue.related, "cardWithTokens"],
        ["list links", capabilities.listImporters.length > 0, "importers"],
        ...(["search", "closest", "complete", "sets", "suggest", "cardData", "enrich", "identify", "choices"] as const)
            .map((name): (typeof needed)[number] => [name, !!catalogue[name], "searchFor"]),
    ];
    const givenFor = (proof: keyof Omit<ConformanceSetup, "module">, isDeclared: boolean, declares: string) =>
        setup[proof] !== undefined && !isDeclared ? [`${proof}, but no ${declares} are declared`] : [];
    return [
        // Told by nothing else in the module, and by nothing on screen until it goes wrong
        ...(module.knownAs === undefined ? ["the short forms people use for the game: knownAs, in its description (an empty list when there are none)"] : []),
        ...(capabilities.twoFaced ? catalogueSources.filter((source) => !source.isSecondFace).map((source) => `two-faced cards: isSecondFace, of the source ${source.id}`) : []),
        ...needed.filter(([, isDeclared, proof]) => isDeclared && setup[proof] === undefined).map(([declares, , proof]) => `${declares}: ${proof}`),
        // And the other way round: something to try that the module does not say it can do
        ...givenFor("twoFacedLine", capabilities.twoFaced, "two-faced cards"),
        ...givenFor("cardWithTokens", capabilities.tokens, "tokens"),
        ...givenFor("otherLanguage", capabilities.languages.length > 0, "languages"),
        ...givenFor("sharedName", asks, "shared names"),
        ...givenFor("typo", asks, "shared names"),
        ...givenFor("unknownPrinting", asks, "shared names"),
        ...(setup.landscapeLine !== undefined && !turns ? ["landscapeLine, but no source turns landscape files"] : []),
        ...givenFor("importers", capabilities.listImporters.length > 0, "list links"),
        ...(setup.bulk !== undefined && !catalogue.bulk ? ["bulk, but the catalogue is not one download"] : []),
        ...(setup.recording !== undefined && catalogue.bulk ? ["recording, but the catalogue is not asked live"] : []),
    ];
}

export const context = (extra: Partial<ResolveContext> = {}): ResolveContext => ({ lang: "en", options: {}, preferredSets: [], ...extra });

export async function collect(resolutions: AsyncIterable<Resolution>): Promise<Resolution[]> {
    const out: Resolution[] = [];
    for await (const resolution of resolutions) out.push(resolution);
    return out;
}

const recorders = new Map<string, ReturnType<typeof recordAnswers>>();

/**
 * Called before each test that asks a live catalogue: from now on the recorded
 * answers are served. When recording, the real catalogue is asked and every
 * answer is kept, for all the tests of the module together.
 */
export function serveAnswers(setup: ConformanceSetup): AnswerLog & { unknown: string[] } {
    const file = setup.recording ?? "";
    if (!RECORDING || !file) {
        vi.mocked(fetch).mockReset();
        return serveRecording(readRecording(file));
    }
    const recorder = recorders.get(file) ?? recordAnswers(file);
    recorders.set(file, recorder);
    recorder.log.requests.length = 0;
    recorder.log.offline = false;
    return recorder.log;
}

/** Called when the last of those tests is over: writes the file when recording. */
export function saveAnswers(setup: ConformanceSetup): void {
    recorders.get(setup.recording ?? "")?.save();
}

/** The lines of a list's examples that are cards (a line ending in a colon is a word of help). */
export function exampleLines(module: GameModule): string[] {
    const list = module.list;
    if (!list) return [];
    const fromPlaceholder = list.placeholder.split("\n").map((l) => l.trim()).filter((l) => l && !l.endsWith(":"));
    return [...fromPlaceholder, ...list.formats.flatMap((format) => format.examples)];
}

export function sourceFiles(folder: string): string[] {
    return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(folder, entry.name);
        if (entry.isDirectory()) return entry.name === "fixtures" ? [] : sourceFiles(full);
        return /\.tsx?$/.test(entry.name) && !/\.(test|testutil)\.tsx?$/.test(entry.name) ? [full] : [];
    });
}

export function readFixture(setup: ConformanceSetup, file: string): string {
    return fs.readFileSync(path.join(setup.folder, "fixtures", file), "utf-8");
}
