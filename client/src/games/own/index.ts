import type { GameModule } from "../types";
import { OWN, ownIdentity } from "./description";

export const ownModule: GameModule = {
    ...ownIdentity,
    sources: [],
    pageFilters: [],
    pageSorts: [
        { id: "manual", label: "Manual", field: "order", firstDirection: "asc" },
        { id: "name", label: "Name", field: "name", firstDirection: "asc" },
    ],
    capabilities: {
        tokens: false,
        twoFaced: false,
        languages: [],
        printingOptions: [],
        listImporters: [],
        pictureListImport: null,
        tips: [],
    },
    toCard: (print) => ({ name: print.name, set: print.set || undefined, number: print.number || undefined, lang: print.lang, game: OWN }),
};
