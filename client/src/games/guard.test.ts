/**
 * The guard: nothing outside the game modules may know which game or which
 * catalogue it is dealing with.
 *
 * It reads every source file of the client outside `games/` (and outside the
 * first game's own data module, data/scryfall) and counts the places that
 * still do:
 *  - a string equal to the id of a game with a catalogue or of a picture source;
 *  - a name equal to such an id: a key of an object or of a type, a property
 *    read (`preferences.mtg`), a variable;
 *  - `ImageSource.<a catalogue>`;
 *  - the host of a catalogue or of its site;
 *  - an import of one game's module instead of the registry, or of the data
 *    code of one source (data/scryfall) instead of its game's module;
 *  - a use of what stands for "the first game" without naming it: the default
 *    game, and the helpers that answer whether a game is the one the old
 *    pipeline or the old art window was written for.
 * The ids and hosts come from the registry, so a new game is guarded as soon
 * as it is registered.
 *
 * The count is kept for each file (guard.places.json) and may only fall: a
 * file that gains a place fails here, also when another file lost one; a file
 * that loses some must have its number lowered, so the next change cannot put
 * them back. A file that is not in the record must have none. To lower the
 * record after removing places:
 *   UPDATE_GUARD=1 npx vitest run --project client src/games/guard.test.ts
 * (it only ever lowers; a number never rises but by hand, with a reason).
 *
 * And inside `games/` it holds what a module may not do: run anything that was
 * downloaded, reach into another game's folder, or bring the app into the
 * worker that reads its catalogue.
 */
import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import ts from "typescript";
import { DEFAULT_GAME, gameModule, games } from "./registry";
import { gameFolder } from "./recordedAnswers.testutil";

const srcRoot = path.dirname(gameFolder(""));

/** Places outside the game modules that still name a game or a catalogue, for each file that has any. */
const RECORD_FILE = path.join(gameFolder(""), "guard.places.json");
const recorded: Record<string, number> = fs.existsSync(RECORD_FILE) ? JSON.parse(fs.readFileSync(RECORD_FILE, "utf-8")) : {};

/**
 * Why each file on the record still names a game or a source: one line a
 * file. A file cannot be on the record without a reason here, and a reason
 * goes when its file leaves the record.
 */
const LANES = "the import still names its two lanes, the catalogue and the community source, by their source ids";
const COMMUNITY = "the community source's own tab, filter bar and card backs are told by its id";
const WHY: Record<string, string> = {
    "helpers/ImportOrchestrator.ts": LANES,
    "helpers/streamCards.ts": LANES,
    "helpers/archidektApi.ts": "a card type of the default game, in the words of the site its lists come from, is spelled like the id of another game",
    "helpers/importParsers.ts": "list lines that ask for a lane (a file id of the community source, a set and number of the catalogue) are marked with its id",
    "helpers/importSession.ts": LANES,
    "helpers/cardConverter.ts": "a card converted without saying where it comes from is of the default game's catalogue, as before games were stored",
    "helpers/dbUtils.ts": "a picture whose address names no source is labelled with the first catalogue, as stored records always were",
    "helpers/mpcAvailability.ts": "whether the community source's options are shown: it needs the server, or cards from it",
    "helpers/cardbackLibrary.ts": COMMUNITY,
    "hooks/useImageProcessing.ts": "a picture record lost from the database is rebuilt by its card's source id",
    "hooks/useShareUrl.ts": "a share link's entries are put back on the lane their type names",
    "helpers/shareHelper.ts": "the share format: a link that names no game is of the default game, and writes what it always wrote",
    "helpers/storageUsage.ts": "the storage figures are per kept cache, and two caches are a source's own",
    "components/SettingsPanel/sections/StorageSettings.tsx": "the storage figures are per kept cache, and two caches are a source's own",
    "helpers/imageHelper.ts": "rules for the stored picture addresses of the first catalogue's host: changing them would change stored picture ids",
    "helpers/imageUrl.ts": "rules for the stored picture addresses of the first catalogue's host: changing them would change stored picture ids",
    "helpers/exportImagesZip.ts": "file names of exported pictures are read from the first catalogue's picture addresses",
    "db.ts": "the database's migrations name the sources whose old records they move",
    "types/db.ts": "the type of a stored setting that only ever held these two ids",
    "store/settings.ts": "the game of a project that stores none",
    "store/userPreferences.ts": "preferences saved before games are kept per game id, read and written under the ids they were saved with",
    "components/common/CardArtContent.tsx": COMMUNITY,
    "components/common/CardArtFilterBar/CardArtFilterBar.tsx": COMMUNITY,
    "components/common/CardArtFilterBar/MpcFilterBar.tsx": COMMUNITY,
};

