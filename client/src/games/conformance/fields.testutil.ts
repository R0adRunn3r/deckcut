/**
 * What filters and sorts go by: every one a module declares reads something
 * its printings have. One that reads a field no card has shows an empty list,
 * or changes nothing.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { ownValuesOf } from "@/helpers/sortAndFilterUtils";
import { cardsForTests } from "../shared/bulkCatalogue";
import type { GameModule, Printing, SetInfo } from "../types";
import { serveCatalogue } from "./lists.testutil";
import { FIRST_TWO, collect, context, type ConformanceSetup } from "./setup.testutil";

/** Sorts of the page that go by where a card stands and what it is called */
const NEED_NO_FIELD = ["manual", "name"];
/** The page's filter by section, which goes by the list a card came with */
const OF_THE_LIST = "categories";

/** Every printing of a module's files, in each of its languages; of a catalogue asked live, those its lines give. */
export async function printingsOf({ module, lines = [] }: ConformanceSetup): Promise<Printing[]> {
    const catalogue = module.catalogue!;
    const prints = (await cardsForTests(catalogue)).flatMap((card) => card.printings);
    const others = module.capabilities.languages.filter(({ code }) => code !== "en")
        .flatMap(({ code }) => prints.map(({ ref }) => ({ raw: ref.id, name: "", quantity: 1, ref: ref.id, lang: code })));
    const found = await collect(catalogue.resolve(others, context()));
    // One at a time: the recorded answers of a live catalogue are to single lines
    for (const item of lines) if (item.expect === "found") found.push(...await collect(catalogue.resolve(module.list!.read(item.line).lines, context())));
    return [...prints, ...found.flatMap((result) => (result.status === "found" ? [result.print] : []))];
}

/** The filters and sorts of a module that read what none of these printings has. */
export function fieldProblems(module: GameModule, prints: readonly Printing[], sets: readonly SetInfo[] = []): string[] {
    const cards = prints.map((print) => module.toCard(print));
    const onPage = (field: string) => cards.some((card) => ownValuesOf(card, { field }).length > 0);
    const inWindow = (field: string) => {
        if (field === "name") return true;
        if (field === "released") return prints.some((print) => print.released) || sets.some((set) => set.released);
        if (field === "setName") return prints.some((print) => print.setName) || sets.some((set) => set.name);
        return prints.some((print) => ownValuesOf(print, { field }).length > 0);
    };
    const said = (where: string, { id, field }: { id: string; field: string }) => `${where} "${id}" goes by "${field}", which no printing has`;
    return [
        ...module.pageFilters.filter(({ id, field }) => id !== OF_THE_LIST && !onPage(field)).map((filter) => said("the page's filter", filter)),
        ...module.pageSorts.filter(({ id, field }) => !NEED_NO_FIELD.includes(id) && !onPage(field)).map((sort) => said("the page's sort", sort)),
        ...module.sources.flatMap((source) => (source.group === "catalogue" ? [
            // (a choice changes what is searched, and a switch says itself what it keeps)
            ...source.filters.filter(({ control, field }) => control !== "choice" && control !== "toggle" && !inWindow(field)).map((filter) => said("the window's filter", filter)),
            ...source.sorts.filter(({ field }) => !inWindow(field)).map((sort) => said("the window's sort", sort)),
        ] : [])),
    ];
}

export function describeFields(setup: ConformanceSetup): void {
    const { module } = setup;
    const { catalogue, list } = module;
    // Those of the first two games have controls, and rules, of their own
    if (!catalogue || !list || FIRST_TWO.includes(module.id)) return;

    describe("its filters and sorts", () => {
        beforeEach(async () => {
            await setup.reset?.();
            serveCatalogue(setup);
        });

        it("each go by something at least one printing has", async () => {
            const prints = await printingsOf(setup);
            expect(prints.length).toBeGreaterThan(0);
            expect(fieldProblems(module, prints, await catalogue.sets?.("en"))).toEqual([]);
        });
    });
}
