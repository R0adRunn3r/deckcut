/**
 * Yu-Gi-Oh! through the suite every module passes, on files cut down from the
 * source's own and on an example deck in each form the source's site gives one.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { describeGameModule, type ConformanceSetup } from "../conformance.testutil";
import { gameFolder } from "../recordedAnswers.testutil";
import { bulk } from "./bulk";
import { yugiohModule } from "./index";

const folder = gameFolder("yugioh");
const paste = (file: string) => fs.readFileSync(path.join(folder, "fixtures", file), "utf-8");
const DATA = "https://db.ygoprodeck.com/api/v7";
const PICTURES = "https://images.ygoprodeck.com/images";

const setup: ConformanceSetup = {
    module: yugiohModule,
    folder,

    lists: [
        {
            format: "Quantity and name",
            text: paste("example-deck.list.txt"),
            entries: 12,
            copies: 19,
            includes: [
                { raw: "3 Ash Blossom & Joyous Spring", asked: "Ash Blossom & Joyous Spring", quantity: 3, name: "Ash Blossom & Joyous Spring", section: "Main" },
                { quantity: 1, name: "Number 39: Utopia", section: "Extra" },
            ],
            headings: 4,
            noise: ["// Yu-Gi-Oh! Deck List"],
        },
        {
            // As shared in a chat: other quotes, dashes and capitals than the source's
            format: "Quantity and name",
            text: "Main Deck (16)\n1 Dark Spirit of Malice\n3 Unchained Twins – Sarama\n3 Graff, Malebranche of the Burning Abyss\n2 Tour Guide From the Underworld\n\n1 Spirit Message “I”\n3 Dark Spirit’s Mastery\n3 Abominable Chamber of the Unchained\n\nSide Deck:\nEffect Veiler x2\nthanks for looking",
            entries: 8,
            copies: 18,
            includes: [
                { quantity: 3, name: "Unchained Twins – Sarama", section: "Main" },
                { raw: "Effect Veiler x2", asked: "Effect Veiler", quantity: 2, name: "Effect Veiler", section: "Side" },
            ],
            leftOut: ["thanks for looking"],
            headings: 2,
        },
        {
            format: "YDK file (passcodes)",
            text: `#created by a player\r\n${paste("example-deck.ydk.txt")}`,
            entries: 19,
            copies: 19,
            includes: [
                { raw: "14558127", asked: "14558127", quantity: 1, name: "", ref: "14558127", section: "Main" },
                { ref: "1861629", section: "Extra" },
                { ref: "27551", section: "Side" },
            ],
            headings: 3,
            noise: ["#created by a player"],
        },
        {
            // The one line is no card's line: it is the whole deck
            format: "YDKe link",
            text: paste("example-deck.ydke.txt"),
            entries: 12,
            copies: 19,
            includes: [
                { ref: "14558127", asked: "14558127", quantity: 3, section: "Main" },
                { ref: "1861629", quantity: 2, section: "Extra" },
                { ref: "24508238", quantity: 2, section: "Side" },
            ],
            headings: 1,
        },
        {
            format: "Set code",
            text: "3 Ash Blossom & Joyous Spring (RA01-EN008)\n1 Dark Magician LOB-005\nBLCR-EN015",
            entries: 3,
            copies: 5,
            includes: [
                { quantity: 3, name: "Ash Blossom & Joyous Spring", number: "RA01-EN008" },
                { quantity: 1, name: "Dark Magician", number: "LOB-005" },
                { quantity: 1, asked: "BLCR-EN015", number: "BLCR-EN015" },
            ],
        },
    ],
    lines: [
        { line: "3 Ash Blossom & Joyous Spring", expect: "found", card: "Ash Blossom & Joyous Spring", ref: "14558127" },
        { line: "3x Ash Blossom & Joyous Spring", expect: "found", card: "Ash Blossom & Joyous Spring", ref: "14558127" },
        { line: "14558127", expect: "found", card: "Ash Blossom & Joyous Spring", ref: "14558127" },
        { line: "46986415", expect: "found", card: "Dark Magician", ref: "46986415" },
        { line: "1 Dark Magician", expect: "found", card: "Dark Magician", ref: "46986414" },
        { line: "1 Spirit Message “I”", expect: "found", card: "Spirit Message \"I\"", ref: "31893528" },
        { line: "3 Unchained Twins – Sarama", expect: "found", card: "Unchained Twins - Sarama", ref: "31588572" },
        { line: "3 Dark Spirit’s Mastery", expect: "found", card: "Dark Spirit's Mastery", ref: "14386013" },
        { line: "2 Evil Twin Ki-sikil", expect: "found", card: "Evil★Twin Ki-sikil" },
        { line: "1 Hero Flash", expect: "choose", why: "same-name", cards: ["H.E.R.O. Flash!", "Hero Flash!!"] },
        { line: "1 Ectoplasmic Fortification", expect: "found", card: "Ectoplasmic Fortification" },
        { line: "1 30,000-Year White Turtle", expect: "found", card: "30,000-Year White Turtle" },
        { line: "3 Ash Blossom & Joyous Spring (RA01-EN008)", expect: "found", card: "Ash Blossom & Joyous Spring", ref: "14558127" },
        { line: "1 Ash Blosom", expect: "not-found", kind: "not-found" },
        { line: "12345678", expect: "not-found", kind: "not-found" },
        { line: "1 Blue-Eyes", expect: "choose", why: "none-exact", cards: 24 },
        { line: "1 Ancient Gear Token", expect: "found", card: "Ancient Gear Token" },
        { line: "== EXTRA DECK (15 cards) ==", expect: "no-card" },
        { line: "!side ", expect: "no-card" },
        { line: "1 Abgestimmter Magier", expect: "not-found", kind: "not-found" },

        // The other names that are easily read wrong
        { line: "1 K9-OO Lupis", expect: "found", card: "K9-ØØ Lupis" },
        { line: "1 Chirubime, Princess of Autumn Leaves", expect: "found", card: "Chirubimé, Princess of Autumn Leaves" },
        { line: "1 \"Infernoble Arms - Durendal\"", expect: "found", card: "\"Infernoble Arms - Durendal\"" },
        { line: "1 Layer 19: \"Preventing the Invasion! The Pitch-Black Super Quantum!!\"", expect: "found", card: "Layer 19: \"Preventing the Invasion! The Pitch-Black Super Quantum!!\"" },
        { line: "1 Rai-Mei", expect: "found", card: "Rai-Mei" },
        { line: "1 Raimei", expect: "found", card: "Raimei" },
        { line: "1 ???", expect: "found", card: "???" },
        { line: "1 D/D Ark", expect: "found", card: "D/D Ark" },
        { line: "1 Arcanite Magician/Assault Mode", expect: "found", card: "Arcanite Magician/Assault Mode" },
        { line: "1 7", expect: "found", card: "7" },
        { line: "7 Colored Fish", expect: "found", card: "7 Colored Fish" },
        { line: "2 7 Colored Fish", expect: "found", card: "7 Colored Fish" },
        { line: "1 TG-SX1", expect: "found", card: "TG-SX1" },
        // One letter apart: each is itself, and a slip that fits both is neither
        { line: "1 Buster Dragon", expect: "found", card: "Buster Dragon" },
        { line: "1 Luster Dragon", expect: "found", card: "Luster Dragon" },
        { line: "1 Muster Dragon", expect: "not-found", kind: "not-found" },
        // Passcodes: of three digits, filled up with zeros, after a name, and not of the card named
        { line: "483", expect: "found", card: "Parallel Teleport" },
        { line: "01861629", expect: "found", card: "Decode Talker", ref: "1861629" },
        { line: "1 Dark Magician [46986416]", expect: "found", card: "Dark Magician", ref: "46986416" },
        { line: "1 Dark Magician [14558127]", expect: "choose", why: "none-exact", cards: ["Ash Blossom & Joyous Spring", "Dark Magician"] },
        // Set codes
        { line: "1 RA01-EN008", expect: "found", card: "Ash Blossom & Joyous Spring" },
        { line: "1 BLCR-EN015", expect: "choose", why: "same-number", cards: ["Advanced Crystal Beast Cobalt Eagle", "Advanced Crystal Beast Sapphire Pegasus"] },
        { line: "1 Advanced Crystal Beast Sapphire Pegasus (BLCR-EN015)", expect: "found", card: "Advanced Crystal Beast Sapphire Pegasus" },
        { line: "1 Dark Magician (RA01-EN008 Ultra Rare)", expect: "choose", why: "none-exact", cards: ["Ash Blossom & Joyous Spring", "Dark Magician"] },
        // A part of a name
        { line: "3 Ash Blossom", expect: "choose", why: "none-exact", cards: ["Ash Blossom & Joyous Spring"] },
        { line: "2 Ash Blosom & Joyous Spring", expect: "found", card: "Ash Blossom & Joyous Spring", readAs: "Ash Blossom & Joyous Spring" },
        { line: "ydke://not a deck", expect: "no-card" },
    ],
    unknownName: "Zzyzx Road Marker",
    searchFor: "Dark Magician",
    pictureSizes: [
        { address: `${PICTURES}/cards/14558127.jpg`, width: 813, height: 1185 },
        { address: `${PICTURES}/cards_small/14558127.jpg`, width: 268, height: 391 },
        // Not out in English yet, and a Skill Card
        { address: `${PICTURES}/cards/101404027.jpg`, width: 480, height: 700 },
        { address: `${PICTURES}/cards/300202007.jpg`, width: 421, height: 614 },
    ],

    bulk: {
        rules: bulk,
        version: "148.50",
        files: {
            [`${DATA}/checkDBVer.php`]: "version.json",
            [`${DATA}/cardinfo.php`]: "cardinfo.json",
            [`${DATA}/cardsets.php`]: "cardsets.json",
        },
        records: 203,
        allRecords: 14_752,
    },

    sharedName: { line: "1 Hero Flash", cards: 2 },
    typo: { line: "1 Efect Veiler", readAs: "Effect Veiler" },
    cardWithTokens: { name: "Scapegoat" },
    importers: [{ url: "https://ygoprodeck.com/deck/an-example-deck-1", answers: { "https://ygoprodeck.com/deck/an-example-deck-1": "example-deck.html" }, copies: 19 }],
};

describeGameModule(setup);
