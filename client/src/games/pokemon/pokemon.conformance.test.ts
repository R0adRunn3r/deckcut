import * as path from "node:path";
import { db } from "@/db";
import { describeGameModule } from "../conformance.testutil";
import { gameFolder } from "../recordedAnswers.testutil";
import { pokemonModule } from "./index";
import { REQUEST_SPACING_MS, resetTcgdexForTests } from "./tcgdex";

const folder = gameFolder("pokemon");

describeGameModule({
    module: pokemonModule,
    folder,

    lists: [
        {
            format: "Quantity and name",
            text: "2 Pikachu\n2x Gengar\nMewtwo\n1 Farfetch'd",
            entries: 4,
            copies: 6,
            includes: [
                { raw: "2x Gengar", asked: "Gengar", quantity: 2, name: "Gengar" },
                { raw: "Mewtwo", quantity: 1, name: "Mewtwo" },
                { name: "Farfetch'd" },
            ],
        },
        {
            format: "Number printed on the card",
            text: "Mewtwo 059/159\n3 Mewtwo 059",
            entries: 2,
            copies: 4,
            includes: [
                { raw: "Mewtwo 059/159", asked: "Mewtwo 059/159", quantity: 1, name: "Mewtwo", number: "059" },
                { raw: "3 Mewtwo 059", asked: "Mewtwo 059", quantity: 3, name: "Mewtwo", number: "059" },
            ],
        },
        {
            // As the game's own application copies a deck
            format: "Number printed on the card",
            text: "Pokémon: 3\n4 Charmander MEW 4\n2 Charizard ex OBF 125\n1 Arceus VSTAR CRZ GG70\n\nTrainer: 1\n3 Professor's Research SVI 189\n\nEnergy: 1\n8 Basic {R} Energy SVE 2\n\nTotal Cards: 18",
            entries: 5,
            copies: 18,
            includes: [
                { raw: "4 Charmander MEW 4", asked: "Charmander MEW 4", quantity: 4, name: "Charmander", set: "MEW", number: "4" },
                { quantity: 2, name: "Charizard ex", set: "OBF", number: "125" },
                { quantity: 1, name: "Arceus VSTAR", set: "CRZ", number: "GG70" },
                { quantity: 3, name: "Professor's Research", set: "SVI", number: "189" },
            ],
            headings: 3,
            noise: ["Total Cards: 18"],
        },
    ],
    lines: [
        { line: "1 Mewtwo", expect: "found", card: "Mewtwo" },
        { line: "Mewtwo 059/159", expect: "found", card: "Mewtwo", ref: "swsh12.5-059" },
        { line: "4 Charmander MEW 4", expect: "found", card: "Charmander", ref: "sv03.5-004" },
        { line: "2 Professor's Research SVI 189", expect: "found", card: "Professor's Research", ref: "sv01-189" },
        // Its last letters are no set's code but the end of its name
        { line: "Luxray GL 009", expect: "found", card: "Luxray GL", ref: "pl2-9" },
        // The catalogue has no set by the code the game's lists give its promos: the card comes with another printing
        { line: "1 Sprigatito PR-SV 1", expect: "found", card: "Sprigatito", printingNotFound: true },
        { line: "1 Mewtwo 999/159", expect: "found", card: "Mewtwo", printingNotFound: true },
        { line: "2 Professor's Research (swsh10.5) 078", expect: "found", card: "Professor's Research", ref: "swsh10.5-078" },
        { line: "Pokémon: 12", expect: "no-card" },
        { line: "Total Cards: 60", expect: "no-card" },
        { line: "1 Ectoplasma lang:fr", expect: "found", card: "Ectoplasma", lang: "fr" },
        { line: "1 Xyzzy Nonexistent Card", expect: "not-found", kind: "not-found" },
        { line: "Sideboard", expect: "no-card" },
    ],
    unknownName: "Xyzzy Nonexistent Card",
    searchFor: "Mewtwo",
    pictureSizes: [
        { address: "https://assets.tcgdex.net/en/swsh/swsh12.5/059/high.webp", width: 600, height: 825 },
        { address: "https://assets.tcgdex.net/en/swsh/swsh12.5/059/low.webp", width: 245, height: 337 },
    ],

    recording: path.join(folder, "fixtures", "tcgdex.recorded.json"),
    reset: async () => {
        resetTcgdexForTests();
        await db.scryfallCache.clear();
    },
    minSpacingMs: REQUEST_SPACING_MS,

    // The card called Gengar in English
    otherLanguage: { line: "1 Ectoplasma lang:fr", lang: "fr" },
});
