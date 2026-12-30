/**
 * Riftbound through the suite every module passes. The lists are pieces of a
 * deck as Piltover Archive copies it, of one as the publisher's articles print
 * them, and codes; the deck codes are of invented decks. fixtures/cards-*.json
 * are the source's own answers, cut down to some two hundred cards, duplicates
 * and promotion cards included, and to the fields that are read.
 */
import { describeGameModule } from "../conformance.testutil";
import { gameFolder } from "../recordedAnswers.testutil";
import { riftboundModule } from ".";
import { bulk, pageAddress, SETS_ADDRESS } from "./bulk";
import { pictureAddress } from "./description";

/** 1 Annie, Dark Child, 1 Annie, Stubborn (the champion), 7 Fury Rune, 3 Kai'Sa, Survivor, 1 Zaun Warrens; and 2 Gust aside */
const DECK_CODE = "CMAAAAAAAAAQCAAAA4AAAAABAEAAAJYAAIAQAAFKAIBACAAKCEAACAIAACUQCAABAEAAU";

describeGameModule({
    module: riftboundModule,
    folder: gameFolder("riftbound"),

    lists: [
        {
            // piltoverarchive.com, "Text list"
            format: "Quantity and name",
            text: "Legend:\n1 Annie, Dark Child\n\nChampion:\n1 Annie, Stubborn\n\nMainDeck:\n3 Cleave\n3 Void Seeker\n3 Fight or Flight\n2 Pouty Poro\n3 Kai'Sa, Survivor\n\nBattlefields:\n1 The Arena's Greatest\n1 The Dreaming Tree\n1 Zaun Warrens\n\nRunes:\n7 Fury Rune\n5 Chaos Rune\n\nSideboard:\n2 Gust\n1 Vayne, Hunter",
            entries: 14,
            copies: 34,
            includes: [
                { raw: "1 Annie, Dark Child", asked: "Annie, Dark Child", quantity: 1, name: "Annie, Dark Child", section: "Legend" },
                { quantity: 1, name: "Annie, Stubborn", section: "Champion" },
                { quantity: 3, name: "Kai'Sa, Survivor", section: "Main Deck" },
                { quantity: 1, name: "The Arena's Greatest", section: "Battlefields" },
                { quantity: 7, name: "Fury Rune", section: "Runes" },
                { quantity: 2, name: "Gust", section: "Sideboard" },
            ],
            headings: 6,
        },
        {
            // playriftbound.com, the lists of a tournament
            format: "Quantity and name",
            text: "Legend: Ornn, the Fire Below the Mountain\n\nChampion: Ornn, Forge God\n\nMain Deck\n2 Azir, Ascendant\n3 Doran's Shield\n1 Shurelya's Requiem\n3 Zhonya's Hourglass\n\n8 Calm Rune\n4 Mind Rune\n\nBattlefields\n- Aspirant's Climb\n- Obelisk of Power\n- The Papertree\n\nSideboard\n2 Charm\n1 Ornn, Forge God",
            entries: 13,
            copies: 29,
            includes: [
                { raw: "Legend: Ornn, the Fire Below the Mountain", asked: "Ornn, the Fire Below the Mountain", quantity: 1, name: "Ornn, the Fire Below the Mountain", section: "Legend" },
                { raw: "Champion: Ornn, Forge God", quantity: 1, name: "Ornn, Forge God", section: "Champion" },
                { raw: "- Aspirant's Climb", asked: "Aspirant's Climb", quantity: 1, name: "Aspirant's Climb", section: "Battlefields" },
                { quantity: 1, name: "Ornn, Forge God", section: "Sideboard" },
            ],
            headings: 3,
        },
        {
            format: "With the printing's code",
            text: "My deck\nUnits (6)\n1 Jinx, Rebel (OGN-202a)\n2x Kai'Sa - Survivor [OGN-039/298]\n1 Kai'Sa, Survivor (Alternate Art)\n1 VEN-SP1 Kai'Sa, Survivor\nTeemo, Scout OGN-197a/298\n60 cards",
            entries: 5,
            copies: 6,
            includes: [
                { raw: "1 Jinx, Rebel (OGN-202a)", asked: "Jinx, Rebel (OGN-202a)", quantity: 1, name: "Jinx, Rebel", ref: "OGN-202a", set: "OGN", number: "202a", section: "Main Deck" },
                { quantity: 2, name: "Kai'Sa - Survivor", ref: "OGN-039" },
                { quantity: 1, name: "Kai'Sa, Survivor", variant: "Alternate art" },
                { quantity: 1, name: "Kai'Sa, Survivor", ref: "VEN-SP1" },
                { quantity: 1, name: "Teemo, Scout", ref: "OGN-197a" },
            ],
            leftOut: ["My deck"],
            headings: 1,
            noise: ["60 cards"],
        },
        {
            format: "Code alone",
            text: "3 OGN-202/298\nOGN-299*/298\nogn-299s\nVEN \u2022 SP1/006\nven-r01",
            entries: 5,
            copies: 7,
            includes: [
                { raw: "3 OGN-202/298", asked: "OGN-202/298", quantity: 3, name: "", ref: "OGN-202", set: "OGN", number: "202" },
                { raw: "OGN-299*/298", quantity: 1, ref: "OGN-299*" },
                { raw: "ogn-299s", ref: "OGN-299*" },
                { ref: "VEN-SP1", number: "SP1" },
                { ref: "VEN-R01", number: "R01" },
            ],
        },
        {
            // piltoverarchive.com, "Tabletop Simulator code": one for each copy
            format: "whole",
            text: "OGS-017-1 OGN-027-1 OGN-027-1 OGN-027-1 OGN-007-1 OGN-007-1 OGN-298-1",
            entries: 4,
            copies: 7,
            includes: [
                { asked: "OGS-017", quantity: 1, ref: "OGS-017" },
                { asked: "OGN-027", quantity: 3, ref: "OGN-027" },
            ],
        },
        {
            // The one line is no card's line: it is the whole deck
            format: "Deck code",
            text: DECK_CODE,
            entries: 6,
            copies: 15,
            includes: [
                { asked: "OGS-010", quantity: 1, ref: "OGS-010", section: "Champion" },
                { asked: "OGN-007", quantity: 7, ref: "OGN-007" },
                { quantity: 2, ref: "OGN-169", section: "Sideboard" },
            ],
            headings: 1,
        },
        {
            format: "whole",
            text: `https://piltoverarchive.com/deckbuilder?code=${DECK_CODE}&from=00000000-0000-4000-8000-000000000000`,
            entries: 6,
            copies: 15,
            includes: [{ quantity: 3, ref: "OGN-039" }],
        },
    ],
    lines: [
        // The lines of the game's specification
        { line: "3 Kai'Sa, Survivor", expect: "found", card: "Kai'Sa, Survivor", ref: "OGN-039" },
        { line: "1 Annie, Dark Child", expect: "found", card: "Annie, Dark Child", ref: "OGS-017" },
        { line: "7 Fury Rune", expect: "found", card: "Fury Rune", ref: "OGN-007" },
        { line: "1 The Arena's Greatest", expect: "found", card: "The Arena's Greatest", ref: "OGN-290" },
        { line: "- Zaun Warrens", expect: "found", card: "Zaun Warrens", ref: "OGN-298" },
        { line: "1 Heisho, Shell of the World", expect: "found", card: "Heisho, Shell of the World", ref: "VEN-158" },
        { line: "3 Rek'Sai, Void Burrower", expect: "found", card: "Rek'Sai, Void Burrower", ref: "SFD-187" },
        { line: "2 B.F. Sword", expect: "found", card: "B.F. Sword", ref: "SFD-161" },
        { line: "1 Dr. Mundo - Expert", expect: "found", card: "Dr. Mundo, Expert", ref: "OGN-109" },
        { line: "Legend: Ornn, the Fire Below the Mountain", expect: "choose", why: "none-exact", cards: ["Ornn, Fire Below the Mountain"] },
        { line: "1 Agony's Embrace", expect: "not-found", kind: "not-found" },
        { line: "OGN-202a", expect: "found", card: "Jinx, Rebel", ref: "OGN-202a" },
        { line: "OGN-299*/298", expect: "found", card: "Kai'Sa, Daughter of the Void", ref: "OGN-299*" },
        { line: "2 Gold", expect: "found", card: "Gold", ref: "SFD-T03" },
        // (one card with three pictures: the specification leaves open whether it asks)
        { line: "1 Recruit", expect: "found", card: "Recruit", ref: "OGN-271" },
        { line: "1 Soul's Reflection", expect: "found", card: "Mel, Soul's Reflection", ref: "VEN-151" },
        // The specification says "not found", with Garen's cards as a suggestion: this is how they are suggested
        { line: "3 Garen, Superstar", expect: "choose", why: "none-exact", cards: ["Garen, Commander", "Garen, Might of Demacia", "Garen, Rugged"] },
        // (its line 18, the code of somebody's deck, is in riftbound.test.ts, as a deck of its own)

        // A set the card list does not have yet: by its code, by a new card's name, and beside a name it knows
        { line: "RAD-175/167", expect: "not-found", kind: "not-found" },
        { line: "1 Agony's Embrace (RAD-175)", expect: "not-found", kind: "not-found" },
        { line: "2 RAD-SP1", expect: "not-found", kind: "not-found" },
        { line: "1 Jinx, Rebel (RAD-012)", expect: "found", card: "Jinx, Rebel", ref: "OGN-202", printingNotFound: true },
        // Printings: by code in every form, and by the words of the card list
        { line: "1 Jinx, Rebel (OGN-202a)", expect: "found", card: "Jinx, Rebel", ref: "OGN-202a" },
        { line: "ogn-299-star-298", expect: "found", card: "Kai'Sa, Daughter of the Void", ref: "OGN-299*" },
        { line: "1 VEN-SP1/006", expect: "found", card: "Kai'Sa, Survivor", ref: "VEN-SP1" },
        { line: "1 Jinx - Rebel (Alternate Art)", expect: "found", card: "Jinx, Rebel", ref: "OGN-202a" },
        { line: "1 Kai'Sa - Daughter of the Void (Signature)", expect: "found", card: "Kai'Sa, Daughter of the Void", ref: "OGN-299*" },
        { line: "1 Kai'Sa, Daughter of the Void [Overnumbered]", expect: "found", card: "Kai'Sa, Daughter of the Void", ref: "OGN-299" },
        { line: "1 Annie, Dark Child (Metal)", expect: "found", card: "Annie, Dark Child", ref: "OGS-017" },
        { line: "3 Cleave (Signature)", expect: "choose", why: "none-exact", cards: ["Cleave"] },
        { line: "1 Jayce, Defender of Tomorrow (Overnumbered)", expect: "found", card: "Jayce, Defender of Tomorrow", ref: "VEN-194" },
        // A name and the code of another card
        { line: "3 Cleave (OGN-202)", expect: "choose", why: "none-exact", cards: ["Jinx, Rebel", "Cleave"] },
        // A name alone that several cards have
        { line: "1 Kai'Sa", expect: "choose", why: "same-name", cards: ["Kai'Sa, Daughter of the Void", "Kai'Sa, Evolutionary", "Kai'Sa, Survivor"] },
        // Codes of promotion cards, which show the pictures of others: of one card, of several, and of a version its card does not bring
        { line: "OPP-017/024", expect: "found", card: "Annie, Dark Child", ref: "OGS-017" },
        { line: "OPP-009", expect: "choose", why: "same-number", cards: 3 },
        { line: "OPP-007b", expect: "not-found", kind: "not-found" },
        // The other names that are easily read wrong
        { line: "3 Kai’Sa – Survivor", expect: "found", card: "Kai'Sa, Survivor", ref: "OGN-039" },
        { line: "1 Kennen, Heart of the Tempest", expect: "found", card: "Kennen, Heart of the Tempest", ref: "VEN-155" },
        { line: "2 Rune Prison", expect: "found", card: "Rune Prison" },
        { line: "2 Gearhead", expect: "found", card: "Gearhead" },
        { line: "Daisy!", expect: "found", card: "Daisy!" },
        { line: "Get Excited! x3", expect: "found", card: "Get Excited!" },
        { line: "2 Shady Spectacels", expect: "found", card: "Shady Spectacles", readAs: "Shady Spectacles" },
        { line: "Battlefields (3)", expect: "no-card" },
        { line: "MainDeck:", expect: "no-card" },
        { line: "// a comment", expect: "no-card" },
        { line: "https://piltoverarchive.com/decks/view/00000000-0000-4000-8000-000000000000", expect: "no-card" },
    ],
    unknownName: "Lightning Bolt",
    searchFor: "Kai'Sa, Survivor",
    pictureSizes: [
        { address: pictureAddress("full", "a7fe105f40df66525be51bd18e25506945a7b027-744x1039"), width: 744, height: 1039 }, // OGN-202
        { address: pictureAddress("thumb", "a7fe105f40df66525be51bd18e25506945a7b027-744x1039"), width: 372, height: 520 }, // the same, small
        { address: pictureAddress("full", "ae8e68af43400f61f7391c0a6ee339fd718a7540-1488x2078"), width: 1488, height: 2078 }, // OGN-299*
        // Battlefields: read sideways, and saved so
        { address: pictureAddress("full", "075d4b78c065a96845ac978c86af3a3349cb5501-1039x744"), width: 1039, height: 744 }, // VEN-158
        { address: pictureAddress("full", "2afd8bdfdd42b1595af0746a6c6b92879ac770d6-1038x744"), width: 1038, height: 744 }, // OGN-290
        { address: pictureAddress("thumb", "2afd8bdfdd42b1595af0746a6c6b92879ac770d6-1038x744", true), width: 520, height: 373 }, // the same, small
    ],

    bulk: {
        rules: bulk,
        // Its age decides, not a version
        version: "",
        files: { [pageAddress(1)]: "cards-1.json", [SETS_ADDRESS]: "sets.json", [pageAddress(2)]: "cards-2.json", [pageAddress(3)]: "cards-3.json" },
        records: 169,
        allRecords: 1_171,
    },

    sharedName: { line: "1 Kai'Sa", cards: 3 },
    typo: { line: "2 Shady Spectacels", readAs: "Shady Spectacles" },
    unknownPrinting: { line: "1 Jinx, Rebel (RAD-012)", card: "Jinx, Rebel" },
    landscapeLine: "1 Zaun Warrens",
    cardWithTokens: { name: "Bushwhack" },
});
