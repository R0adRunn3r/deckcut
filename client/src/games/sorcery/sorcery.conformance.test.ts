/**
 * Sorcery: Contested Realm through the suite every module passes. The lists
 * are the cards of one real deck, in part, under the headings its page has, and
 * lines as players write them; fixtures/cards.json is the publisher's own
 * answer, cut down to a hundred cards and to the fields that are read, and
 * fixtures/pictures.json what comes with the app, for those cards.
 */
import { describeGameModule } from "../conformance.testutil";
import { gameFolder } from "../recordedAnswers.testutil";
import { sorceryModule } from ".";
import { bulk } from "./bulk";
import { CARD_LIST, pictureAddress } from "./description";

const [, PICTURE_LIST] = bulk.addresses("");

describeGameModule({
    module: sorceryModule,
    folder: gameFolder("sorcery"),

    lists: [
        {
            // The first place of a tournament, in part
            format: "Quantity and name",
            text: "Avatar (1)\n1 Persecutor\nMinion (28)\n2 Polar Explorers\n4 Vile Imp\n2 Màzuj Ifrit\n1 Morgana le Fay\nMagic (18)\n3 Begone!\nSite (30)\n3 Active Volcano\n4 Arid Desert\n1 Caerleon-Upon-Usk\nCollection (10)\n1 Firebolts",
            entries: 10,
            copies: 22,
            headings: 5,
            includes: [
                { raw: "1 Persecutor", asked: "Persecutor", quantity: 1, name: "Persecutor", section: "Avatar" },
                { quantity: 2, name: "Màzuj Ifrit", section: "Spellbook" },
                { quantity: 3, name: "Begone!", section: "Spellbook" },
                { quantity: 1, name: "Caerleon-Upon-Usk", section: "Atlas" },
                { quantity: 1, name: "Firebolts", section: "Collection" },
            ],
        },
        {
            // As players write it
            format: "Quantity and name",
            text: "My first deck\n\nAvatar: Druid\n\nSpellbook:\n2x 13 Treasures of Britain\n1 Maiden, Mother, Crone\n// maybe more\nAtlas: 8\n4x Active Volcano\n60 cards",
            entries: 4,
            copies: 8,
            headings: 2,
            leftOut: ["My first deck"],
            noise: ["// maybe more", "60 cards"],
            includes: [
                { raw: "Avatar: Druid", asked: "Druid", quantity: 1, name: "Druid", section: "Avatar" },
                { quantity: 2, name: "13 Treasures of Britain", section: "Spellbook" },
                { quantity: 4, name: "Active Volcano", section: "Atlas" },
            ],
        },
        {
            format: "With set or finish",
            text: "4 Arid Desert (Alpha)\n1 Sorcerer (999) [rainbow]\n2 Begone! [foil]",
            entries: 3,
            copies: 7,
            includes: [
                { raw: "4 Arid Desert (Alpha)", asked: "Arid Desert (Alpha)", quantity: 4, name: "Arid Desert", set: "001" },
                { quantity: 1, name: "Sorcerer", set: "999", variant: "rainbow" },
                { quantity: 2, name: "Begone!", variant: "foil" },
            ],
        },
        {
            format: "Specific printing",
            text: "1 Begone! [006-begone-b-f]\n2 Frog [001-frog_blue-bt-s]\n006-begone-b-s",
            entries: 3,
            copies: 4,
            includes: [
                { raw: "1 Begone! [006-begone-b-f]", asked: "Begone! [006-begone-b-f]", quantity: 1, name: "Begone!", ref: "006-begone-b-f", set: "006" },
                { quantity: 1, ref: "006-begone-b-s" },
            ],
        },
    ],
    lines: [
        // The lines of the game's specification
        { line: "1 Persecutor", expect: "found", card: "Persecutor", ref: "006-persecutor-b-s" },
        { line: "2 Màzuj Ifrit", expect: "found", card: "Màzuj Ifrit", ref: "006-mazuj_ifrit-b-s" },
        { line: "2 Mazuj Ifrit", expect: "found", card: "Màzuj Ifrit", ref: "006-mazuj_ifrit-b-s" },
        { line: "1 Alvalinne Dryads", expect: "found", card: "Älvalinne Dryads", ref: "002-alvalinne_dryads-b-s" },
        { line: "1 Maiden, Mother, Crone", expect: "found", card: "Maiden, Mother, Crone", ref: "006-maiden_mother_crone-b-s" },
        { line: "1 A Midsummer Night’s Dream", expect: "found", card: "A Midsummer Night's Dream", ref: "004-a_midsummer_nights_dream-b-s" },
        { line: "3 Begone", expect: "found", card: "Begone!", ref: "006-begone-b-s" },
        { line: "4 Arid Desert (Alpha)", expect: "found", card: "Arid Desert", ref: "001-arid_desert-b-s" },
        { line: "1 Sorcerer (999) [rainbow]", expect: "found", card: "Sorcerer", ref: "999-sorcerer-op-rf" },
        { line: "1 Druid", expect: "found", card: "Druid", ref: "004-druid-bt-s" },
        { line: "1 Frog", expect: "found", card: "Frog", ref: "006-frog-bt-s" },
        { line: "006-begone-b-f", expect: "found", card: "Begone!", ref: "006-begone-b-f" },
        { line: "Minion (28)", expect: "no-card" },
        { line: "Collection (10)", expect: "no-card" },
        // The specification says "not found", with the card as a suggestion: one slip is read as the card, and the person is told
        { line: "1 Persecutr", expect: "found", card: "Persecutor", readAs: "Persecutor" },
        { line: "1 Baldassare", expect: "not-found", kind: "not-found" },
        { line: "1 Lightning Bolt", expect: "not-found", kind: "not-found" },
        // And others
        { line: "13 Treasures of Britain", expect: "found", card: "13 Treasures of Britain" },
        { line: "2 13 Treasures of Britain", expect: "found", card: "13 Treasures of Britain" },
        { line: "4 arid desert (beta) (foil)", expect: "found", card: "Arid Desert", ref: "002-arid_desert-b-f" },
        { line: "1 Sorcerer", expect: "found", card: "Sorcerer", ref: "002-sorcerer-bt-f" },
        { line: "1 Avatar of Air", expect: "found", card: "Avatar of Air" },
        { line: "1 Atlas Wanderers", expect: "found", card: "Atlas Wanderers" },
        { line: "1 Frog [002-frog_green-bt-s]", expect: "found", card: "Frog", ref: "002-frog_green-bt-s" },
        // No such printing: the card comes with another one, of the same set where it is in it, and the person is told
        { line: "1 Abundance [001-abundance-b-rf]", expect: "found", card: "Abundance", ref: "001-abundance-b-s", printingNotFound: true },
        { line: "006-begone-pd-s", expect: "found", card: "Begone!", ref: "006-begone-b-s", printingNotFound: true },
        // One without a picture
        { line: "1 Persecutor [999-persecutor-d-f]", expect: "found", card: "Persecutor", ref: "006-persecutor-b-s", printingNotFound: true },
        // No rainbow foil of it: what there is, to choose from
        { line: "1 Abundance [rainbow]", expect: "choose", why: "none-exact", cards: ["Abundance"] },
        { line: "1 Abundance [006-begone-b-f]", expect: "choose", why: "none-exact", cards: ["Begone!", "Abundance"] },
    ],
    unknownName: "Lightning Bolt",
    searchFor: "Arid Desert",
    pictureSizes: [
        { address: pictureAddress("full", "1dBo98-855UfEB8IOa36cimuCw87nO3xS"), width: 380, height: 531 },
        { address: pictureAddress("full", "1aVVHXlUuEN5tdMe5X5AP4wfj5naV9MzY"), width: 744, height: 1039 },
        { address: pictureAddress("thumb", "1aVVHXlUuEN5tdMe5X5AP4wfj5naV9MzY"), width: 372, height: 520 },
        { address: pictureAddress("full", "1diaS9n9PTU4-mUtYpTICG6Ih6kZ_3bG_"), width: 700, height: 959 },
        { address: pictureAddress("full", "13TaTHeiFzcsGAZ9hK-dx7SPC3JgUqQXC"), width: 375, height: 525 },
    ],

    bulk: {
        rules: bulk,
        // Its age decides, not a version
        version: "",
        files: { [CARD_LIST]: "cards.json", [PICTURE_LIST]: "pictures.json" },
        records: 117,
        allRecords: 1_176,
        leftOut: { files: 2, all: 4 },
    },

    // (no two cards share a name: there is no sharedName to give)
    typo: { line: "1 Persecutr", readAs: "Persecutor" },
    unknownPrinting: { line: "1 Abundance [001-abundance-b-rf]", card: "Abundance" },
    twoFacedLine: "1 Druid",
    cardWithTokens: { name: "Druid" },
});
