/**
 * Disney Lorcana through the suite every module passes. The lists (but for the
 * one under headings, written as players do) are one real deck of
 * dreamborn.ink, as the site copies it and as its codes and links hold it;
 * fixtures/cards.json is the source's own answer, cut down to some two hundred
 * printings and to the fields that are read; fixtures/deck.html is an invented
 * deck in the form that site's pages have their data in, and nothing else.
 */
import { describeGameModule } from "../conformance.testutil";
import { gameFolder } from "../recordedAnswers.testutil";
import { lorcanaModule } from ".";
import { bulk } from "./bulk";
import { CARD_LIST, pictureAddress } from "./description";

const DECK = "https://dreamborn.ink/decks/abcdeabcdeabcdeabcde";
/** The code of the lists' deck, as links pass it on */
const CODE = "RGFzaCBQYXJyX0RvZGdlYmFsbCBEeW5hbW8kNHxEYXNoIFBhcnJfU3VwZXIgRmFzdCQ0fFJpdmVyYSBGYW1pbHkgUGhvdG8kNHxLaGFuIFN0YWRpdW1fU3RhdGUgb2YgdGhlIEFydCQ0fFJheWFfRGV0ZXJtaW5lZCBFeHBsb3JlciQ0fFlvdSBCcm9rZSBNeSBTbW9sZGVyJDR8QmVhc3QncyBDYXN0bGVfV2ludGVyIEdhcmRlbnMkMnxab290b3BpYV9Qb2xpY2UgSGVhZHF1YXJ0ZXJzJDR8"
    + "UmVtb3RlIElua2xhbmRzX0Rlc2VydCBSdWlucyQ0fEJlYXN0X1Nub3dmaWVsZCBUcm91YmxlbWFrZXIkNHxMaWxvX0J1bmRsZWQgVXAkNHxEaWFibG9fV2F0Y2hmdWwgUmF2ZW4kNHxDYXJsJ3MgSG91c2VfRmx5aW5nIEhpZ2gkNHxSYW5kYWxsIEJvZ2dzX0VudmlvdXMgQ293b3JrZXIkNHxDYXN0bGUgV3l2ZXJuX0Fib3ZlIHRoZSBDbG91ZHMkMnxGbGFzaF9FZmZpY2llbnQgQ2xlcmskNHw=";

const NUMBERED = "4 Dash Parr - Dodgeball Dynamo (13-114)\n4 Dash Parr - Super Fast (13-109)\n4 Rivera Family Photo (14-132)\n4 Khan Stadium - State of the Art (14-136)\n"
    + "4 Raya - Determined Explorer (14-177)\n4 You Broke My Smolder (13-201)\n2 Beast's Castle - Winter Gardens (11-136)\n4 Zootopia - Police Headquarters (10-203)";

