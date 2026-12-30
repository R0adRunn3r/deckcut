/**
 * Pictures: the addresses a module gives are its own sources' and stay what
 * they are when a card stores them, the app loads them where the source allows
 * with a relay, with a server alone and with neither, and the files measured
 * there lie on the game's card.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cardSizePreset } from "@/helpers/cardSize";
import { classifyPicture } from "@/helpers/cardDimensions";
import { parseImageIdFromUrl } from "@/helpers/imageHelper";
import { loadPicture, type PictureContext } from "@/helpers/loadPicture";
import { turnFor } from "@/helpers/turnPicture";
import { ownerOfPicture } from "../descriptions";
import { games } from "../registry";
import type { GameModule, PictureSource, Printing } from "../types";
import { ruleAccepts } from "../../../../shared/relay/match";
import { printingsOf } from "./fields.testutil";
import { FIRST_TWO, collect, context, saveAnswers, serveAnswers, type ConformanceSetup } from "./setup.testutil";

/** What a site can have for loading pictures */
const SITES: readonly { has: string; context: PictureContext }[] = [
    { has: "a relay", context: { apiBase: "", serverAvailable: false, relayUrl: "https://relay.example/?url=" } },
    { has: "the server alone", context: { apiBase: "http://localhost:3001", serverAvailable: true, relayUrl: "http://localhost:3001/api/relay?url=" } },
    { has: "neither", context: { apiBase: "", serverAvailable: false, relayUrl: null } },
];

const facesOf = (print: Printing): (0 | 1)[] => (print.faces && print.faces.length > 1 ? [0, 1] : [0]);

/** What is wrong with the pictures of these printings: large and small, each face, and the other addresses of each. */
export function pictureProblems(module: GameModule, prints: readonly Printing[]): string[] {
    const everySource = games().flatMap((game) => game.sources);
    const problems = prints.flatMap((print) => {
        const which = `${print.name} (${print.ref.id})`;
        const source = module.sources.find((one) => one.id === print.ref.source);
        if (!source) return [`${which} is of a source the module does not have: ${print.ref.source}`];
        return facesOf(print).flatMap((face) => (["full", "thumb"] as const).flatMap((size) => {
            const address = source.pictureUrl(print, size, face);
            if (!address) return [`${which} has no picture (${size}, face ${face})`];
            return [address, ...(source.alternatives?.(address) ?? [])].flatMap((one) => {
                const url = URL.canParse(one) ? new URL(one) : null;
                if (url?.protocol !== "https:") return [`${which}: not an https address: ${one}`];
                const owners = everySource.filter((other) => other.owns(one)).map((other) => other.id);
                return [
                    ...(source.hosts.includes(url.hostname) ? [] : [`${which}: ${url.hostname} is not among the source's hosts`]),
                    ...(owners.join() === source.id ? [] : [`${which}: ${one} is taken for a picture of ${owners.join(" and ") || "no source"}`]),
                    ...(!source.relay || source.relay.some((rule) => rule.gives === "picture" && ruleAccepts(rule, one)) ? [] : [`${which}: no relay rule for pictures takes ${one}`]),
                ];
            });
        }));
    });
    return [...new Set(problems)];
}

