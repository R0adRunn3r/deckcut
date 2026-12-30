/**
 * The One Piece Card Game through the suite every module passes. The lists are
 * real decks as the sites give them; the files in fixtures/ are the source's
 * own, cut down to some two hundred cards and to the fields that are read.
 */
import { describeGameModule } from "../conformance.testutil";
import { gameFolder } from "../recordedAnswers.testutil";
import { onePieceModule } from ".";
import { bulk } from "./bulk";
import { CARD_LISTS, PICTURES } from "./description";

describeGameModule({
    module: onePieceModule,
    folder: gameFolder("onepiece"),

    lists: [
        {
            // Limitless, "Copy to Sim"
            format: "Quantity and card number",
            text: "1xOP11-041\n4xOP14-102\n4xOP06-106\n3xOP11-106\n4xOP14-110\n4xOP14-111\n4xOP16-056\n2xOP06-104\n1xPRB02-008\n4xEB04-058",
            entries: 10,
            copies: 31,
            includes: [
                { raw: "1xOP11-041", asked: "OP11-041", quantity: 1, name: "", number: "OP11-041" },
                { raw: "1xPRB02-008", asked: "PRB02-008", quantity: 1, name: "", number: "PRB02-008" },
                { raw: "4xEB04-058", quantity: 4, number: "EB04-058" },
            ],
        },
        {
            // Limitless, "Copy as Text"
            format: "Quantity, name and card number",
            text: "Leader\n1 Nami (OP11-041)\n\nCharacter (49)\n4 Kumacy (OP14-102)\n4 Kouzuki Hiyori (OP06-106)\n3 Zeus (OP11-106)\n4 Dr. Hogback (OP14-110)\n4 Perona (OP14-111)\n"
                + "4 Mr.3(Galdino) (OP16-056)\n2 Kikunojo (OP06-104)\n1 Marco (PRB02-008)\n1 Roronoa Zoro (OP15-113)\n4 Nami (EB03-053)\n4 Borsalino (EB04-058)\n1 Wyper (OP15-114)\n"
                + "4 Nico Robin (EB03-055)\n4 Gecko Moria (OP14-104)\n2 Marshall.D.Teach (OP16-119)\n3 Edward.Newgate (OP13-042)\n\nEvent (1)\n1 Gravity Blade Raging Tiger (OP06-058)",
            entries: 18,
            copies: 51,
            headings: 3,
            includes: [
                { raw: "1 Nami (OP11-041)", asked: "Nami (OP11-041)", quantity: 1, name: "Nami", number: "OP11-041", section: "Leader" },
                { raw: "4 Mr.3(Galdino) (OP16-056)", quantity: 4, name: "Mr.3(Galdino)", number: "OP16-056", section: "Character" },
                { quantity: 1, name: "Gravity Blade Raging Tiger", number: "OP06-058", section: "Event" },
            ],
        },
        {
            format: "Quantity and name",
            text: "1 Gravity Blade Raging Tiger\n2 Eustass\"Captain\"Kid\n1x Mr.13 & Ms.Friday\n4 BE-BENG!!\n1 The Weak Do Not Have the Right to Choose How They Die!!!\n10x DON!! Card (Egghead)",
            entries: 6,
            copies: 19,
            includes: [
                { quantity: 2, name: "Eustass\"Captain\"Kid" },
                { quantity: 1, name: "Mr.13 & Ms.Friday" },
                { quantity: 10, name: "DON!! Card (Egghead)" },
            ],
        },
        {
            // A deck page of gumgum.gg, with its leader in front
            format: "whole",
            text: "1xOP17-039;4xOP08-051;4xOP17-045;4xOP17-052;4xOP17-054;4xOP17-046;4xOP17-042;4xOP17-049;4xOP17-040;4xOP17-048;4xOP17-118;4xOP17-056;4xOP17-055;2xOP17-044",
            entries: 14,
            copies: 51,
            includes: [{ asked: "OP17-039", quantity: 1, name: "", number: "OP17-039" }, { quantity: 2, number: "OP17-044" }],
        },
        {
            // The form of a deck link of onepiecetopdecks.com, spaces and all, around a deck made up for this test
            format: "whole",
            text: "https://onepiecetopdecks.com/deck-list/deckgen?dn=Test Deck&date=1/1/2026&cn=Nowhere&au=Nobody&pl=1st (4-0)&tn=Test&hs=Test(8)"
                + "&dg=1nOP11-041a4nOP14-102a4nOP06-106a2nPRB02-008a1nP-001a1nST99-001&cs=1",
            entries: 6,
            copies: 13,
            includes: [{ asked: "OP11-041", quantity: 1, name: "", number: "OP11-041" }, { quantity: 4, number: "OP14-102" }, { asked: "P-001", number: "P-001" }],
        },
    ],
    lines: [
        // The lines of the game's specification
        { line: "4xOP01-016", expect: "found", card: "Nami (OP01-016)", ref: "OP01-016" },
        { line: "1xOP11-041", expect: "found", card: "Nami (OP11-041)", ref: "OP11-041" },
        { line: "4 OP01-016", expect: "found", card: "Nami (OP01-016)", ref: "OP01-016" },
        { line: "4 Nami (OP01-016)", expect: "found", card: "Nami (OP01-016)", ref: "OP01-016" },
        { line: "4x OP01-016_p1", expect: "found", card: "Nami (OP01-016)", ref: "OP01-016_p1" },
        { line: "4xOP01-016_p99", expect: "found", card: "Nami (OP01-016)", ref: "OP01-016", printingNotFound: true },
        { line: "1 Marco (PRB02-008)", expect: "found", card: "Marco (PRB02-008)", ref: "PRB02-008" },
        { line: "4xEB04-058", expect: "found", card: "Borsalino (EB04-058)", ref: "EB04-058" },
        { line: "4 Mr.3(Galdino) (OP16-056)", expect: "found", card: "Mr.3(Galdino) (OP16-056)", ref: "OP16-056" },
        { line: "4 Gravity Blade Raging Tiger", expect: "found", card: "Gravity Blade Raging Tiger (OP06-058)" },
        { line: "4 Nami", expect: "choose", why: "same-name", cards: 35 },
        { line: "2 Eustass\"Captain\"Kid", expect: "choose", why: "same-name", cards: 14 },
        // The specification says 6: it took "(Galdino)" off the names that have a space before it
        { line: "1 Mr.3 (Galdino)", expect: "choose", why: "same-name", cards: 10 },
        { line: "1xST10-001", expect: "found", card: "Trafalgar Law (ST10-001)", ref: "ST10-001" },
        { line: "1xP-001", expect: "found", card: "Monkey.D.Luffy (P-001)", ref: "P-001" },
        { line: "4xOP99-001", expect: "not-found", kind: "not-found" },
        { line: "Character (49)", expect: "no-card" },
        // And others
        { line: "DON!! (10)", expect: "no-card" },
        { line: "op01-016", expect: "found", card: "Nami (OP01-016)", ref: "OP01-016" },
        { line: "1x Nami - OP01-016 (Parallel)", expect: "found", card: "Nami (OP01-016)", ref: "OP01-016" },
        { line: "1xOP01-016 [Nami_-_OP01-016_Alternate_Art_img]", expect: "found", card: "Nami (OP01-016)", ref: "Nami_-_OP01-016_Alternate_Art_img" },
        // The file of this one has a further ending: "OP12-034_p1_2OgTMfI.jpg"
        { line: "2xOP12-034_p1", expect: "found", card: "Perona (OP12-034)", ref: "OP12-034_p1" },
        // The source files this picture under OP05-067
        { line: "1xOP09-051_p2", expect: "found", card: "Buggy (OP09-051)", ref: "OP09-051_p2" },
        { line: "1 Who's.Who", expect: "choose", why: "same-name", cards: 5 },
        { line: "4 Nami (OP06-058)", expect: "choose", why: "none-exact", cards: 36 },
        { line: "1 Gravity Blade Ragign Tiger", expect: "found", card: "Gravity Blade Raging Tiger (OP06-058)", readAs: "Gravity Blade Raging Tiger (OP06-058)" },
        // It has no picture at the source
        { line: "1xST14-004", expect: "not-found", kind: "not-found" },
        { line: "10x DON!! Card (Egghead)", expect: "found", card: "DON!! Card (Egghead) - The Azure Sea's Seven (OP14)" },
        { line: "10x DON!! Card", expect: "choose", why: "same-name", cards: 8 },
    ],
    unknownName: "Lightning Bolt",
    searchFor: "Nami (OP01-016)",
    pictureSizes: [
        { address: `${PICTURES}OP01-001.jpg`, width: 600, height: 838 },
        { address: `${PICTURES}DON_Card_Egghead_-_The_Azure_Seas_Seven_OP14_img.jpg`, width: 714, height: 1000 },
    ],

    bulk: {
        rules: bulk,
        // Its age decides, not a version
        version: "",
        files: Object.fromEntries(CARD_LISTS.map((address) => [address, `${/([^/]+)\/$/.exec(address)![1]}.json`])),
        records: 488,
        allRecords: 5_662,
        leftOut: { files: 20, all: 142 },
    },

    sharedName: { line: "4 Nami", cards: 35 },
    unknownPrinting: { line: "1x Nami (OP01-016_p99)", card: "Nami (OP01-016)" },
    typo: { line: "1 Gravity Blade Ragign Tiger", readAs: "Gravity Blade Raging Tiger (OP06-058)" },
});
