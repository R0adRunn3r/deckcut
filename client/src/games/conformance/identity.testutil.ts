/**
 * Who a game says it is: its identity, its picture sources, its filters and
 * sorts, what the interface can offer for it, and its isolation.
 */
import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { CARD_SIZE_PRESET_IDS } from "@/helpers/cardSize";
import { gameIdentities } from "../descriptions";
import { games } from "../registry";
import { ruleAccepts } from "../../../../shared/relay/match";
import type { PictureSourceInfo, TextWithLinks } from "../types";
import { FIRST_TWO, sourceFiles, type ConformanceSetup } from "./setup.testutil";

/** Page filters and sorts with controls, scales or symbols made for one of the first two games. */
const RESERVED_FILTERS = ["manaValue", "colors", "cardTypes", "energyType", "matchType"];
const RESERVED_SORTS = ["type", "cmc", "color", "rarity"];
/** The controls the bar over a catalogue's pictures has, and what its sorts can go by */
const WINDOW_CONTROLS = ["set-list", "choice", "toggle", "chips"];
const WINDOW_SORT_FIELDS = ["released", "name", "setName"];

/**
 * Addresses near one the source gives that no rule of its own may let through:
 * a folder more, another kind of file, a query. A rule that takes them would
 * have the relay fetch whatever else the host has.
 */
export function letThrough(source: Pick<PictureSourceInfo, "relay">, address: string): string[] {
    const rules = (source.relay ?? []).filter((rule) => rule.gives === "picture");
    const { origin, pathname, search } = new URL(address);
    const [folder, file] = [pathname.slice(0, pathname.lastIndexOf("/") + 1), pathname.slice(pathname.lastIndexOf("/") + 1)];
    const near = [
        `${origin}${folder}another/${file}${search}`,
        `${origin}${pathname}/another${search}`,
        `${origin}${folder}${file.replace(/\.[^.]*$/, "")}.html${search}`,
        `${origin}${pathname}.html${search}`,
        `${origin}${pathname}${search ? `${search}&` : "?"}another=1`,
    ];
    return near.filter((one) => rules.some((rule) => ruleAccepts(rule, one)));
}

const plain = (text: TextWithLinks) => text.map((part) => (typeof part === "string" ? part : part.label)).join("");