export function describePictures(setup: ConformanceSetup): void {
    const { module } = setup;
    const { catalogue, list } = module;
    if (!catalogue || !list || !module.usualCardSize) return;
    const card = cardSizePreset(module.usualCardSize)!;
    const measured = setup.pictureSizes ?? [];

    describe("its pictures", () => {
        for (const { address, width, height } of measured) {
            it(`lie on the card: ${width} x ${height}, ${address}`, () => {
                const owner = ownerOfPicture(address);
                expect(owner?.game).toBe(module.id);
                const source = module.sources.find((s) => s.id === owner?.source)!;
                if (source.relay) expect(source.relay.some((rule) => ruleAccepts(rule, address))).toBe(true);
                expect(source.pictureId(source.pictureId(address))).toBe(source.pictureId(address));

                const [w, h] = turnFor(address, { width, height }, card) !== 0 ? [height, width] : [width, height];
                expect(classifyPicture(w, h, card, source.bleed === "built-in").shape).toBe(source.bleed === "built-in" ? "card-with-bleed" : "card");
            });
        }

        it("were measured for each of its sources", () => {
            const known = new Set(measured.map(({ address }) => ownerOfPicture(address)?.source));
            expect(module.sources.filter((source) => !known.has(source.id)).map((source) => source.id)).toEqual([]);
        });

        describe("as its catalogue gives them", () => {
            let unknown: string[] = [];
            beforeEach(async () => {
                await setup.reset?.();
                if (setup.recording) unknown = serveAnswers(setup).unknown;
            });
            afterAll(() => saveAnswers(setup));

            /** The printing a line gets. */
            const printingFor = async (line: string): Promise<Printing> => {
                const [result] = await collect(catalogue.resolve(list.read(line).lines, context()));
                expect(unknown).toEqual([]);
                if (result?.status !== "found") throw new Error(`"${line}" is ${result?.status ?? "no card"}`);
                return result.print;
            };
            const sourceOfPrint = (print: Printing) => module.sources.find((source) => source.id === print.ref.source)!;

            const lines = [...new Set([
                ...(setup.lines ?? []).flatMap((item) => (item.expect === "found" ? [item.line] : [])),
                ...[setup.twoFacedLine, setup.landscapeLine, setup.otherLanguage?.line].filter((line) => line !== undefined),
            ])];
            /** Every address the cards of the setup have a picture at: large and small, each face, and the other addresses of each */
            const addresses = async (): Promise<{ address: string; source: PictureSource }[]> => {
                const found = new Map<string, PictureSource>();
                for (const line of lines) {
                    const print = await printingFor(line);
                    const source = sourceOfPrint(print);
                    for (const face of facesOf(print)) {
                        for (const size of ["full", "thumb"] as const) {
                            const address = source.pictureUrl(print, size, face);
                            expect(address, `${line}, ${size}, face ${face}`).toBeTruthy();
                            for (const one of [address!, ...(source.alternatives?.(address!) ?? [])]) found.set(one, source);
                        }
                    }
                }
                return [...found].map(([address, source]) => ({ address, source }));
            };

            it("are there for every printing, at https addresses of a declared host, its source's alone, and taken by the source's own rule for pictures", async () => {
                const prints = await printingsOf(setup);
                expect(prints.length).toBeGreaterThan(0);
                expect(unknown).toEqual([]);
                expect(pictureProblems(module, prints)).toEqual([]);
            });

            it("are still theirs as a card stores them", async () => {
                for (const { address, source } of await addresses()) {
                    const stored = parseImageIdFromUrl(address);
                    expect(stored).toBe(source.pictureId(address));
                    expect(ownerOfPicture(stored)).toEqual({ game: module.id, source: source.id });
                    // Only the first two games' stored addresses were ever shortened
                    if (!FIRST_TWO.includes(module.id)) expect(stored).toBe(address);
                }
            });

            for (const { has, context: site } of SITES) {
                it(`are loaded where their source allows, with ${has}`, async () => {
                    const all = await addresses();
                    const usualFetch = globalThis.fetch;
                    const asked: string[] = [];
                    vi.stubGlobal("fetch", async (address: RequestInfo | URL) => {
                        asked.push(String(address));
                        return { ok: true, status: 200, blob: async () => new Blob(["a picture"], { type: "image/webp" }) };
                    });
                    try {
                        for (const { address, source } of all) {
                            asked.length = 0;
                            const from = source.relay ? site.relayUrl && site.relayUrl + encodeURIComponent(address) : address;
                            const loading = loadPicture(address, site);
                            if (from) await expect(loading, address).resolves.toBeInstanceOf(Blob);
                            else await expect(loading, address).rejects.toBeDefined();
                            expect(asked).toEqual(from ? [from] : []);
                        }
                    } finally {
                        vi.stubGlobal("fetch", usualFetch);
                    }
                });
            }

            const { twoFacedLine, landscapeLine } = setup;
            if (twoFacedLine) {
                it("tell the two faces of a card apart by their addresses", async () => {
                    const print = await printingFor(twoFacedLine);
                    const source = sourceOfPrint(print);
                    expect(facesOf(print)).toEqual([0, 1]);
                    const [front, back] = facesOf(print).map((face) => source.pictureUrl(print, "full", face)!);
                    expect(back).not.toBe(front);
                    if (source.group !== "catalogue") return;
                    for (const address of [front, ...(source.alternatives?.(front) ?? [])]) expect(source.isSecondFace!(address), address).toBe(false);
                    for (const address of [back, ...(source.alternatives?.(back) ?? [])]) expect(source.isSecondFace!(address), address).toBe(true);
                });
            }

            if (landscapeLine) {
                it("say of a card read sideways that it is, and a file that lies down was measured", async () => {
                    const print = await printingFor(landscapeLine);
                    expect(print.landscape).toContain(true);
                    expect(print.landscape!.length).toBeLessThanOrEqual(facesOf(print).length);
                    expect(sourceOfPrint(print).turnsLandscape).toBeDefined();
                    expect(measured.filter(({ address, ...size }) => turnFor(address, size, card) !== 0)).not.toEqual([]);
                });
            }
        });
    });
}
