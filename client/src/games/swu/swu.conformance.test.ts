/**
 * Star Wars: Unlimited through the suite every game passes, on its card data
 * cut down to the cards tried here. The lists have real card names in the form
 * the game's deck builder exports; the decks are made up.
 */
import { describeGameModule, type ConformanceSetup } from "../conformance.testutil";
import { gameFolder } from "../recordedAnswers.testutil";
import { swuModule } from "./index";
import { bulk, CARD_LIST, PICTURE_LIST } from "./bulk";
import { pictureAddress } from "./description";

const LUKES = [
    "A Hero's Beginning", "Answering the Call", "Do You Read Me?", "Dreaming Farmboy", "Faithful Friend", "Hero of Yavin",
    "I Can Save Him", "I Have to Face Him", "Jedi Knight", "Overplaying His Hand", "Profit or Be Destroyed", "You Still With Me?",
].map((subtitle) => `Luke Skywalker | ${subtitle}`);

const JSON_DECK = {
    metadata: { name: "An example deck", author: "Nobody" },
    leader: { id: "HMW_007", count: 1 },
    base: { id: "HMW_024", count: 1 },
    deck: [{ id: "ASH_241", count: 3 }, { id: "SEC_080", count: 3 }, { id: "IC27_086", count: 2 }, { id: "SOR_001", count: 1 }],
    sideboard: [{ id: "LAW_168", count: 2 }],
};

