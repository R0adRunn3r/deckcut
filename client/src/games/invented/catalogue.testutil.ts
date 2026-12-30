/**
 * The invented game as a module over the real thing: its catalogue in the
 * store, and names matched as every game's are. (smallCatalogue.testutil.ts
 * is the same game without either.)
 */
import type { CatalogueCard } from "../shared/bulkCatalogue";
import { bulkCardFields, bulkCatalogue } from "../shared/bulkCatalogue";
import type { Catalogue, GameModule } from "../types";
import { lanternIndex } from "./description.testutil";
import { inventedLine } from "./list.testutil";
import { buildInvented, inventedBulk, inventedInLanguage, type InventedRecord } from "./records.testutil";
import { inventedModuleWith } from "./module.testutil";

/** The names a record has in other languages are not on its printing: kept from the build of the copy in use. */
let recordOf = new Map<string, InventedRecord>();

const colorOf = (card: CatalogueCard) => card.printings[0].variant;

export const inventedCatalogue: Catalogue = bulkCatalogue<InventedRecord>({
    rules: inventedBulk,
    source: lanternIndex,
    build: (records) => {
        recordOf = new Map(records.map((record) => [record.id, record]));
        return buildInvented(records);
    },
    line: inventedLine,
    narrow: (line, among) => (line.variant ? among.filter((card) => colorOf(card) === line.variant) : among),
    // "Salt" for "Salt & Rope": one side of a name in two parts
    offers: (line, names) => names.containing(line.name, 20).filter((card) => card.name.toLowerCase().split(" & ").includes(line.name.toLowerCase())),
    inLanguage: (print, lang) => inventedInLanguage(recordOf.get(print.ref.id), print, lang),
    tokens: true,
});

export const inventedBulkModule: GameModule = { ...inventedModuleWith(inventedCatalogue), toCard: (print) => bulkCardFields(print) };