/** What stands for "the first game" without naming it */
const FIRST_GAME_STAND_INS = new Set(["DEFAULT_GAME", "resolvesListsDirectly", "hasSecondArtTab"]);

/** Folders the guard does not read: the modules themselves, the first game's data module, tests' and developers' own tools */
const OUTSIDE_THE_GUARD = ["games", path.join("data", "scryfall"), "test", "dev"].map((folder) => path.join(srcRoot, folder) + path.sep);

function guardedFiles(folder: string): string[] {
    return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(folder, entry.name);
        if (entry.isDirectory()) return OUTSIDE_THE_GUARD.includes(full + path.sep) ? [] : guardedFiles(full);
        if (!/\.tsx?$/.test(entry.name) || /\.(test|testutil)\.tsx?$/.test(entry.name) || entry.name.endsWith(".d.ts")) return [];
        return [full];
    });
}

const catalogueGames = games().filter((game) => game.kind === "catalogue");
const ids = new Set([...catalogueGames.map((game) => game.id), ...games().flatMap((game) => game.sources.map((source) => source.id))]);
const sourceConstants = new Set(games().flatMap((game) => game.sources.map((source) => source.id)));
/** The registrable part of every host a source declares and of every source's site ("cards.scryfall.io" → "scryfall.io") */
const hosts = new Set(games().flatMap((game) => game.sources.flatMap((source) => [...source.hosts, new URL(source.site).hostname]))
    .map((host) => host.split(".").slice(-2).join(".")));
/** The folders of the data code of one source each ("data/scryfall"): only its game's module asks there */
const dataFolders = fs.readdirSync(path.join(srcRoot, "data"), { withFileTypes: true }).filter((entry) => entry.isDirectory() && ids.has(entry.name)).map((entry) => entry.name);
const moduleFolders = fs.readdirSync(gameFolder("")).filter((name) => fs.existsSync(path.join(gameFolder(name), "description.ts")));

interface Place {
    file: string;
    line: number;
    what: string;
}

function placesIn(file: string, text = fs.readFileSync(file, "utf-8")): Place[] {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const places: Place[] = [];
    const at = (node: ts.Node, what: string) => {
        places.push({ file: path.relative(srcRoot, file).replace(/\\/g, "/"), line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, what });
    };

    const visit = (node: ts.Node) => {
        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
            const from = node.moduleSpecifier.text;
            if (moduleFolders.some((folder) => new RegExp(`(^|/)games/${folder}(/|$)`).test(from))) at(node, `import of one game's module: ${from}`);
            else if (dataFolders.some((folder) => new RegExp(`(^|/)data/${folder}(/|$)`).test(from))) at(node, `import of one source's data: ${from}`);
            return;
        }
        if (ts.isIdentifier(node)) {
            if (ids.has(node.text)) at(node, `the name ${node.text}`);
            else if (FIRST_GAME_STAND_INS.has(node.text)) at(node, `${node.text} (stands for the first game)`);
            return;
        }
        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
            if (ids.has(node.text)) at(node, `"${node.text}"`);
            else if ([...hosts].some((host) => node.text.includes(host))) at(node, `host in "${node.text.slice(0, 60)}"`);
        } else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node) || ts.isJsxText(node)) {
            if ([...hosts].some((host) => node.text.includes(host))) at(node, `host in "${node.text.trim().slice(0, 60)}"`);
        } else if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "ImageSource") {
            const constant = node.name.text.toLowerCase();
            if (sourceConstants.has(constant)) at(node, `ImageSource.${node.name.text}`);
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return places;
}

