/**
 * General interface text names no game and no picture service: their names
 * appear only where they come from a game's module, as the thing chosen.
 *
 * Reads every source file of the client outside the game modules (and the
 * first game's own data module) and collects what a person reads: JSX text,
 * the user-facing attributes of elements (placeholder, title, aria-label…)
 * and the label-like fields of objects (label, description, hint, message…).
 * None may contain the name of a registered game or picture source, or of a
 * site a game imports lists from. The names come from the registry, so a new
 * game is checked as soon as it is registered. The page's title and metadata
 * and the installed app's description are checked too.
 */
import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import ts from "typescript";
import { DEFAULT_GAME, gameModule, games } from "@/games/registry";

const srcRoot = path.resolve(__dirname, "..");
const clientRoot = path.resolve(srcRoot, "..");

/** Folders not read: the modules themselves, the first game's data module, tests' and developers' own tools */
const NOT_READ = ["games", path.join("data", "scryfall"), "test", "dev"].map((folder) => path.join(srcRoot, folder) + path.sep);

/**
 * Files whose text is still about one game. There is none: the art window and
 * its filter bars take their words from the modules. Nothing is to be added.
 */
const LEFT_FOR_NEXT_STAGE: string[] = [];

const USER_FACING_ATTRIBUTES = new Set(["placeholder", "title", "aria-label", "alt", "label", "sublabel", "content", "description", "tooltip"]);
const USER_FACING_FIELDS = new Set(["label", "description", "placeholder", "title", "hint", "message", "contents", "heading", "text", "sublabel"]);

/** Every name a general text must not contain: games with cards to search, picture sources and list sites, with the short forms each says it has */
function forbiddenNames(): string[] {
    const said = games()
        .filter((game) => game.kind === "catalogue")
        .flatMap((game) => [
            game.name, ...(game.knownAs ?? []),
            ...game.sources.flatMap((source) => [source.name, ...(source.shortName ? [source.shortName] : [])]),
            ...game.capabilities.listImporters.map((site) => site.name),
        ]);
    const plain = (name: string) => name.normalize("NFD").replace(/[̀-ͯ]/g, "");
    return [...new Set(said.flatMap((name) => [name, plain(name)]))];
}

const names = forbiddenNames();
/** The full names alone: a string holding one as a word is a name written into the code, wherever it is shown */
const fullNames = [...new Set(games().filter((game) => game.kind === "catalogue")
    .flatMap((game) => [game.name, ...game.sources.map((source) => source.name), ...game.capabilities.listImporters.map((site) => site.name)]))];
const fullNameRe = new RegExp(`(^|[^\\p{L}\\p{N}])(${fullNames.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?=$|[^\\p{L}\\p{N}])`, "u");
const nameRe = new RegExp(`(^|[^\\p{L}\\p{N}])(${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?=$|[^\\p{L}\\p{N}])`, "u");

function readFiles(folder: string): string[] {
    return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(folder, entry.name);
        if (entry.isDirectory()) return NOT_READ.includes(full + path.sep) || entry.name.startsWith(".") ? [] : readFiles(full);
        if (!/\.tsx?$/.test(entry.name) || /\.(test|testutil)\.tsx?$/.test(entry.name) || entry.name.endsWith(".d.ts")) return [];
        return [full];
    });
}

interface Text {
    file: string;
    line: number;
    text: string;
}

/** Every string of a file that holds a full name, but in what is only logged or imported. */
function namesWrittenIn(file: string, source = fs.readFileSync(file, "utf-8")): Text[] {
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const found: Text[] = [];
    const logged = (node: ts.Node) => {
        for (let up = node.parent; up; up = up.parent) {
            if (ts.isCallExpression(up)) {
                const callee = up.expression.getText(tree);
                if (/^console\.|(^|\.)debugLog$/.test(callee)) return true;
            }
            if (ts.isImportDeclaration(up) || ts.isExportDeclaration(up)) return true;
        }
        return false;
    };
    const visit = (node: ts.Node) => {
        const text = ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node) || ts.isJsxText(node)
            ? node.text : null;
        if (text && fullNameRe.test(text) && !logged(node)) {
            found.push({ file: path.relative(srcRoot, file).replace(/\\/g, "/"), line: tree.getLineAndCharacterOfPosition(node.getStart()).line + 1, text: text.trim() });
        }
        ts.forEachChild(node, visit);
    };
    visit(tree);
    return found;
}

