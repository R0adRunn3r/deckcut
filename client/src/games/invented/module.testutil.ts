/**
 * The invented game as a module, but for its catalogue: how its cards are told,
 * listed and filtered. It needs nothing of the test runner, so that a page can
 * load it too.
 */
import type { Catalogue, GameModule } from "../types";
import { inventedIdentity, lanternIndex } from "./description.testutil";
import { inventedList, tideDecks } from "./list.testutil";

/** The invented game with a catalogue of its records. */
export function inventedModuleWith(catalogue: Catalogue): GameModule {
    return {
        ...inventedIdentity,
        sources: [{
            ...lanternIndex,
            pictureUrl: (print, _size, face = 0) => print.pictures?.[face]?.full ?? null,
            filters: [{ id: "set", label: "Set", field: "set", control: "set-list", options: "from-results", remembered: true }],
            sorts: [{ id: "name", label: "Name", field: "name", firstDirection: "asc" }],
        }],
        list: inventedList,
        catalogue,
        pageFilters: [
            { id: "inventedType", label: "Type", field: "type", control: "chips", options: "from-results" },
            { id: "inventedColor", label: "Color", field: "color", control: "chips", options: "from-results" },
        ],
        pageSorts: [
            { id: "manual", label: "Manual", field: "order", firstDirection: "asc" },
            { id: "name", label: "Name", field: "name", firstDirection: "asc" },
            { id: "inventedType", label: "Type", field: "type", firstDirection: "asc" },
        ],
        capabilities: {
            tokens: true,
            twoFaced: true,
            languages: [{ code: "en", label: "English" }, { code: "de", label: "German" }, { code: "fr", label: "French" }],
            printingOptions: [],
            listImporters: [tideDecks],
            pictureListImport: null,
            tips: [],
        },
        toCard: (print) => ({
            name: print.name,
            set: print.set,
            number: print.number,
            lang: print.lang,
            rarity: print.rarity,
            type_line: typeof print.attributes.type === "string" ? print.attributes.type : undefined,
            isToken: print.attributes.token === true || undefined,
            game: inventedIdentity.id,
            source: lanternIndex.id,
            ref: print.ref.id,
            variant: print.variant,
            attributes: Object.fromEntries(Object.entries(print.attributes).filter((entry): entry is [string, NonNullable<typeof entry[1]>] => entry[1] !== undefined)),
        }),
    };
}