describe("nothing outside the game modules knows which game it is", () => {
    const places = guardedFiles(srcRoot).flatMap((file) => placesIn(file));
    const counted: Record<string, number> = {};
    for (const place of places) counted[place.file] = (counted[place.file] ?? 0) + 1;

    if (process.env.UPDATE_GUARD) {
        // Lower the record to what is there now: a number never rises here, a file is never added
        const first = Object.keys(recorded).length === 0;
        const lowered: Record<string, number> = {};
        for (const file of Object.keys(first ? counted : recorded).sort()) {
            const now = Math.min(counted[file] ?? 0, first ? Infinity : recorded[file]);
            if (now > 0) lowered[file] = now;
        }
        fs.writeFileSync(RECORD_FILE, `${JSON.stringify(lowered, null, 2)}\n`);
        for (const file of Object.keys(recorded)) delete recorded[file];
        Object.assign(recorded, lowered);
    }

    it("no file names a game or a catalogue in more places than it did", () => {
        const more = Object.keys(counted).filter((file) => counted[file] > (recorded[file] ?? 0)).sort();
        const report = more.map((file) => {
            const lines = places.filter((place) => place.file === file).map((place) => `      line ${place.line}: ${place.what}`).join("\n");
            return `  ${file}: ${counted[file]} place(s), ${recorded[file] ?? 0} recorded\n${lines}`;
        }).join("\n");
        expect(more, `A game or a catalogue is named in more places than before. Ask the registry (games/registry.ts) instead.\n${report}`).toEqual([]);
    });

    it("a file that names them in fewer places has its number lowered, so they cannot come back", () => {
        const fewer = Object.keys(recorded).filter((file) => (counted[file] ?? 0) < recorded[file]).sort()
            .map((file) => `${file}: ${counted[file] ?? 0} now, ${recorded[file]} recorded`);
        expect(fewer, "Lower the record: UPDATE_GUARD=1 npx vitest run --project client src/games/guard.test.ts").toEqual([]);
    });

    it("every file on the record says why in one line, and no reason is left for a file that is off it", () => {
        expect(Object.keys(WHY).sort()).toEqual(Object.keys(recorded).sort());
        for (const [file, why] of Object.entries(WHY)) {
            expect(why.length, file).toBeGreaterThan(20);
            expect(why, file).not.toContain("\n");
        }
    });

    it("the record holds no file twice and no file without places", () => {
        expect(Object.values(recorded).every((count) => Number.isInteger(count) && count > 0)).toBe(true);
        expect(Object.keys(recorded).every((file) => !file.includes("\\") && !file.startsWith("games/"))).toBe(true);
    });

    it("sees what it is meant to see", () => {
        // A text that names each kind of thing is found to: the guard does not pass because it is blind
        const game = gameModule(DEFAULT_GAME);
        const source = game.sources[0];
        const constant = Object.keys({ Scryfall: 1, MPC: 1, TCGdex: 1 }).find((name) => name.toLowerCase() === source.id) ?? "Scryfall";
        const text = [
            `import { x } from "@/games/${moduleFolders[0]}";`,
            `export const a = card.game === "${game.id}";`,
            `export const b = source === ImageSource.${constant};`,
            `export const c = "https://${source.hosts[0]}/picture.png";`,
            `export const d = \`${source.id}\`;`,
            `export const e = <a href={site}>see ${new URL(source.site).hostname}</a>;`,
            `import { y } from "@/data/${dataFolders[0]}/http";`,
            `import { z } from "../data/${dataFolders[0]}";`,
        ].join("\n");
        const found = placesIn(path.join(srcRoot, "probe.tsx"), text).map((place) => place.what);
        expect(found).toHaveLength(8);
        expect(dataFolders.length).toBeGreaterThan(0);
        expect(found.filter((what) => what.startsWith("import of one source's data"))).toHaveLength(2);

        // Names and stand-ins, which are not strings
        const quiet = [
            `export const f = { ${game.id}: 1, other: 2 };`,
            `export const g = preferences?.${game.id}?.favoriteSets;`,
            `export const h = game === DEFAULT_GAME;`,
            `export const i = resolvesListsDirectly(game) ? 1 : 2;`,
            `export const j = hasSecondArtTab(game);`,
            `export interface K { ${source.id}?: string }`,
            `export const ${source.id} = 1;`,
        ].join("\n");
        const names = placesIn(path.join(srcRoot, "probe.ts"), quiet).map((place) => place.what);
        expect(names).toEqual([
            `the name ${game.id}`,
            `the name ${game.id}`,
            "DEFAULT_GAME (stands for the first game)",
            "resolvesListsDirectly (stands for the first game)",
            "hasSecondArtTab (stands for the first game)",
            `the name ${source.id}`,
            `the name ${source.id}`,
        ]);
        // A longer name that only contains an id is not one
        expect(placesIn(path.join(srcRoot, "probe.ts"), `export const applyTo${constant} = ${game.id}Cards.length + my${constant}Id;`)).toEqual([]);
        expect(found[0]).toContain("import of one game's module");
        expect(found).toContain(`"${game.id}"`);
        expect(found).toContain(`ImageSource.${constant}`);
        expect(found.filter((what) => what.startsWith("host in"))).toHaveLength(2);
        expect(found).toContain(`"${source.id}"`);

        // And says nothing about a text that asks the registry
        const clean = `import { gameModule } from "@/games/registry";\nexport const name = gameModule(game).name;`;
        expect(placesIn(path.join(srcRoot, "probe.ts"), clean)).toEqual([]);
    });
});

