/**
 * What the relay may fetch is what the games' modules declare. The relay cannot
 * read the modules (they need the app's own tools), so this test writes their
 * rules down for it, in shared/relay/rules.generated.ts, and fails when what is
 * written is no longer what they say. After a game or a rule changed:
 *   npm run relay:rules
 *
 * A rule for a host where anybody has files names a list of those it may
 * fetch. Only the relay needs it, and it can be long: it stands in a file of
 * its module that the app never reads, and is put into the rule here.
 */
import { afterEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { RELAY_RULES } from "../../../shared/relay/rules.generated";
import type { RelayRule } from "../../../shared/relay/types";
import { inventedModule } from "./invented/smallCatalogue.testutil";
import { gameFolder } from "./recordedAnswers.testutil";
import { addGameForTests, relayRules } from "./registry";

const FILE = path.resolve(gameFolder(""), "../../../shared/relay/rules.generated.ts");

const LISTS = import.meta.glob<{ only: readonly string[] }>("./*/relayOnly.ts", { eager: true });

/** The rules as the relay needs them: each that names a list has it. */
function forRelay(rules: readonly RelayRule[]): RelayRule[] {
    return rules.map((rule) => {
        if (!rule.listed) return rule;
        const only = LISTS[`./${rule.listed}/relayOnly.ts`]?.only;
        if (!only?.length) throw new Error(`The rule for ${rule.host} names a list, and there is no games/${rule.listed}/relayOnly.ts with one`);
        return { ...rule, only };
    });
}

function written(declared: readonly RelayRule[]): string {
    const rules = forRelay(declared);
    return [
        "/** What the relay may fetch, as the games' modules declare it. Written by `npm run relay:rules`: not to be changed by hand. */",
        "import type { RelayRule } from './types.js';",
        "",
        `export const RELAY_RULES: readonly RelayRule[] = ${JSON.stringify(rules, null, 2)};`,
        "",
    ].join("\n");
}

let remove: (() => void) | undefined;
afterEach(() => remove?.());

describe("the relay's rules", () => {
    it("are the ones the games declare", () => {
        if (process.env.UPDATE_RELAY_RULES) fs.writeFileSync(FILE, written(relayRules()));
        const now = fs.readFileSync(FILE, "utf-8").replace(/\r\n/g, "\n");
        expect(now, "The relay's rules are not the games' any more: run `npm run relay:rules`.").toBe(written(relayRules()));
    });

    it("are read by the relay as they were declared", () => {
        // The file was read before it could be written again in this run
        if (!process.env.UPDATE_RELAY_RULES) expect(RELAY_RULES).toEqual(forRelay(relayRules()));
    });

    it("have the list each of them names, and are not written without it", () => {
        for (const rule of forRelay(relayRules())) expect(!!rule.only, rule.host).toBe(!!rule.listed);
        const [rule] = relayRules();
        expect(() => written([{ ...rule, listed: "nowhere" }])).toThrow(/nowhere\/relayOnly\.ts/);
    });

    it("differ from the file as soon as a game brings its own", () => {
        const before = written(relayRules());
        remove = addGameForTests(inventedModule);
        const after = written(relayRules());
        expect(after).not.toBe(before);
        const list = after.slice(after.indexOf("= [") + 2, after.lastIndexOf(";"));
        expect(JSON.parse(list)).toEqual(forRelay(relayRules()));
    });
});