const setup: ConformanceSetup = {
    module: swuModule,
    folder: gameFolder("swu"),

    lists: [
        {
            // "Copy Melee" of swudb.com
            format: "Quantity, name and subtitle",
            text: "Leader\n1 | Darth Vader | Might of the Empire\n\nBase\n1 | Origin Tree\n\nMainDeck\n2 | General Veers | Prepared\n3 | Imperial Dark Trooper\n3 | Marrok's Fiend Fighter | Formidable Pursuer\n3 | Enfys Nest | No More!\n2 | The First Legion | Vader's Fist\n\nSideboard\n2 | Emerie Karr | For Your Own Good\n2 | Haymaker",
            entries: 9,
            copies: 19,
            includes: [
                { raw: "1 | Darth Vader | Might of the Empire", asked: "Darth Vader | Might of the Empire", quantity: 1, name: "Darth Vader | Might of the Empire", section: "Leader" },
                { quantity: 1, name: "Origin Tree", section: "Base" },
                { quantity: 3, name: "Enfys Nest | No More!", section: "Deck" },
                { quantity: 2, name: "Haymaker", section: "Sideboard" },
            ],
            headings: 4,
        },
        {
            // Without the sign behind the quantity, as another site and players write it
            format: "Quantity, name and subtitle",
            text: "My deck, comments welcome\nLeader: Luke Skywalker | Faithful Friend\nBase (1)\n1 Security Complex\nDeck (6)\n3x Imperial Dark Trooper\n1 Chirrut Imwe, I Don't Need Luck\n1 Benthic \"Two Tubes\" | The War Has Just Begun\n1|Padme Amidala|Pursuing Peace\n// tokens\n1 Shield",
            entries: 7,
            copies: 9,
            includes: [
                { quantity: 1, name: "Luke Skywalker | Faithful Friend", section: "Leader" },
                { raw: "1|Padme Amidala|Pursuing Peace", asked: "Padme Amidala | Pursuing Peace", quantity: 1, name: "Padme Amidala | Pursuing Peace", section: "Deck" },
            ],
            leftOut: ["My deck, comments welcome"],
            headings: 2,
            noise: ["// tokens"],
        },
        {
            format: "Specific printing",
            text: "1 | Darth Vader | Might of the Empire [HMW_279]\n1 Han Solo | Worth the Risk (SHD_275)\n2 TWI 192\nSEC-080\n1 | Padmé Amidala | Pursuing Peace [TWI_192-Standard-Foil]",
            entries: 5,
            copies: 6,
            includes: [
                { asked: "Darth Vader | Might of the Empire [HMW_279]", name: "Darth Vader | Might of the Empire", ref: "HMW_279", set: "HMW", number: "279" },
                { name: "Han Solo | Worth the Risk", set: "SHD", number: "275" },
                { quantity: 2, asked: "TWI 192", name: "", ref: "TWI_192", set: "TWI", number: "192" },
                { ref: "TWI_192-Standard-Foil", set: "TWI", number: "192" },
            ],
        },
        {
            // "Copy Picklist" of swudb.com: under each card, every printing there is of it
            format: "Picklist",
            text: "Picklist: An example deck\r\n\r\n[ ]          Darth Vader | Might of the Empire\r\n             HMW 007, HMW 279, HMW 789\r\n\r\n[ ]          Echo Caverns\r\n             IBH 002\r\n\r\n-----\r\n\r\n[ ] [ ]      Dedra Meero | With Verifiable Data\r\n             SEC 087, SEC 597, SEC 351, SEC 843, SEC 1049, SEC 1135, SEC 1092\r\n\r\n[ ] [ ] [ ]  Haymaker\r\n             LAW 168, LAW 432, LAW 670, LAWP 14, LAWP 34\r\n\r\n-----\r\n\r\nNeeded tokens: Spy, Experience, Shield\r\n\r\n",
            entries: 4,
            copies: 7,
            includes: [
                { quantity: 1, name: "Echo Caverns" },
                { asked: "Dedra Meero | With Verifiable Data", quantity: 2, name: "Dedra Meero | With Verifiable Data" },
                { quantity: 3, name: "Haymaker" },
            ],
            headings: 0,
            noise: [
                "Picklist: An example deck", "HMW 007, HMW 279, HMW 789", "IBH 002",
                "SEC 087, SEC 597, SEC 351, SEC 843, SEC 1049, SEC 1135, SEC 1092", "LAW 168, LAW 432, LAW 670, LAWP 14, LAWP 34",
                "Needed tokens: Spy, Experience, Shield",
            ],
        },
        // "Copy JSON" of swudb.com
        ...["Deck builder JSON", "whole"].map((format) => ({
            format,
            text: JSON.stringify(JSON_DECK, null, format === "whole" ? 2 : 0),
            entries: 7,
            copies: 13,
            includes: [
                { asked: "HMW_007", quantity: 1, name: "", ref: "HMW_007", section: "Leader" },
                { ref: "HMW_024", section: "Base" },
                { ref: "IC27_086", quantity: 2, set: "IC27", number: "086", section: "Deck" },
                { ref: "LAW_168", quantity: 2, section: "Sideboard" },
            ],
            // (what stands around the ids of the seven cards, all in one line)
            headings: format === "whole" ? 0 : 8,
        })),
    ],

    lines: [
        // The lines of the game's specification (its last, a JSON deck, is among the lists)
        { line: "1 | Darth Vader | Might of the Empire", expect: "found", card: "Darth Vader | Might of the Empire", ref: "HMW_007" },
        { line: "1 | Origin Tree", expect: "found", card: "Origin Tree", ref: "HMW_024" },
        { line: "1 Chirrut Imwe | I Don't Need Luck", expect: "found", card: "Chirrut Îmwe | I Don't Need Luck", ref: "LAW_046" },
        { line: "1 Benthic \"Two Tubes\" | The War Has Just Begun", expect: "found", card: "Benthic \"Two Tubes\" | The War Has Just Begun", ref: "LAW_057" },
        { line: "2 Padme Amidala | Pursuing Peace", expect: "found", card: "Padmé Amidala | Pursuing Peace", ref: "TWI_192" },
        { line: "3 Luke Skywalker", expect: "choose", why: "same-name", cards: LUKES },
        { line: "1 Jar Jar Binks | Mesa Propose...", expect: "found", card: "Jar Jar Binks | Mesa Propose…", ref: "SEC_111" },
        { line: "1 Qi'ra | Master of Teras Kasi", expect: "found", card: "Qi'ra | Master of Teräs Käsi", ref: "ASH_226" },
        { line: "SOR_001", expect: "found", card: "Director Krennic | Aspiring to Authority", ref: "SOR_001" },
        { line: "HMW_007", expect: "found", card: "Darth Vader | Might of the Empire", ref: "HMW_007" },
        { line: "1 Shield", expect: "found", card: "Shield" },
        { line: "1 C-3PO | Die, Jedi Dogs!", expect: "found", card: "C-3P0 | Die, Jedi Dogs!" },
        { line: "1 | Echo Caverns", expect: "found", card: "Echo Caverns", ref: "IBH_002" },
        { line: "3 | Marrok's Fiend Fighter | Formidable Pursuer", expect: "found", card: "Marrok's Fiend Fighter | Formidable Pursuer", ref: "ASH_241" },
        { line: "2 Han Solo | Worth the Risk", expect: "found", card: "Han Solo | Worth the Risk", ref: "SHD_013" },
        // The specification says "not found": the cards of the name are offered
        { line: "3 Darth Vader | Lord of Nothing", expect: "choose", why: "none-exact", cards: 12 },
        // And others: numbers that several cards have, first of all
        { line: "1 | Darth Vader | Dark Lord of the Sith [SOR_001]", expect: "choose", why: "none-exact", cards: ["Director Krennic | Aspiring to Authority", "Darth Vader | Dark Lord of the Sith"] },
        { line: "1 | Darth Vader | Dark Lord of the Sith [SOR_001-Prerelease-Promo]", expect: "found", card: "Darth Vader | Dark Lord of the Sith", ref: "SOR_001-Prerelease-Promo" },
        { line: "SEC 571", expect: "choose", why: "same-number", cards: ["Bardottan Ornithopter", "Willrow Hood | On the Run"] },
        { line: "1 | Willrow Hood | On the Run [SEC_571]", expect: "found", card: "Willrow Hood | On the Run", ref: "SEC_571-Standard-Foil" },
        { line: "1 | Senator Chuchi | Voice for the Voiceless [SEC_1125-Serialized-Prestige-2]", expect: "found", card: "Senator Chuchi | Voice for the Voiceless", ref: "SEC_1125-Serialized-Prestige-2" },
        // A printing by its number: a plain one before its foil
        { line: "2 TWI_192", expect: "found", card: "Padmé Amidala | Pursuing Peace", ref: "TWI_192" },
        { line: "sor-5", expect: "found", card: "Luke Skywalker | Faithful Friend", ref: "SOR_005" },
        { line: "1 | Han Solo | Worth the Risk [SHD_275]", expect: "found", card: "Han Solo | Worth the Risk", ref: "SHD_275-Showcase" },
        { line: "HMW_T001", expect: "found", card: "Shield", ref: "HMW_T001" },
        { line: "1 | Origin Tree [HMW_999]", expect: "found", card: "Origin Tree", ref: "HMW_024", printingNotFound: true },
        { line: "XYZ_123", expect: "not-found", kind: "not-found" },
        // The subtitle however it is joined to the name
        { line: "1 Darth Vader, Might of the Empire", expect: "found", card: "Darth Vader | Might of the Empire" },
        { line: "1 Darth Vader - Might of the Empire", expect: "found", card: "Darth Vader | Might of the Empire" },
        { line: "Darth Vader (Might of the Empire)", expect: "found", card: "Darth Vader | Might of the Empire" },
        { line: "1 | Darth Vader | Might of the Empre", expect: "found", card: "Darth Vader | Might of the Empire", readAs: "Darth Vader | Might of the Empire" },
        { line: "1 The Darksaber", expect: "choose", why: "same-name", cards: ["The Darksaber", "The Darksaber | Icon of Leadership", "The Darksaber | Only the Strongest Shall Rule"] },
        { line: "1 | C-3PO", expect: "choose", why: "same-name", cards: 8 },
        // Names that look like something else
        { line: "0-0-0", expect: "found", card: "0-0-0 | Translation and Torture" },
        { line: "1 BB-8", expect: "choose", why: "same-name", cards: 2 },
        { line: "2 2-1B Surgical Droid", expect: "found", card: "2-1B Surgical Droid" },
        { line: "97th Legion", expect: "found", card: "97th Legion | Keeping the Peace on Sullust" },
        { line: "2 41st Elite Corps", expect: "found", card: "41st Elite Corps" },
        { line: "1 \"Staccato Lightning\" Repeater", expect: "found", card: "\"Staccato Lightning\" Repeater" },
        { line: "1 You're All Clear, Kid", expect: "found", card: "You're All Clear, Kid" },
        { line: "1 The Force", expect: "found", card: "The Force" },
        { line: "Lightning Bolt", expect: "not-found", kind: "not-found" },
        { line: "MainDeck", expect: "no-card" },
        { line: "Sideboard (10)", expect: "no-card" },
        { line: "\"deck\": [", expect: "no-card" },
    ],
    unknownName: "Lightning Bolt",
    searchFor: "Darth Vader | Might of the Empire",
    pictureSizes: [
        // A leader's first face, lying in one set and standing in the other, and its second
        { address: pictureAddress("0001a_SWHA_SBVLX_Darth Vader_EN-1.png", "IC27_001", 0, "large"), width: 1000, height: 716 },
        { address: pictureAddress("0001a_SWH08_RBGLX_The Armorer_EN.png", "ASH_001", 0, "large"), width: 716, height: 1000 },
        { address: pictureAddress("0001b_SWHA_SBVNX_Darth Vader_EN-1.png", "IC27_001", 1, "large"), width: 716, height: 1000 },
        // A base, a unit, a promo of another size, the only face without a large picture
        { address: pictureAddress("0009_SWHA_SBXBX_City in the Clouds_EN-1.png", "IC27_009", 0, "large"), width: 1000, height: 716 },
        { address: pictureAddress("0001_SWOP0902_UGYUW_Eravana_EN.png", "HMWP_001-Weekly-Play", 0, "large"), width: 718, height: 1000 },
        { address: pictureAddress("0068_P25_SGHUT_Chewbacca_EN.png", "P25_068-SQ-Prize-Wall", 0, "large"), width: 700, height: 978 },
        { address: pictureAddress("I010002_EN_Echo_Caverns_Base_30hp_d353325a7b.png", "IBH_002", 1, "large"), width: 419, height: 300 },
        // Small copies, and tokens
        { address: pictureAddress("0001a_SWH09_RBRLX_Asajj Ventress_EN-400x286.webp", "HMW_001", 0, "large"), width: 400, height: 286 },
        { address: pictureAddress("/card_09010_T01_EN_Shield_524883ece2.png", "HMW_T001", 0, "small"), width: 286, height: 400 },
        { address: pictureAddress("/card_05010_T03_EN_The_Force_cac4384ead.png", "LOF_T003", 0, "small"), width: 400, height: 286 },
    ],

    bulk: {
        rules: bulk,
        // Its age decides, not a version
        version: "",
        files: { [CARD_LIST]: "cards.json", [PICTURE_LIST]: "pictures.json" },
        records: 154,
        allRecords: 2_596,
    },

    sharedName: { line: "3 Luke Skywalker", cards: 12 },
    typo: { line: "1 | Darth Vader | Might of the Empre", readAs: "Darth Vader | Might of the Empire" },
    unknownPrinting: { line: "1 | Origin Tree [HMW_999]", card: "Origin Tree" },
    twoFacedLine: "1 | Darth Vader | Might of the Empire",
    landscapeLine: "1 | Origin Tree",
    cardWithTokens: { name: "Dedra Meero | With Verifiable Data" },
};

describeGameModule(setup);