/** The source files of the modules and of what they share, tests and test helpers left out. */
function moduleFiles(folder = gameFolder("")): string[] {
    return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(folder, entry.name);
        if (entry.isDirectory()) return entry.name === "fixtures" ? [] : moduleFiles(full);
        return /\.tsx?$/.test(entry.name) && !/\.(test|testutil)\.tsx?$/.test(entry.name) ? [full] : [];
    });
}

/** Constructors that run what they are given, or load a script from where they are told */
const RUNNERS = new Set(["Function", "Worker", "SharedWorker", "Blob"]);
const RUNNING_CALLS = new Set(["eval", "Function", "importScripts", "execScript"]);
/** Files that may know the folder of a game they are not in: the two lists of the games, and what reads data saved before games were stored */
const MAY_NAME_A_GAME = new Set(["registry.ts", "descriptions.ts", "legacy.ts"]);
/** What the reader of a catalogue may bring into the worker it runs in */
const FOR_A_BULK_FILE = /^(\.\.\/)+games\/shared\/(literals|names)$|^\.\.\/shared\/(literals|names)$/;

/** What a file of the modules does that none may do. `file` is its path in games/, with "/". */
function forbiddenIn(file: string, text: string): string[] {
    const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const found: string[] = [];
    const at = (node: ts.Node, what: string) => found.push(`${file}:${tree.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${what}`);
    const [own] = file.split("/");
    const inGame = file.includes("/") && moduleFolders.includes(own);

    const imported = (node: ts.Node, from: string, typeOnly: boolean) => {
        const resolved = from.startsWith(".") ? path.posix.normalize(path.posix.join("games", path.posix.dirname(file), from)) : from.replace(/^@\//, "");
        const other = moduleFolders.find((folder) => folder !== own && (resolved === `games/${folder}` || resolved.startsWith(`games/${folder}/`)));
        if (other && !MAY_NAME_A_GAME.has(file)) at(node, `imports another game's folder: ${from}`);
        if (inGame && /\/bulk\.ts$/.test(file) && !typeOnly && !FOR_A_BULK_FILE.test(from) && resolved !== `games/${own}/description`) {
            at(node, `brings into the worker more than reading needs: ${from}`);
        }
        if (/^(https?:|data:|blob:|\/\/)/.test(from)) at(node, `loads code from an address: ${from}`);
    };

    const visit = (node: ts.Node) => {
        if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
            const typeOnly = ts.isImportDeclaration(node)
                ? node.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword
                    || (!!node.importClause?.namedBindings && !node.importClause.name && ts.isNamedImports(node.importClause.namedBindings)
                        && node.importClause.namedBindings.elements.length > 0 && node.importClause.namedBindings.elements.every((one) => one.isTypeOnly))
                : node.isTypeOnly;
            imported(node, node.moduleSpecifier.text, typeOnly);
        } else if (ts.isCallExpression(node)) {
            const callee = node.expression;
            const [argument] = node.arguments;
            if (callee.kind === ts.SyntaxKind.ImportKeyword) {
                if (!argument || !ts.isStringLiteral(argument) || !/^(\.|@\/)/.test(argument.text)) at(node, "import() of something other than a file of the app");
                else imported(node, argument.text, false);
            }
            const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : "";
            if (RUNNING_CALLS.has(name)) at(node, `runs text as code: ${name}()`);
            if ((name === "setTimeout" || name === "setInterval") && argument && (ts.isStringLiteralLike(argument) || ts.isTemplateExpression(argument))) at(node, `runs text as code: ${name}("…")`);
            if (name === "createElement" && argument && ts.isStringLiteralLike(argument) && argument.text.toLowerCase() === "script") at(node, "makes a script element");
            if (name === "insertAdjacentHTML" || (name === "write" && callee.getText(tree).startsWith("document."))) at(node, `writes markup: ${name}()`);
        } else if (ts.isNewExpression(node)) {
            const name = ts.isIdentifier(node.expression) ? node.expression.text : ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : "";
            if (RUNNERS.has(name)) at(node, `makes a ${name}`);
        } else if (ts.isPropertyAccessExpression(node) && (node.name.text === "innerHTML" || node.name.text === "outerHTML")) {
            at(node, `writes markup: ${node.name.text}`);
        }
        ts.forEachChild(node, visit);
    };
    visit(tree);
    return found;
}