describeGameModule({
    module: lorcanaModule,
    folder: gameFolder("lorcana"),

    lists: [
        {
            // dreamborn.ink, "Copy to clipboard"
            format: "Quantity, name and version",
            text: "4 Dash Parr - Dodgeball Dynamo\n4 Dash Parr - Super Fast\n4 Rivera Family Photo\n4 Khan Stadium - State of the Art\n4 Raya - Determined Explorer\n4 You Broke My Smolder\n2 Beast's Castle - Winter Gardens\n4 Zootopia - Police Headquarters",
            entries: 8,
            copies: 30,
            includes: [
                { raw: "4 Dash Parr - Dodgeball Dynamo", asked: "Dash Parr - Dodgeball Dynamo", quantity: 4, name: "Dash Parr - Dodgeball Dynamo" },
                { raw: "4 Rivera Family Photo", asked: "Rivera Family Photo", quantity: 4, name: "Rivera Family Photo" },
                { quantity: 2, name: "Beast's Castle - Winter Gardens" },
            ],
        },
        {
            // As players write it, under headings
            format: "Quantity, name and version",
            text: "Deck of the month\n\nCharacters (8)\n4x Elsa - Snow Queen\n4 Hector Rivera - Street Musician\n\nSongs:\n2 Be Prepared\n\nLocations (4)\n4 Agrabah – Marketplace\n60 cards",
            entries: 4,
            copies: 14,
            includes: [
                { raw: "4x Elsa - Snow Queen", asked: "Elsa - Snow Queen", quantity: 4, name: "Elsa - Snow Queen", section: "Characters" },
                { quantity: 2, name: "Be Prepared", section: "Songs" },
                { quantity: 4, name: "Agrabah – Marketplace", section: "Locations" },
            ],
            leftOut: ["Deck of the month"],
            headings: 3,
            noise: ["60 cards"],
        },
        {
            // What a link to duels.ink holds
            format: "With set and number",
            text: NUMBERED,
            entries: 8,
            copies: 30,
            includes: [
                { raw: "4 Dash Parr - Dodgeball Dynamo (13-114)", asked: "Dash Parr - Dodgeball Dynamo (13-114)", quantity: 4, name: "Dash Parr - Dodgeball Dynamo", set: "13", number: "114" },
                { quantity: 2, name: "Beast's Castle - Winter Gardens", set: "11", number: "136" },
            ],
        },
        {
            format: "whole",
            text: CODE,
            entries: 16,
            copies: 60,
            includes: [
                { asked: "Dash Parr - Dodgeball Dynamo", quantity: 4, name: "Dash Parr - Dodgeball Dynamo" },
                { quantity: 4, name: "You Broke My Smolder" },
                { quantity: 2, name: "Castle Wyvern - Above the Clouds" },
            ],
        },
        {
            // "Play on Ink Table"
            format: "whole",
            text: `https://inktable.net/lor/import?svc=dreamborn&name=A%20deck&id=${CODE}`,
            entries: 16,
            copies: 60,
            includes: [{ quantity: 4, name: "Flash - Efficient Clerk" }],
        },
        {
            // "Play on Lorcanito"
            format: "whole",
            text: `https://db.lorcanito.com/decks/import?source=dreambornink&name=A%20deck&list=${CODE}`,
            entries: 16,
            copies: 60,
            includes: [{ quantity: 4, name: "Flash - Efficient Clerk" }],
        },
        {
            // "Play on Duels.ink"
            format: "whole",
            text: `https://duels.ink/decks/new?import=${btoa(NUMBERED)}`,
            entries: 8,
            copies: 30,
            includes: [{ asked: "Raya - Determined Explorer (14-177)", quantity: 4, name: "Raya - Determined Explorer", set: "14", number: "177" }],
        },
    ],
    lines: [
        // The lines of the game's specification
        { line: "4 Elsa - Snow Queen", expect: "found", card: "Elsa - Snow Queen", ref: "crd_285e5cadf23a4b2b836effe0550a237a" },
        { line: "4x Elsa - Snow Queen", expect: "found", card: "Elsa - Snow Queen", ref: "crd_285e5cadf23a4b2b836effe0550a237a" },
        { line: "4 Dash Parr - Dodgeball Dynamo (13-114)", expect: "found", card: "Dash Parr - Dodgeball Dynamo", ref: "crd_8c249d35d6ec4904b10f4d9641cf5914" },
        { line: "2 Ariel's Grotto - A Secret Place", expect: "found", card: "Ariel's Grotto - A Secret Place", ref: "crd_e993888b82a845c698effa4248c9a980" },
        { line: "4 I Find 'Em, I Flatten 'Em", expect: "found", card: "I Find 'Em, I Flatten 'Em", ref: "crd_47f56a5b08b04ccda46e94744710ad9c" },
        { line: "1 Te Ka - Elemental Terror", expect: "found", card: "Te Kā - Elemental Terror", ref: "crd_97ba744205d341099f6b8a54f12eee71" },
        { line: "4 Hector Rivera - Street Musician", expect: "found", card: "Héctor Rivera - Street Musician", ref: "crd_bbcaea8f137843f088aef681b113a953" },
        { line: "3 Has Set My Heaaaaaaart . . .", expect: "found", card: "Has Set My Heaaaaaaart . . .", ref: "crd_86e375807dee4e26ab3254c11e7eed00" },
        { line: "2 Aladdin & Genie - \"Mischievous Pals\"", expect: "found", card: "Aladdin & Genie - Mischievous Pals", ref: "crd_b0820bdd94db41b597a5bafeb75e9e96" },
        {
            line: "4 Elsa", expect: "choose", why: "same-name",
            cards: ["Concerned Sister", "Exploring the Unknown", "Fierce Protector", "Gloves Off", "Ice Artisan", "Ice Maker", "Ice Surfer", "Queen Regent", "Snow Queen", "Spirit of Winter", "Storm Chaser", "The Fifth Spirit", "Trusted Sister"]
                .map((version) => `Elsa - ${version}`),
        },
        { line: "4 Dalmatian Puppy - Tail Wagger", expect: "found", card: "Dalmatian Puppy - Tail Wagger", ref: "crd_61323fccb37c45d9b2fb428f60adcf05" },
        // The specification says "not found", with Elsa's versions as a suggestion: this is how they are suggested
        { line: "4 Elsa - Ice Queen", expect: "choose", why: "none-exact", cards: 13 },
        { line: "2 Be Prepared", expect: "found", card: "Be Prepared", ref: "crd_a7c6d3aa2de6462f8d205d70a8fcc54f" },
        // (its line 14, a code with two cards in it, is in lorcana.test.ts)
        { line: "Characters (32)", expect: "no-card" },
        { line: "4 Agrabah - Marketplace", expect: "found", card: "Agrabah - Marketplace", ref: "crd_6e330a06c76a4a15b2a62a2b5d25369f" },
        // And others
        { line: "1 Elsa - Snow Queen (1-41)", expect: "found", card: "Elsa - Snow Queen", ref: "crd_cd96e3f148dd46de80ac08abe51a48e4" },
        { line: "1 Elsa - Snow Queen (P1-3)", expect: "found", card: "Elsa - Snow Queen", ref: "crd_d01b88e57beb41db97537585ad763334" },
        { line: "Elsa, Snow Queen", expect: "found", card: "Elsa - Snow Queen" },
        { line: "3 Dalmatian Puppy - Tail Wagger (3-4c)", expect: "found", card: "Dalmatian Puppy - Tail Wagger", ref: "crd_82e9ddd673ac49919082b20bcb77abbd" },
        { line: "1 Be Prepared (9-53)", expect: "choose", why: "none-exact", cards: ["Elsa - Snow Queen", "Be Prepared"] },
        { line: "2 Elsa - Snow Quen", expect: "found", card: "Elsa - Snow Queen", readAs: "Elsa - Snow Queen" },
        { line: "4 Maui - Half-Shark", expect: "found", card: "Maui - Half-Shark" },
        { line: "1 4*TOWN - Hottest Band of the Year", expect: "found", card: "4*Town - Hottest Band of the Year" },
        { line: "99 Puppies", expect: "found", card: "99 Puppies" },
        { line: "1 Lightning Bolt", expect: "not-found", kind: "not-found" },
        { line: "// a comment", expect: "no-card" },
    ],
    unknownName: "Lightning Bolt",
    searchFor: "Elsa - Snow Queen",
    pictureSizes: [
        { address: pictureAddress("full", "crd_285e5cadf23a4b2b836effe0550a237a", "1755540438"), width: 1468, height: 2048 }, // 9/53
        { address: pictureAddress("full", "crd_8212061efed6498f87b6df190c10c4fa", "1761765037"), width: 734, height: 1024 }, // 10/204, a location
        { address: pictureAddress("full", "crd_79195cfde0ae4948894c37bef02d9e6f", "1716052430"), width: 1080, height: 1509 }, // 4/219, a location
        { address: pictureAddress("full", "crd_6e330a06c76a4a15b2a62a2b5d25369f", "1755541005"), width: 1468, height: 2048 }, // 9/136, a location
        { address: pictureAddress("full", "crd_413aa60d7950479282acb68e97eaafcd", "1751505378"), width: 372, height: 520 }, // 8/125f
        { address: pictureAddress("large", "crd_c7979a7d0305443eb9ddb9b10469644d", "1716052430"), width: 674, height: 940 }, // 4/201
        { address: pictureAddress("normal", "crd_c7979a7d0305443eb9ddb9b10469644d", "1716052430"), width: 488, height: 681 }, // 4/201
        { address: pictureAddress("large", "crd_5526a660684f4be1a1abdbd210e754b2", "1709690747"), width: 859, height: 1200 }, // cp/42
    ],

    bulk: {
        rules: bulk,
        // Its age decides, not a version
        version: "",
        files: { [CARD_LIST]: "cards.json" },
        records: 186,
        allRecords: 3_519,
    },

    sharedName: { line: "4 Elsa", cards: 13 },
    typo: { line: "2 Elsa - Snow Quen", readAs: "Elsa - Snow Queen" },
    importers: [{ url: DECK, answers: { [DECK]: "deck.html" }, copies: 15 }],
});
