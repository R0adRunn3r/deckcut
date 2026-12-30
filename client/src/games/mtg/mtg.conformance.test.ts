import * as path from "node:path";
import { resetScryfallHttpForTests } from "@/data/scryfall/http";
import { describeGameModule } from "../conformance.testutil";
import { gameFolder } from "../recordedAnswers.testutil";
import { mtgModule } from "./index";

const folder = gameFolder("mtg");

describeGameModule({
    module: mtgModule,
    folder,

    lists: [
        {
            format: "Quantity and name",
            text: "4 Lightning Bolt\n4x Counterspell\nSol Ring\n\n2 Fable of the Mirror-Breaker // Reflection of Kiki-Jiki\n1 Borrowing 100,000 Arrows",
            entries: 5,
            copies: 12,
            includes: [
                { raw: "4x Counterspell", asked: "Counterspell", quantity: 4, name: "Counterspell", section: "Mainboard" },
                { raw: "Sol Ring", asked: "Sol Ring", quantity: 1, name: "Sol Ring" },
                { quantity: 2, name: "Fable of the Mirror-Breaker // Reflection of Kiki-Jiki" },
                { quantity: 1, name: "Borrowing 100,000 Arrows" },
            ],
        },
        {
            format: "Set and collector number",
            text: "Commander\n1 Krenko, Mob Boss (DDT) 52\n\nDeck\n4 Lightning Bolt (M10) 146\n1 Sol Ring [C21] {263}\n\nSideboard\n2 Duress (STA) 29",
            entries: 4,
            copies: 8,
            includes: [
                { raw: "1 Krenko, Mob Boss (DDT) 52", name: "Krenko, Mob Boss", set: "ddt", number: "52", section: "Commander" },
                { quantity: 4, name: "Lightning Bolt", set: "m10", number: "146" },
                { name: "Sol Ring", set: "c21", number: "263" },
                { quantity: 2, name: "Duress", set: "sta", number: "29", section: "Sideboard" },
            ],
            headings: 3,
        },
        {
            format: "Token",
            text: "t:Treasure\n3 t:Human Soldier",
            entries: 2,
            copies: 4,
            includes: [
                { name: "Treasure", token: true, quantity: 1 },
                { name: "Human Soldier", token: true, quantity: 3 },
            ],
        },
        {
            format: "Language, also after a set",
            text: "Sol Ring lang:fr\n2 Sol Ring (C21) 263 l:ja",
            entries: 2,
            copies: 3,
            includes: [
                { name: "Sol Ring", lang: "fr" },
                { quantity: 2, name: "Sol Ring", set: "c21", number: "263", lang: "ja" },
            ],
        },
    ],
    lines: [
        { line: "1 Sol Ring", expect: "found", card: "Sol Ring" },
        { line: "4x Sol Ring (C21) 263", expect: "found", card: "Sol Ring", ref: "c21/263" },
        { line: "2 Sol Ring (C19) 9999", expect: "found", card: "Sol Ring", ref: "frc/21", printingNotFound: true },
        { line: "Sol Ring lang:fr", expect: "found", card: "Sol Ring", lang: "fr" },
        { line: "2 Delver of Secrets", expect: "found", card: "Delver of Secrets" },
        { line: "1 Xyzzy Nonexistent Card", expect: "not-found" },
        { line: "Sideboard", expect: "no-card" },
        { line: "Deck", expect: "no-card" },
    ],
    unknownName: "Xyzzy Nonexistent Card",
    searchFor: "Sol Ring",
    pictureSizes: [
        { address: "https://cards.scryfall.io/png/front/4/c/4cbc6901-6a4a-4d0a-83ea-7eefa3b35021.png", width: 745, height: 1040 },
        { address: "https://cards.scryfall.io/large/front/4/c/4cbc6901-6a4a-4d0a-83ea-7eefa3b35021.jpg", width: 672, height: 936 },
        // A file made for printing, with an eighth of an inch of bleed
        { address: "1AbCdEfGhIjKlMnOpQrStUvWxYz012345", width: 3288, height: 4488 },
    ],

    recording: path.join(folder, "fixtures", "scryfall.recorded.json"),
    reset: () => resetScryfallHttpForTests(),
    // The spacing of the Scryfall data module's own queue (data/scryfall/http.ts)
    minSpacingMs: 100,

    otherLanguage: { line: "1 Sol Ring lang:fr", lang: "fr" },
    twoFacedLine: "1 Delver of Secrets",
    cardWithTokens: { name: "Prosperous Innkeeper" },
    // Small decks made up in the form of the sites' answers
    importers: [
        { url: "https://archidekt.com/decks/123456/a-deck", answers: { "/api/archidekt/decks/123456": "archidekt.deck.json" }, copies: 7 },
        { url: "https://moxfield.com/decks/ly1m26eBokyw3NnYO-yYNA", answers: { "/api/moxfield/decks/ly1m26eBokyw3NnYO-yYNA": "moxfield.deck.json" }, copies: 6 },
    ],
});