describe("what a game's module may not do", () => {
    const relative = (file: string) => path.relative(gameFolder(""), file).replace(/\\/g, "/");
    /** The worker that reads the catalogues is the store's, and the only one */
    const isTheStore = (file: string) => relative(file) === "shared/openBulk.ts";

    it("runs nothing that was downloaded, reaches into no other game, and keeps its catalogue's reader small", () => {
        const files = moduleFiles();
        expect(files.length).toBeGreaterThan(10);
        expect(files.flatMap((file) => forbiddenIn(relative(file), fs.readFileSync(file, "utf-8")).filter((what) => !(isTheStore(file) && what.endsWith("makes a Worker"))))).toEqual([]);
    });

    it("sees each of these when it is there", () => {
        const [one, two] = moduleFolders;
        const cases: [file: string, text: string, what: RegExp][] = [
            [`${one}/index.ts`, "eval(text);", /runs text as code: eval/],
            [`${one}/index.ts`, "globalThis.eval(text);", /runs text as code: eval/],
            [`${one}/index.ts`, "const run = new Function(text);", /makes a Function/],
            [`${one}/index.ts`, "Function(text)();", /runs text as code: Function/],
            [`${one}/bulk.ts`, "importScripts(address);", /runs text as code: importScripts/],
            [`${one}/index.ts`, "await import(address);", /import\(\) of something other/],
            [`${one}/index.ts`, "await import(`https://x.example/${id}.js`);", /import\(\) of something other/],
            [`${one}/index.ts`, `await import("https://x.example/cards.js");`, /import\(\) of something other/],
            [`${one}/index.ts`, `import cards from "https://x.example/cards.js";`, /loads code from an address/],
            [`${one}/index.ts`, `document.createElement("script").src = address;`, /makes a script element/],
            [`${one}/index.ts`, "new Worker(URL.createObjectURL(blob));", /makes a Worker/],
            [`${one}/index.ts`, "new Blob([text]);", /makes a Blob/],
            [`${one}/index.ts`, `setTimeout("go()", 1);`, /runs text as code: setTimeout/],
            [`${one}/index.ts`, "box.innerHTML = text;", /writes markup: innerHTML/],
            [`${one}/index.ts`, `import { x } from "../${two}";`, /imports another game's folder/],
            [`${one}/index.ts`, `import type { X } from "@/games/${two}/description";`, /imports another game's folder/],
            [`${one}/index.ts`, `export { x } from "../${two}/list";`, /imports another game's folder/],
            [`${one}/index.ts`, `const other = await import("../${two}/list");`, /imports another game's folder/],
            ["shared/names.ts", `import { x } from "../${two}/list";`, /imports another game's folder/],
            [`${one}/bulk.ts`, `import { db } from "@/db";`, /brings into the worker/],
            [`${one}/bulk.ts`, `import "../shared/openBulk";`, /brings into the worker/],
            [`${one}/bulk.ts`, `import { line } from "./list";`, /brings into the worker/],
        ];
        for (const [file, text, what] of cases) {
            const found = forbiddenIn(file, text);
            expect(found, text).toHaveLength(1);
            expect(found[0], text).toMatch(what);
        }
    });

    it("says nothing of what is allowed", () => {
        const [one, two] = moduleFolders;
        const cases: [file: string, text: string][] = [
            [`${one}/index.ts`, `import { list } from "./list";\nimport { failure } from "../shared/failures";\nimport type { Catalogue } from "../types";`],
            [`${one}/index.ts`, `const more = await import("./later");\nsetTimeout(() => go(), 1);`],
            [`${one}/bulk.ts`, `import type { BulkRules } from "../types";\nimport { readLiterals } from "../shared/literals";\nimport { type A } from "@/db";\nimport { ${one.toUpperCase()} } from "./description";`],
            ["registry.ts", `import { x } from "./${two}";`],
            ["legacy.ts", `import { X } from "./${two}/description";`],
        ];
        for (const [file, text] of cases) expect(forbiddenIn(file, text), text).toEqual([]);
    });
});
