/** Altered through the suite every game passes, on its card list cut down to the cards tried here. */
import { describeGameModule, type ConformanceSetup } from "../conformance.testutil";
import { gameFolder } from "../recordedAnswers.testutil";
import { readFixture } from "../conformance/setup.testutil";
import { bulk } from "./bulk";
import { COMMIT, pictureAddress } from "./description";
import { alteredModule } from "./index";

const [cards] = bulk.addresses(COMMIT);
const folder = gameFolder("altered");
const paste = (file: string) => readFixture({ module: alteredModule, folder }, file);

const setup: ConformanceSetup = {
    module: alteredModule,
    folder,

    lists: [
        {
            format: "Card ids",
            text: paste("ids.txt"),
            entries: 16,
            copies: 40,
            includes: [
                { raw: "1 ALT_COREKS_B_BR_01_C", asked: "ALT_COREKS_B_BR_01_C", quantity: 1, name: "", ref: "ALT_COREKS_B_BR_01_C", set: "COREKS" },
                { quantity: 3, ref: "ALT_DUSTER_B_AX_96_R2", set: "DUSTER" },
            ],
            headings: 0,
            noise: [],
        },
        {
            // With three unique cards and an exalted one
            format: "Card ids",
            text: paste("ids-with-uniques.txt"),
            entries: 19,
            copies: 40,
            includes: [
                { raw: "1 ALT_CORE_B_YZ_07_U_6680", asked: "ALT_CORE_B_YZ_07_U_6680", quantity: 1, name: "", ref: "ALT_CORE_B_YZ_07_U_6680" },
                { quantity: 3, ref: "ALT_EOLE_B_LY_122_E" },
            ],
            headings: 0,
            noise: [],
        },
        {
            format: "Names with version",
            text: paste("names.txt"),
            entries: 18,
            copies: 40,
            includes: [
                { raw: "1x Teija & Nauraa", asked: "Teija & Nauraa", quantity: 1, name: "Teija & Nauraa", section: "Hero" },
                { asked: "Dracaena (c)", quantity: 3, name: "Dracaena", variant: "C", section: "Characters" },
                { asked: "Lyra Thespian (r, f)", quantity: 2, name: "Lyra Thespian", variant: "R2", section: "Characters" },
                { asked: "Nurture", quantity: 2, name: "Nurture", section: "Spells" },
                { quantity: 1, name: "The Spindle, Muna Bastion", variant: "R1", section: "Permanents" },
            ],
            headings: 4,
            noise: [],
        },
        {
            format: "Language",
            text: "1 ALT_CORE_B_AX_04_R1 lang:fr\n3x Dracaena (c) l:de\n2 BTG-010-R-IT",
            entries: 3,
            copies: 6,
            includes: [
                { asked: "ALT_CORE_B_AX_04_R1 lang:fr", quantity: 1, name: "", ref: "ALT_CORE_B_AX_04_R1", lang: "fr" },
                { asked: "Dracaena (c) l:de", quantity: 3, name: "Dracaena", variant: "C", lang: "de" },
                { asked: "BTG-010-R-IT", quantity: 2, number: "BTG-010-R", lang: "it" },
            ],
        },
    ],

    lines: [
        // The specification's table
        { line: "1 ALT_CORE_B_AX_01_C", expect: "found", card: "Sierra & Oddball", ref: "ALT_CORE_B_AX_01_C" },
        { line: "3 ALT_CORE_B_YZ_07_R1", expect: "found", card: "Kadigiran Mage-Dancer (R1)", ref: "ALT_CORE_B_YZ_07_R1" },
        { line: "3 ALT_COREKS_B_AX_08_R2", expect: "found", card: "Axiom Salvager (R2)", ref: "ALT_COREKS_B_AX_08_R2" },
        { line: "3 ALT_EOLE_B_LY_122_E", expect: "found", card: "Give Fate a Twist!", ref: "ALT_EOLE_B_LY_122_E" },
        { line: "1 ALT_CORE_B_YZ_07_U_6680", expect: "choose", why: "none-exact", cards: ["Kadigiran Mage-Dancer (C)", "Kadigiran Mage-Dancer (R1)", "Kadigiran Mage-Dancer (R2)"] },
        { line: "3 alt_core_b_ax_04_c", expect: "found", card: "Kelon Elemental (C)", ref: "ALT_CORE_B_AX_04_C" },
        { line: "3 ALT_CORE_B_AX_99_C", expect: "not-found", kind: "not-found" },
        { line: "3x Dracaena (c)", expect: "found", card: "Dracaena (C)", ref: "ALT_CORE_B_MU_15_C" },
        { line: "1x Lyra Thespian (r, f)", expect: "found", card: "Lyra Thespian (R2)", ref: "ALT_CORE_B_LY_05_R2" },
        { line: "3 Kelon Elemental", expect: "choose", why: "same-name", cards: ["Kelon Elemental (C)", "Kelon Elemental (R1)", "Kelon Elemental (R2)"] },
        { line: "2 Élémentaire de Kélon (r)", expect: "found", card: "Élémentaire de Kélon (R1)", ref: "ALT_CORE_B_AX_04_R1", lang: "fr" },
        { line: "1 Hop-o’-my-Thumb", expect: "choose", why: "same-name", cards: ["Hop-o'-my-Thumb (C)", "Hop-o'-my-Thumb (R1)", "Hop-o'-my-Thumb (R2)"] },
        { line: "2 Boum!", expect: "choose", why: "same-name", cards: 3 },
        { line: "Hero", expect: "no-card" },
        { line: "1 Teija & Nauraa", expect: "found", card: "Teija & Nauraa", ref: "ALT_CORE_B_MU_01_C" },
        { line: "1 ALT_FUGUE_B_AX_131_C", expect: "found", card: "Trailing Seagull (C)", ref: "ALT_FUGUE_B_AX_131_C" },
        // A picture nobody has
        { line: "1 ALT_CORE_B_NE_FOILER_C", expect: "not-found", kind: "not-found" },
        { line: "1 ALT_DUSTERCB_P_BR_65_C_007", expect: "found", card: "Sol & Halua", ref: "ALT_DUSTERCB_P_BR_65_C_007" },
        { line: "3 Ordis Recruit", expect: "found", card: "Ordis Recruit", ref: "ALT_CORE_B_OR_31_C" },
        { line: "3 Kodama (c)", expect: "found", card: "Kodama (C)", ref: "ALT_CORE_B_MU_09_C" },
        // Beyond it
        { line: "1 ALT_COREKS_B_LY_18_U_5795", expect: "choose", why: "none-exact", cards: 3 },
        { line: "1 ALT_CORE_B_AX_04_E", expect: "choose", why: "none-exact", cards: 3 },
        { line: "3 Kelon Elemental (R2)", expect: "found", card: "Kelon Elemental (R2)", ref: "ALT_CORE_B_AX_04_R2" },
        { line: "1 Kelon Elemental (e)", expect: "choose", why: "none-exact", cards: 3 },
        { line: "2 BTG-010-R", expect: "found", card: "Kelon Elemental (R1)", ref: "ALT_CORE_B_AX_04_R1" },
        { line: "2 ALT_CORE_B_AX_04_R1 lang:fr", expect: "found", card: "Élémentaire de Kélon (R1)", ref: "ALT_CORE_B_AX_04_R1", lang: "fr" },
        { line: "3x Dracaena (c) lang:de", expect: "found", card: "Dracaena (C)", ref: "ALT_CORE_B_MU_15_C", lang: "de" },
        { line: "1 Kelon Elemental lang:fr", expect: "choose", why: "same-name", cards: ["Élémentaire de Kélon (C)", "Élémentaire de Kélon (R1)", "Élémentaire de Kélon (R2)"] },
        { line: "2 BTG-010-R-IT", expect: "found", card: "Elementale di Kelon (R1)", ref: "ALT_CORE_B_AX_04_R1", lang: "it" },
        { line: "1 Teija & Nauraa (c)", expect: "found", card: "Teija & Nauraa", ref: "ALT_CORE_B_MU_01_C" },
        // One name of two cards in Italian
        { line: "1 Discepolo studioso", expect: "choose", why: "same-name", cards: 6 },
        // Without the line over its o
        { line: "1 Issun-boshi (c)", expect: "found", card: "Issun-bōshi (C)" },
        { line: "3x Spindle Harvester (r)", expect: "found", card: "Spindle Harvesters (R1)", readAs: "Spindle Harvesters (R1)" },
        { line: "1x Lightning Bolt", expect: "not-found", kind: "not-found" },
        { line: "Characters (12)", expect: "no-card" },
        { line: "Permanents: 5", expect: "no-card" },
        { line: "# a comment", expect: "no-card" },
    ],
    unknownName: "Lightning Bolt",
    searchFor: "Kelon Elemental (R1)",
    pictureSizes: [
        { address: pictureAddress("CORE/CARDS/ALT_CORE_B_AX_04/en_US/fca50447c3db9ed73203afbacdd8cabf", "ALT_CORE_B_AX_04_C"), width: 744, height: 1039 },
        { address: pictureAddress("DUSTER/CARDS/ALT_DUSTER_B_MU_96/de_DE/75b9bc435873476a753a7a79a20c3cf8", "ALT_DUSTER_B_MU_96_E"), width: 744, height: 1039 },
        { address: pictureAddress("CORE/CARDS/ALT_CORE_P_MU_01/en_US/ALT_CORE_P_MU_01_C_en_US", "ALT_CORE_P_MU_01_C"), width: 744, height: 1039 },
    ],

    bulk: { rules: bulk, version: COMMIT, files: { [cards]: "cards.json" }, records: 199, allRecords: 2269 },

    sharedName: { line: "3 Kelon Elemental", cards: 3 },
    typo: { line: "3x Spindle Harvester (r)", readAs: "Spindle Harvesters (R1)" },
    otherLanguage: { line: "2 Élémentaire de Kélon (r)", lang: "fr" },
    cardWithTokens: { name: "Sierra & Oddball" },
    importers: [{
        url: "https://altered-db.com/pages/deck?id=00000000-0000-4000-8000-000000000001",
        answers: { "https://decks.alteredcore.org/api/decks/00000000-0000-4000-8000-000000000001": "deck.json" },
        copies: 19,
    }],
};

describeGameModule(setup);
