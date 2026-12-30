/** Flesh and Blood through the suite every game passes, on its published files cut down to the cards tried here. */
import { describeGameModule, type ConformanceSetup } from "../conformance.testutil";
import { gameFolder } from "../recordedAnswers.testutil";
import { readFixture } from "../conformance/setup.testutil";
import { bulk, VERSION_ADDRESS } from "./bulk";
import { fabModule } from "./index";

const VERSION = "7.3.30";
const [cards, releases, interfaces] = bulk.addresses(VERSION);
const folder = gameFolder("fab");
const paste = (file: string) => readFixture({ module: fabModule, folder }, file);

const setup: ConformanceSetup = {
    module: fabModule,
    folder,

    lists: [
        {
            format: "FaBrary list",
            text: paste("fabrary-list.txt"),
            entries: 5,
            copies: 8,
            includes: [
                { raw: "Hero: Cindra, Dracai of Retribution", asked: "Cindra, Dracai of Retribution", quantity: 1, name: "Cindra, Dracai of Retribution", section: "Hero" },
                { asked: "Blood Splattered Vest", quantity: 1, name: "Blood Splattered Vest", section: "Arena cards" },
                { asked: "Ancestral Empowerment (red)", quantity: 3, name: "Ancestral Empowerment", variant: "red", section: "Deck cards" },
                { quantity: 1, name: "Salt the Wound", variant: "yellow" },
                { quantity: 2, name: "Concealed Blade", variant: "blue" },
            ],
            headings: 2,
            noise: [
                "Name: Sweden National Championship 2025 1st 🇸🇪", "Format: Classic Constructed",
                "See the full deck @ https://fabrary.net/decks/01JZKYA2135MAN58K9VKKR4JYA",
            ],
        },
        {
            format: "Cardmarket list",
            text: "3 Snatch red | 2 Sink Below blue | 1 Command and Conquer | 1 Arcane Seeds // Life red |",
            entries: 4,
            copies: 7,
            includes: [
                { raw: "3 Snatch red", asked: "Snatch red", quantity: 3, name: "Snatch red" },
                { quantity: 1, name: "Command and Conquer" },
                { quantity: 1, name: "Arcane Seeds // Life red" },
            ],
            headings: 0,
            noise: [],
        },
        {
            format: "Official deck page",
            text: paste("official-page.txt"),
            entries: 33,
            copies: 56,
            includes: [
                { raw: "1x Ira, Crimson Haze", quantity: 1, name: "Ira, Crimson Haze", section: "Arena cards" },
                { quantity: 2, name: "Aspect of Tiger: Body", variant: "red", section: "Deck cards" },
                { quantity: 2, name: "Tiger Eye Reflex", variant: "yellow" },
                { asked: "Pouncing Qi (blu)", quantity: 2, name: "Pouncing Qi", variant: "blue", section: "Deck cards" },
            ],
            headings: 4,
            noise: [
                "A. Player – Ira, Crimson Haze – Calling: Portland 2026", "Import to GEM",
                "Rank", "3rd", "Country/Region", "United States of America", "Date", "December 19, 2026",
                "Player", "A. Player (12345678)", "Event", "Calling: Portland 2026", "Format", "Silver Age",
                // Named here, and again among the cards
                "Hero", "Ira, Crimson Haze",
            ],
        },
        {
            format: "Specific printing",
            text: "1x Snatch (red) [WTR167]\n2x Snatch (red) [u-wtr167-rf]\nMST131",
            entries: 3,
            copies: 4,
            includes: [
                { quantity: 1, name: "Snatch", variant: "red", ref: "WTR167", set: "WTR", number: "167" },
                { quantity: 2, name: "Snatch", variant: "red", ref: "U-WTR167-RF" },
                { quantity: 1, name: "", ref: "MST131" },
            ],
            headings: 0,
            noise: [],
        },
    ],

    lines: [
        { line: "3x Snatch (red)", expect: "found", card: "Snatch (red)", ref: "SBA021" },
        { line: "3x Snatch", expect: "choose", why: "same-name", cards: ["Snatch (red)", "Snatch (yellow)", "Snatch (blue)"] },
        { line: "2x Pouncing Qi (blu)", expect: "found", card: "Pouncing Qi (blue)", ref: "MST184" },
        { line: "2x Tiger Eye Reflex (yel)", expect: "found", card: "Tiger Eye Reflex (yellow)", ref: "TCC098" },
        { line: "3x Absorb in Aether (2)", expect: "found", card: "Absorb in Aether (yellow)", ref: "U-ARC124" },
        { line: "1x Enlightened Strike", expect: "found", card: "Enlightened Strike (red)" },
        { line: "1x Potion of Deja Vu (blue)", expect: "found", card: "Potion of Déjà Vu (blue)" },
        { line: "1x Jarl Vetreidi", expect: "found", card: "Jarl Vetreiði" },
        { line: "1x Arakni, 5L!p3d 7hRu 7h3 cR4X", expect: "found", card: "Arakni, 5L!p3d 7hRu 7h3 cR4X", ref: "AAC001" },
        { line: "2x Argh... Smash! (blue)", expect: "choose", why: "none-exact", cards: ["Argh... Smash! (yellow)"] },
        { line: "2x Burn Up || Shock (red)", expect: "found", card: "Burn Up // Shock (red)", ref: "SBA025" },
        { line: "2x Burn Up (red)", expect: "choose", why: "none-exact", cards: ["Burn Up // Shock (red)"] },
        { line: "2x Aspect of Tiger: Body (red)", expect: "found", card: "Aspect of Tiger: Body (red)" },
        { line: "1x Fyendal’s Spring Tunic", expect: "found", card: "Fyendal's Spring Tunic", ref: "EVO249" },
        { line: "1x Azvolai", expect: "found", card: "Invoke Azvolai (red)", ref: "UPR009" },
        { line: "1x Inner Chi", expect: "choose", why: "same-name", cards: 12 },
        { line: "1x Gold", expect: "found", card: "Gold" },
        { line: "3x Snatch (purple)", expect: "choose", why: "none-exact", cards: ["Snatch (red)", "Snatch (yellow)", "Snatch (blue)"] },
        { line: "1x Lightning Bolt", expect: "not-found", kind: "not-found" },
        { line: "3 Sink Below red", expect: "found", card: "Sink Below (red)" },
        { line: "1x Soul of Existence (purple)", expect: "found", card: "Soul of Existence (purple)" },
        { line: "Hero: Ira, Crimson Haze", expect: "found", card: "Ira, Crimson Haze" },
        { line: "1x Hunter or Hunted? (blue)", expect: "found", card: "Hunter or Hunted? (blue)" },
        { line: "Made with love at the FaBrary", expect: "no-card" },
        { line: "Rank", expect: "no-card" },
        { line: "3rd", expect: "no-card" },
        // Beyond the specification's table
        { line: "1x Hyper Driver", expect: "choose", why: "same-name", cards: ["Hyper Driver", "Hyper Driver (red)", "Hyper Driver (yellow)", "Hyper Driver (blue)"] },
        { line: "1x Hyper Driver [AMX028]", expect: "found", card: "Hyper Driver", ref: "AMX028" },
        { line: "1x Snatch (red) [U-WTR167-RF]", expect: "found", card: "Snatch (red)", ref: "U-WTR167-RF" },
        { line: "1x Snatch (red) [MST131]", expect: "choose", why: "none-exact", cards: ["10,000 Year Reunion (red)", "Snatch (red)"] },
        { line: "3 Snatch purple", expect: "choose", why: "none-exact", cards: ["Snatch (red)", "Snatch (yellow)", "Snatch (blue)"] },
        { line: "1x Deep Blue", expect: "found", card: "Deep Blue" },
        { line: "1x Enlightend Strike (red)", expect: "found", card: "Enlightened Strike (red)", readAs: "Enlightened Strike (red)" },
        { line: "1x A Drop in the Ocean (blue) [MST095-MV]", expect: "found", card: "A Drop in the Ocean (blue)", ref: "MST095-MV" },
        // Two cards were given one number
        { line: "HER146", expect: "choose", why: "same-number", cards: 2 },
        { line: "1x Kassai of the Golden Sand [HER146]", expect: "found", card: "Kassai of the Golden Sand", ref: "HER146-RF" },
        // Printings the source has no picture of, or only the other side: never taken for something else
        { line: "SUP242", expect: "not-found", kind: "not-found" },
        { line: "1x Vigor [SUP242]", expect: "found", card: "Vigor", printingNotFound: true },
        { line: "HNT261-MV_BACK", expect: "not-found", kind: "not-found" },
        { line: "1x Arakni, 5L!p3d 7hRu 7h3 cR4X [HNT261-MV_BACK]", expect: "not-found", kind: "not-found" },
        { line: "1x Mistcloak Gully", expect: "found", card: "Mistcloak Gully" },
    ],
    unknownName: "Lightning Bolt",
    searchFor: "Snatch (red)",
    pictureSizes: [
        { address: "https://content.fabrary.net/cards/MST131.webp", width: 546, height: 762 },
        { address: "https://content.fabrary.net/cards/SBA024.webp", width: 600, height: 838 },
        { address: "https://content.fabrary.net/cards/UPR009_BACK.webp", width: 546, height: 762 },
        // Read sideways, and saved upright
        { address: "https://content.fabrary.net/cards/SBA025.webp", width: 600, height: 838 },
    ],

    bulk: {
        rules: bulk,
        version: VERSION,
        files: { [VERSION_ADDRESS]: "version.json", [cards]: "cards.js.txt", [releases]: "releases.js.txt", [interfaces]: "interfaces.js.txt" },
        records: 305,
        allRecords: 5482,
    },

    sharedName: { line: "3x Snatch", cards: 3 },
    typo: { line: "1x Enlightend Strike (red)", readAs: "Enlightened Strike (red)" },
    twoFacedLine: "1x Invoke Azvolai (red)",
    cardWithTokens: { name: "Cindra, Dracai of Retribution" },
};

describeGameModule(setup);