/** The texts of a file a person reads. */
function textsIn(file: string, source = fs.readFileSync(file, "utf-8")): Text[] {
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const found: Text[] = [];
    const add = (node: ts.Node, text: string) => {
        if (text.trim()) found.push({ file: path.relative(srcRoot, file).replace(/\\/g, "/"), line: tree.getLineAndCharacterOfPosition(node.getStart()).line + 1, text: text.trim() });
    };
    /** The literal parts of an expression that ends up as text: strings, template parts, both sides of a condition */
    const literalParts = (node: ts.Node | undefined): void => {
        if (!node) return;
        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) add(node, node.text);
        else if (ts.isTemplateExpression(node)) {
            add(node.head, node.head.text);
            node.templateSpans.forEach((span) => add(span.literal, span.literal.text));
        } else if (ts.isConditionalExpression(node)) {
            literalParts(node.whenTrue);
            literalParts(node.whenFalse);
        } else if (ts.isParenthesizedExpression(node) || ts.isJsxExpression(node)) literalParts(node.expression);
        else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
            literalParts(node.left);
            literalParts(node.right);
        }
    };
    const visit = (node: ts.Node) => {
        if (ts.isJsxText(node)) add(node, node.text);
        else if (ts.isJsxExpression(node) && node.parent && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) literalParts(node.expression);
        else if (ts.isJsxAttribute(node) && USER_FACING_ATTRIBUTES.has(node.name.getText(tree))) literalParts(node.initializer);
        else if (ts.isPropertyAssignment(node) && USER_FACING_FIELDS.has(node.name.getText(tree).replace(/["']/g, ""))) literalParts(node.initializer);
        ts.forEachChild(node, visit);
    };
    visit(tree);
    return found;
}

describe("general interface text names no game and no picture service", () => {
    const files = readFiles(srcRoot);
    // What a person reads that names a game, and every name written into the code (shown from a variable later)
    const naming = [
        ...files.flatMap((file) => textsIn(file)).filter((text) => nameRe.test(text.text)),
        ...files.flatMap((file) => namesWrittenIn(file)),
    ];
    const leftForNextStage = (text: Text) => LEFT_FOR_NEXT_STAGE.includes(text.file);

    it("knows every name of the games it began with, long and short", () => {
        expect(names).toEqual(expect.arrayContaining([
            "Magic: The Gathering", "Magic", "Scryfall", "MPC Autofill", "MPC", "Pokémon", "Pokemon", "TCGdex", "Archidekt", "Moxfield",
        ]));
    });

    it("names none in the interface's own text", () => {
        expect(naming.filter((text) => !leftForNextStage(text)).map((text) => `${text.file}:${text.line} "${text.text}"`)).toEqual([]);
    });

    it("keeps the files left for the next stage on their list only while they still need to be", () => {
        for (const file of LEFT_FOR_NEXT_STAGE) {
            expect(fs.existsSync(path.join(srcRoot, file)), `${file} no longer exists: take it off the list`).toBe(true);
            expect(naming.some((text) => text.file === file), `${file} names no game any more: take it off the list`).toBe(true);
        }
    });

    it("gives the page a title and a description that name no game, and so does the installed app", () => {
        const html = fs.readFileSync(path.join(clientRoot, "index.html"), "utf-8");
        const head = [...html.matchAll(/<title>([^<]*)<\/title>|content="([^"]*)"/g)].map((m) => m[1] ?? m[2]);
        expect(head).toContain("Deckcut — Print-ready card sheets for any game");
        for (const text of head) expect(text, text).not.toMatch(nameRe);
        expect(html).not.toMatch(/\bMTG\b|\bproxy\b|\bproxies\b/i);
        const manifest = fs.readFileSync(path.join(clientRoot, "vite.config.ts"), "utf-8").match(/description:\s*"([^"]*)"/)?.[1];
        expect(manifest).toBe("Print-ready card sheets");
    });

    it("sees what it is meant to see", () => {
        // Each kind of text that names a game is found: the check does not pass because it is blind
        const game = gameModule(DEFAULT_GAME);
        const probe = [
            `export const a = <p>Cards from ${game.name}</p>;`,
            `export const b = <input placeholder="Search ${game.sources[0].name}..." />;`,
            `export const c = { label: "With ${game.sources[0].name.split(" ")[0]} ids", description: "x" };`,
            `export const d = <span title={on ? "Open ${game.name}" : "Close"} />;`,
            `export const e = <p>{\`Pictures of ${game.sources[0].name}\`}</p>;`,
        ].join("\n");
        const found = textsIn(path.join(srcRoot, "probe.tsx"), probe).filter((text) => nameRe.test(text.text));
        expect(found).toHaveLength(5);
        // A full name kept in a variable and shown later is found too; one only logged is not
        const kept = `const group = origin === "x" ? "${game.sources[0].name}" : "Other";\nconsole.warn("[${game.sources[0].name}] slow");`;
        expect(namesWrittenIn(path.join(srcRoot, "probe.ts"), kept).map((text) => text.line)).toEqual([1]);
        // And says nothing about code that is not text, nor about a name that comes from the module
        const clean = [
            `export const a = card.source === "x" ? <p>{module.name}</p> : null;`,
            `export const b = <div className="Scryfall" data-x="${game.name}" />;`,
            `export const c = { id: "${game.id}", label: \`Pictures: \${source.name}\` };`,
        ].join("\n");
        expect(textsIn(path.join(srcRoot, "probe.tsx"), clean).filter((text) => nameRe.test(text.text))).toEqual([]);
        expect(namesWrittenIn(path.join(srcRoot, "probe.ts"), `const key = "darkenApplyTo${game.sources[0].name.split(" ")[0]}";`)).toEqual([]);
    });
});