export function describeIdentity(setup: ConformanceSetup): void {
    const { module } = setup;
    const catalogue = module.catalogue;
    const isNew = module.kind === "catalogue" && !FIRST_TWO.includes(module.id);

    describe("identity", () => {
        it("has an id that is a plain lower-case word, unique among the games, and a name", () => {
            expect(module.id).toMatch(/^[a-z][a-z0-9-]*$/);
            expect(games().filter((game) => game.id === module.id)).toHaveLength(1);
            expect(module.name.trim()).not.toBe("");
        });

        it("is listed as plain data with the same identity", () => {
            const identity = gameIdentities().find((game) => game.id === module.id);
            expect(identity).toBeDefined();
            expect(identity?.name).toBe(module.name);
            expect(identity?.kind).toBe(module.kind);
            expect(identity?.usualCardSize).toBe(module.usualCardSize);
            expect(identity?.sources.map((s) => s.id)).toEqual(module.sources.map((s) => s.id));
        });

        it("has a usual card size that is a preset, or none exactly when it is the own game", () => {
            if (module.kind === "own") {
                expect(module.usualCardSize).toBeNull();
            } else {
                expect(module.usualCardSize).not.toBeNull();
                expect(CARD_SIZE_PRESET_IDS).toContain(module.usualCardSize);
                expect(module.usualCardSize).not.toBe("custom");
            }
        });

        it("has no catalogue, no list and no sources when it is the own game; all three otherwise", () => {
            if (module.kind === "own") {
                expect(module.catalogue).toBeUndefined();
                expect(module.list).toBeUndefined();
                expect(module.sources).toEqual([]);
                expect(module.capabilities).toEqual({
                    tokens: false, twoFaced: false, languages: [], printingOptions: [], listImporters: [], pictureListImport: null, tips: [],
                });
            } else {
                expect(module.catalogue).toBeDefined();
                expect(module.list).toBeDefined();
                expect(module.sources.length).toBeGreaterThan(0);
            }
        });

        it("says what must be said about it, or why nothing is", () => {
            const { notices } = module;
            if ("none" in notices) {
                expect(notices.none.trim()).not.toBe("");
                return;
            }
            for (const text of [notices.pictures, notices.about]) {
                expect(plain(text).trim()).not.toBe("");
                expect(plain(text)).not.toContain("\n");
                for (const part of text) if (typeof part !== "string") expect(part.url).toMatch(/^https:\/\//);
            }
            // The line in a page's margin is drawn with the PDF's own font: plain letters, and short
            if (notices.sheet !== undefined) expect(notices.sheet).toMatch(/^[\x20-\x7e]{1,60}$/);
        });

        it("gives the short forms people use for it, none of them empty or a word of another game's name", () => {
            const others = games().filter((game) => game.id !== module.id).map((game) => game.name);
            for (const short of module.knownAs ?? []) {
                expect(short.trim().length).toBeGreaterThanOrEqual(3);
                for (const name of others) expect(name).not.toContain(short);
            }
        });

        it("only the first two games take the first of several cards that share a name", () => {
            if (isNew) {
                expect(catalogue?.sharedNames).toBe("ask");
                expect(typeof catalogue?.choices).toBe("function");
                // The window would apply its own guess to a card that waits for the person
                expect(catalogue?.closest).toBeUndefined();
            }
        });
    });

    describe("picture sources", () => {
        it("each has an id no other game uses, a name, an https site, one line of what it is good for", () => {
            const everySource = games().flatMap((game) => game.sources.map((source) => source.id));
            for (const source of module.sources) {
                expect(source.id).toMatch(/^[a-z][a-z0-9-]*$/);
                expect(everySource.filter((id) => id === source.id)).toHaveLength(1);
                expect(source.name.trim()).not.toBe("");
                expect(source.site).toMatch(/^https:\/\//);
                expect(source.goodFor.trim()).not.toBe("");
                expect(source.goodFor).not.toContain("\n");
                expect(["none", "built-in"]).toContain(source.bleed);
                expect(["catalogue", "community"]).toContain(source.group);
                expect(typeof source.needsServer).toBe("boolean");
                if (source.shortName !== undefined) {
                    expect(source.shortName.trim()).not.toBe("");
                    expect(source.shortName.length).toBeLessThan(source.name.length);
                }
            }
        });

        it("the first source is one the browser can use without the Deckcut server", () => {
            if (module.sources.length > 0) expect(module.sources[0].needsServer).toBe(false);
        });

        it("are one of the game's catalogue, then at most one of pictures people share", () => {
            if (module.kind === "own") return;
            expect(module.sources[0].group).toBe("catalogue");
            expect(module.sources.slice(1).map((source) => source.group)).toEqual(module.sources.length > 1 ? ["community"] : []);
        });

        it("name every host their pictures are at, and give well-formed relay rules for each host that needs them", () => {
            for (const source of module.sources) {
                for (const host of source.hosts) expect(host).toMatch(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/);
                if (source.group === "catalogue") expect(source.hosts.length).toBeGreaterThan(0);
                if (source.relay) {
                    // Its card data may be at another host; that needs a rule of its own
                    expect([...new Set(source.relay.filter((rule) => rule.gives === "picture").map((rule) => rule.host))].sort()).toEqual([...source.hosts].sort());
                    expect(source.relay.filter((rule) => rule.gives === "text")).toEqual([]);
                }
            }
            const rules = [...module.sources, ...module.capabilities.listImporters].flatMap((what) => what.relay ?? []);
            for (const rule of rules) {
                expect(rule.host).toMatch(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/);
                for (const expression of [rule.path, ...Object.values(rule.query ?? {})]) {
                    expect(expression, "an expression that is not anchored lets other addresses through").toMatch(/^\^.*\$$/);
                    expect(() => new RegExp(expression)).not.toThrow();
                }
                expect(rule.maxBytes).toBeGreaterThan(0);
                expect(rule.maxBytes).toBeLessThanOrEqual(32 * 1024 * 1024);
                expect(!!rule.extract, "a page is only ever reduced to what is looked for in it").toBe(rule.gives === "text");
                // A rule must not take the root of its host, whatever its expressions say
                expect(ruleAccepts(rule, `https://${rule.host}/`)).toBe(false);
            }
        });

        it("has relay rules for its pictures that take those and nothing beside them", () => {
            for (const { address } of setup.pictureSizes ?? []) {
                const source = module.sources.find((one) => one.owns(address));
                if (!source?.relay) continue;
                const addresses = [address, ...(source.alternatives?.(address) ?? [])];
                expect(addresses.flatMap((one) => letThrough(source, one)), "addresses the source never gives, and its rule takes").toEqual([]);
            }
        });

        it("does not take an upload, a card back or another source's picture for its own", () => {
            const notMine = [
                "cardback_builtin_blank",
                "a".repeat(64),
                `${"b".repeat(64)}-std`,
                "https://example.invalid/picture.png",
            ];
            for (const source of module.sources) {
                for (const id of notMine) expect(source.owns(id)).toBe(false);
            }
        });
    });

    describe("filters, sorts and what the interface can offer", () => {
        it("facets and sorts have unique ids and labels", () => {
            const lists = [module.pageFilters, module.pageSorts, ...module.sources.flatMap((s) => [s.filters, s.sorts])];
            for (const list of lists) {
                const ids = list.map((entry) => entry.id);
                expect(new Set(ids).size).toBe(ids.length);
                for (const entry of list) expect(entry.label.trim()).not.toBe("");
            }
        });

        it("the facets of the art window say everything their control shows", () => {
            for (const facet of module.sources.flatMap((source) => source.filters)) {
                const options = facet.options === "from-results" ? [] : facet.options;
                const values = options.map((option) => option.value);
                expect(new Set(values).size, facet.id).toBe(values.length);
                for (const option of options) expect(option.label.trim(), facet.id).not.toBe("");

                if (facet.control === "toggle") {
                    // The wording while off and while on, each with what it means
                    expect(options, facet.id).toHaveLength(2);
                    for (const option of options) expect(option.description?.trim(), facet.id).toBeTruthy();
                    expect(typeof facet.keeps, facet.id).toBe("function");
                } else {
                    expect(facet.keeps, facet.id).toBeUndefined();
                }
                if (facet.control === "choice") {
                    expect(options.length, facet.id).toBeGreaterThanOrEqual(2);
                    for (const option of options) expect(option.description?.trim(), facet.id).toBeTruthy();
                    expect(values, facet.id).toContain(facet.initial);
                } else {
                    expect(facet.initial, facet.id).toBeUndefined();
                }
                // Only a choice can change what a search asks, and only of a catalogue that searches
                if (facet.scope === "search") {
                    expect(facet.control, facet.id).toBe("choice");
                    expect(typeof catalogue?.search, facet.id).toBe("function");
                }
            }
            for (const source of module.sources.filter((s) => s.group === "catalogue")) {
                // Only what the bar over a catalogue's pictures can draw and sort by
                for (const facet of source.filters) expect(WINDOW_CONTROLS, facet.id).toContain(facet.control);
                for (const sort of source.sorts) expect(WINDOW_SORT_FIELDS, sort.id).toContain(sort.field);
            }
            for (const source of module.sources) {
                // Each source has the first of its sorts to start from, in a direction
                for (const sort of source.sorts) expect(["asc", "desc"]).toContain(sort.firstDirection);
                expect(source.filters.filter((facet) => facet.control === "set-list").length).toBeLessThanOrEqual(1);
            }
        });

        it("a new game's page filters are chips, and none has the id of a filter or sort made for the first two games", () => {
            if (!isNew) return;
            for (const facet of module.pageFilters) {
                expect(facet.control, facet.id).toBe("chips");
                expect(RESERVED_FILTERS).not.toContain(facet.id);
            }
            for (const sort of module.pageSorts) expect(RESERVED_SORTS).not.toContain(sort.id);
        });

        it("the search's help is text with https links, and a list by name needs a search", () => {
            for (const part of catalogue?.searchHint ?? []) {
                if (typeof part === "string") continue;
                expect(part.label.trim()).not.toBe("");
                expect(part.url).toMatch(/^https:\/\//);
            }
            if (catalogue?.searchHint) expect(catalogue.searchHint.length).toBeGreaterThan(0);
            if (catalogue?.cardPictures === "name-search") expect(typeof catalogue.search).toBe("function");
            if (catalogue?.unfinished) {
                expect(catalogue.unfinished("")).toBe(false);
                expect(catalogue.unfinished("a plain name")).toBe(false);
            }
        });

        it("printing options, languages, importers and tips are well formed", () => {
            const caps = module.capabilities;
            const optionIds = caps.printingOptions.map((option) => option.id);
            expect(new Set(optionIds).size).toBe(optionIds.length);
            for (const option of caps.printingOptions) {
                expect(option.label.trim()).not.toBe("");
                expect(option.hint.trim()).not.toBe("");
                expect(typeof option.default).toBe("boolean");
            }
            const codes = caps.languages.map((language) => language.code);
            expect(new Set(codes).size).toBe(codes.length);
            for (const importer of caps.listImporters) {
                expect(importer.name.trim()).not.toBe("");
                expect(importer.site).toMatch(/^https:\/\//);
                expect(importer.matches("https://example.invalid/not-a-list")).toBe(false);
                expect(importer.matches("")).toBe(false);
            }
            if (caps.pictureListImport) {
                expect(caps.pictureListImport.label.trim()).not.toBe("");
                expect(caps.pictureListImport.description.trim()).not.toBe("");
            }
            for (const tip of caps.tips) expect(tip.segments.length).toBeGreaterThan(0);
        });

        it("says tokens and related cards together", () => {
            expect(!!catalogue?.related).toBe(module.capabilities.tokens);
            expect(!!catalogue?.tokens).toBe(module.capabilities.tokens);
        });
    });

    describe("isolation", () => {
        it("its files use no store, no component, no hook and no React", () => {
            const offenders: string[] = [];
            for (const file of sourceFiles(setup.folder)) {
                const text = fs.readFileSync(file, "utf-8");
                for (const match of text.matchAll(/from\s+["']([^"']+)["']/g)) {
                    const from = match[1];
                    if (/^@\/(store|components|hooks|pages)(\/|$)/.test(from) || /(^|\/)(store|components|hooks)\//.test(from) || from === "react" || from.startsWith("react/")) {
                        offenders.push(`${path.basename(file)}: ${from}`);
                    }
                }
            }
            expect(offenders).toEqual([]);
        });

        it("no text of the module names another game or another game's source", () => {
            const others = games().filter((game) => game.id !== module.id && game.kind === "catalogue");
            const foreign = others.flatMap((game) => [game.name, ...game.sources.map((source) => source.name)]);
            const texts = [
                module.name,
                module.list?.placeholder ?? "",
                ...(module.list?.formats.flatMap((format) => [format.label, ...format.examples]) ?? []),
                ...module.sources.flatMap((source) => [source.name, source.goodFor]),
                ...module.capabilities.printingOptions.flatMap((option) => [option.label, option.hint]),
                ...[...module.pageFilters, ...module.pageSorts].map((entry) => entry.label),
                ...module.sources.flatMap((source) => [...source.filters, ...source.sorts]).map((entry) => entry.label),
                ...module.sources.flatMap((source) => source.filters).flatMap((facet) => (facet.options === "from-results" ? [] : facet.options))
                    .flatMap((option) => [option.label, option.description ?? ""]),
                ...(module.catalogue?.searchHint ?? []).map((part) => (typeof part === "string" ? part : part.label)),
            ];
            for (const text of texts) {
                for (const name of foreign) expect(text).not.toContain(name);
            }
        });
    });
}
