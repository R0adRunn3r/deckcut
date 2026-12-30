/**
 * The invented game through the suite every module passes, with its catalogue
 * in the store: the suite can carry a game that uses everything the contract has.
 */
import { describeGameModule, type ConformanceSetup } from "../conformance.testutil";
import { gameFolder } from "../recordedAnswers.testutil";
import { inventedBulk } from "./records.testutil";
import { inventedBulkModule } from "./catalogue.testutil";
import { inventedFiles, inventedRecords } from "./smallCatalogue.testutil";

const setup: ConformanceSetup = {
    module: inventedBulkModule,
    folder: gameFolder("invented"),

    lists: [
        {
            format: "Quantity and name",
            text: "A deck of mine\nLeader: Keeper of the Lamp\n\nCrew (6)\n3x Harbor Watch (red)\n2 30,000-Year Turtle\n1x Who Goes There?\n\nPlaces\n1x Old Lighthouse\nMade with Tide Decks",
            entries: 5,
            copies: 8,
            includes: [
                { raw: "Leader: Keeper of the Lamp", asked: "Keeper of the Lamp", quantity: 1, name: "Keeper of the Lamp", section: "Leader" },
                { raw: "3x Harbor Watch (red)", asked: "Harbor Watch (red)", quantity: 3, name: "Harbor Watch", variant: "red", section: "Crew" },
                { quantity: 2, name: "30,000-Year Turtle" },
                { name: "Old Lighthouse", section: "Places" },
            ],
            leftOut: ["A deck of mine"],
            headings: 2,
            noise: ["Made with Tide Decks"],
        },
        {
            format: "Printed number",
            text: "3xHB1-001\nHB2-005\n1x Keeper of the Lamp [hb1-020-a]",
            entries: 3,
            copies: 5,
            includes: [
                { raw: "3xHB1-001", asked: "HB1-001", quantity: 3, name: "", ref: "HB1-001" },
                { raw: "HB2-005", quantity: 1, ref: "HB2-005" },
                { quantity: 1, name: "Keeper of the Lamp", ref: "HB1-020-A" },
            ],
        },
        {
            format: "whole",
            text: "tide:HB1-001*3;HB1-020",
            entries: 2,
            copies: 4,
            includes: [{ ref: "HB1-001", asked: "HB1-001", quantity: 3 }, { ref: "HB1-020", quantity: 1 }],
        },
    ],
    lines: [
        { line: "3x Harbor Watch (red)", expect: "found", card: "Harbor Watch (red)", ref: "HB1-001" },
        { line: "1 Tide Caller", expect: "found", card: "Tide Caller (red)", ref: "HB1-004" },
        { line: "2xHB2-005", expect: "found", card: "Captain Nell (HB2-005)", ref: "HB2-005" },
        { line: "1x Captain Nell (PR-001)", expect: "found", card: "Captain Nell (PR-001)", ref: "PR-001" },
        { line: "1x Keeper of the Lamp [HB1-020-A]", expect: "found", card: "Keeper of the Lamp", ref: "HB1-020-A" },
        { line: "The Lamp Unbound", expect: "found", card: "Keeper of the Lamp" },
        { line: "1x Nachtmarkt", expect: "found", card: "Nachtmarkt", lang: "de", ref: "HB1-013" },
        { line: "1x Harbor Watch", expect: "choose", why: "same-name", cards: ["Harbor Watch (red)", "Harbor Watch (yellow)", "Harbor Watch (blue)"] },
        { line: "4x Captain Nell", expect: "choose", why: "same-name", cards: 4 },
        { line: "1x Fog Bell (red) [HB1-018]", expect: "choose", why: "none-exact", cards: ["Fog Bell (blue)", "Fog Bell (red)"] },
        { line: "1x Old Lighthuose", expect: "found", card: "Old Lighthouse", readAs: "Old Lighthouse" },
        { line: "1x Salt", expect: "choose", why: "none-exact", cards: ["Salt & Rope"] },
        { line: "1x Lightning Bolt", expect: "not-found", kind: "not-found" },
        { line: "Crew (6)", expect: "no-card" },
        { line: "// a comment", expect: "no-card" },
    ],
    unknownName: "Lightning Bolt",
    searchFor: "Tide Caller (red)",
    pictureSizes: [
        { address: "https://pictures.lantern-tide.example/cards/HB1-001.webp", width: 590, height: 860 },
        // Read sideways, and saved so; its back is not
        { address: "https://pictures.lantern-tide.example/cards/HB1-020.webp", width: 860, height: 590 },
        { address: "https://pictures.lantern-tide.example/cards/HB1-020_back.webp", width: 590, height: 860 },
        // Read sideways, and saved upright
        { address: "https://pictures.lantern-tide.example/cards/HB1-011.webp", width: 590, height: 860 },
    ],

    bulk: { rules: inventedBulk, version: "7", files: inventedFiles, records: inventedRecords.length, allRecords: inventedRecords.length, leftOut: { files: 1, all: 1 } },

    sharedName: { line: "1x Captain Nell", cards: 4 },
    typo: { line: "1x Old Lighthuose", readAs: "Old Lighthouse" },
    unknownPrinting: { line: "2x Old Lighthouse [HB1-999]", card: "Old Lighthouse" },
    otherLanguage: { line: "1x Nachtmarkt", lang: "de" },
    twoFacedLine: "1x Keeper of the Lamp",
    landscapeLine: "1x Old Lighthouse",
    cardWithTokens: { name: "Net Caster" },
    importers: [{ url: "https://decks.lantern-tide.example/decks/77", answers: { "https://decks.lantern-tide.example/api/decks/77": "deck.json" }, copies: 6 }],
};

describeGameModule(setup);
