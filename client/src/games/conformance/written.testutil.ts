/**
 * What the app writes of a card, it reads back: tried on every printing the
 * module's files or recorded answers have, in each of the game's languages,
 * and in a project whose cards are in that language or in another one.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { buildDecklist } from "@/helpers/decklistHelper";
import type { CardOption } from "../../../../shared/types";
import { cardsForTests } from "../shared/bulkCatalogue";
import { serveCatalogue } from "./lists.testutil";
import { collect, context, type ConformanceSetup } from "./setup.testutil";
import type { ListLine, Printing, ReadLine } from "../types";

export function describeWrittenLines(setup: ConformanceSetup): void {
    const { module } = setup;
    const { catalogue, list } = module;
    if (!catalogue || !list) return;

    describe("what is written of a card", () => {
        beforeEach(async () => {
            await setup.reset?.();
            serveCatalogue(setup);
        });

        const languages = module.capabilities.languages.map(({ code }) => code);
        const spoken = languages.length > 0 ? languages : ["en"];

        /** Every printing of the module's files, in every language it is in. */
        const everyPrinting = async (): Promise<Printing[]> => {
            const prints = (await cardsForTests(catalogue)).flatMap((card) => card.printings);
            const found = new Map<string, Printing>();
            for (const lang of spoken) {
                const lines = prints.map(({ ref }): ListLine => ({ raw: ref.id, name: "", quantity: 1, ref: ref.id, lang }));
                for (const result of await collect(catalogue.resolve(lines, context()))) {
                    if (result.status === "found") found.set(`${result.print.ref.id}|${result.print.lang}`, result.print);
                }
            }
            return [...found.values()];
        };

        /** The printings at hand of a catalogue asked live: those of the card it is tried with, and of its lines. */
        const recordedPrintings = async (): Promise<Printing[]> => {
            const found = setup.searchFor ? await catalogue.printings(setup.searchFor, context()) : [];
            for (const item of setup.lines ?? []) {
                if (item.expect !== "found") continue;
                const [result] = await collect(catalogue.resolve(list.read(item.line).lines, context()));
                if (result.status === "found") found.push(result.print, ...(result.others ?? []));
            }
            return found;
        };

        const written = (print: Printing, language: string): string => {
            const card: CardOption = { ...module.toCard(print), uuid: print.ref.id, order: 1, isUserUpload: false };
            return buildDecklist([card], { style: "withSetNum", projectGame: module.id, language });
        };

        for (const language of [...new Set([spoken[0], spoken.find((code) => code !== spoken[0]) ?? spoken[0]])]) {
            it(`reads back as that printing, in a project whose cards are in "${language}"`, async () => {
                const prints = catalogue.bulk ? await everyPrinting() : await recordedPrintings();
                expect(prints.length).toBeGreaterThan(0);
                const wrong: string[] = [];
                const lines = prints.map((print): ReadLine | undefined => {
                    const text = written(print, language);
                    const { lines: read, leftOut } = list.read(text);
                    if (read.length !== 1 || leftOut.length > 0) wrong.push(`"${text}" is ${read.length} cards and ${leftOut.length} lines left out`);
                    return read[0];
                });

                if (catalogue.bulk) {
                    const read = lines.filter((line) => line !== undefined);
                    const results = new Map((await collect(catalogue.resolve(read, context({ lang: language })))).map((result) => [result.line as ReadLine, result]));
                    prints.forEach((print, i) => {
                        const result = lines[i] && results.get(lines[i]);
                        const same = result?.status === "found" && !result.printingNotFound && result.print.ref.id === print.ref.id && result.print.lang === print.lang && result.print.name === print.name;
                        if (!same) wrong.push(`"${lines[i]?.raw}" is not ${print.ref.id} in ${print.lang}`);
                    });
                } else {
                    // (every line would take a request of its own: a set and a number are the printing here)
                    prints.forEach((print, i) => {
                        const line = lines[i];
                        const id = catalogue.printingId(line?.set ?? "", line?.number ?? "");
                        const same = line?.name === module.toCard(print).name && id.toLowerCase() === catalogue.printingId(print.set, print.number).toLowerCase() && (line.lang ?? language) === print.lang;
                        if (!same) wrong.push(`"${line?.raw}" is not ${print.name}, ${print.set} ${print.number}, in ${print.lang}`);
                    });
                }
                expect(wrong).toEqual([]);
            });
        }
    });
}
