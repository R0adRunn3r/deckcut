import { describe, it, expect } from "vitest";
import {
    buildCardResponse,
    extractCardImages,
    extractTokenParts,
    getImages,
    hasPngImage,
    toPrintList,
    toScryfallCard,
} from "./cards";
import type { ScryfallApiCard } from "./types";

const delver: ScryfallApiCard = {
    name: "Delver of Secrets // Insectile Aberration",
    set: "isd",
    collector_number: "51",
    layout: "transform",
    rarity: "common",
    cmc: 1,
    type_line: "Creature — Human Wizard // Creature — Human Insect",
    card_faces: [
        { name: "Delver of Secrets", mana_cost: "{U}", colors: ["U"], image_uris: { png: "https://cards.scryfall.io/png/front/d.png", normal: "https://cards.scryfall.io/normal/front/d.jpg" } },
        { name: "Insectile Aberration", mana_cost: "", colors: ["U"], image_uris: { png: "https://cards.scryfall.io/png/back/d.png", normal: "https://cards.scryfall.io/normal/back/d.jpg" } },
    ],
};

const solRing: ScryfallApiCard = {
    name: "Sol Ring",
    set: "c19",
    collector_number: "221",
    lang: "en",
    layout: "normal",
    rarity: "uncommon",
    cmc: 1,
    mana_cost: "{1}",
    colors: [],
    type_line: "Artifact",
    image_uris: { png: "https://cards.scryfall.io/png/front/s.png", large: "https://cards.scryfall.io/large/front/s.jpg", normal: "https://cards.scryfall.io/normal/front/s.jpg" },
};

describe("extractTokenParts", () => {
    it("returns [] without related parts", () => {
        expect(extractTokenParts(null)).toEqual([]);
        expect(extractTokenParts(solRing)).toEqual([]);
    });

    it("keeps token parts, drops the card itself and duplicates", () => {
        const innkeeper: ScryfallApiCard = {
            name: "Prosperous Innkeeper",
            type_line: "Creature — Halfling Citizen",
            all_parts: [
                { id: "a", component: "combo_piece", name: "Prosperous Innkeeper", type_line: "Creature — Halfling Citizen" },
                { id: "t1", component: "token", name: "Treasure", type_line: "Token Artifact — Treasure", uri: "https://api.scryfall.com/cards/tafr/15" },
                { id: "t1", component: "token", name: "Treasure", type_line: "Token Artifact — Treasure" },
                { component: "token", name: "Food", type_line: "Token Artifact — Food" },
                { component: "token", name: "food", type_line: "Token Artifact — Food" },
                { component: "token", name: "", type_line: "Token" },
            ],
        };
        expect(extractTokenParts(innkeeper)).toEqual([
            { id: "t1", name: "Treasure", type_line: "Token Artifact — Treasure", uri: "https://api.scryfall.com/cards/tafr/15" },
            { id: undefined, name: "Food", type_line: "Token Artifact — Food", uri: undefined },
        ]);
    });

    it("recognises tokens by type line and never gives tokens to tokens", () => {
        const card: ScryfallApiCard = {
            name: "Some Card",
            all_parts: [{ component: "combo_piece", name: "Spirit", type_line: "Token Creature — Spirit" }],
        };
        expect(extractTokenParts(card).map((t) => t.name)).toEqual(["Spirit"]);
        expect(extractTokenParts({ ...card, type_line: "Token Creature — Spirit" })).toEqual([]);
        expect(extractTokenParts({ ...card, layout: "double_faced_token" })).toEqual([]);
    });
});

describe("extractCardImages / buildCardResponse", () => {
    it("uses the png of a single-faced card", () => {
        const { imageUrls, prints } = extractCardImages(solRing);
        expect(imageUrls).toEqual([solRing.image_uris!.png]);
        expect(prints).toEqual([{ imageUrl: solRing.image_uris!.png, set: "c19", number: "221", rarity: "uncommon" }]);
        expect(hasPngImage(solRing)).toBe(true);
    });

    it("puts the requested face first but keeps prints in face order", () => {
        const { imageUrls, prints } = extractCardImages(delver, "Insectile Aberration");
        expect(imageUrls).toEqual(["https://cards.scryfall.io/png/back/d.png", "https://cards.scryfall.io/png/front/d.png"]);
        expect(prints.map((p) => p.faceName)).toEqual(["Delver of Secrets", "Insectile Aberration"]);
    });

    it("builds a double-faced card with both faces and the front's stats", () => {
        const built = buildCardResponse("Delver of Secrets", undefined, undefined, delver, "en");
        expect(built.name).toBe("Delver of Secrets");
        expect(built.set).toBe("isd");
        expect(built.number).toBe("51");
        expect(built.colors).toEqual(["U"]);
        expect(built.mana_cost).toBe("{U}");
        expect(built.layout).toBe("transform");
        expect(built.card_faces).toEqual([
            { name: "Delver of Secrets", imageUrl: "https://cards.scryfall.io/png/front/d.png" },
            { name: "Insectile Aberration", imageUrl: "https://cards.scryfall.io/png/back/d.png" },
        ]);
        expect(built.token_parts).toEqual([]);
        expect(built.needs_token).toBeUndefined();
    });

    it("names a back-face request after the back face", () => {
        expect(buildCardResponse("insectile aberration", undefined, undefined, delver, "en").name).toBe("Insectile Aberration");
    });

    it("keeps the requested set and number and the requested language", () => {
        const built = buildCardResponse("Sol Ring", "C19", "221", solRing, "it");
        expect(built.set).toBe("C19");
        expect(built.number).toBe("221");
        expect(built.lang).toBe("it");
    });
});

describe("search result shapes", () => {
    it("getImages prefers png, then large, then normal", () => {
        expect(getImages(solRing)).toEqual([solRing.image_uris!.png]);
        expect(getImages({ image_uris: { large: "L", normal: "N" } })).toEqual(["L"]);
        expect(getImages({ image_uris: { normal: "N" } })).toEqual(["N"]);
        expect(getImages(delver)).toHaveLength(2);
    });

    it("toScryfallCard maps faces with thumbnails", () => {
        const card = toScryfallCard(delver);
        expect(card.card_faces?.[1]).toEqual({
            name: "Insectile Aberration",
            imageUrl: "https://cards.scryfall.io/png/back/d.png",
            thumbnailUrl: "https://cards.scryfall.io/normal/back/d.jpg",
        });
        const single = toScryfallCard(solRing);
        expect(single.card_faces).toEqual([{ name: "Sol Ring", imageUrl: solRing.image_uris!.png, thumbnailUrl: solRing.image_uris!.normal }]);
        expect(single.needs_token).toBe(false);
    });

    it("toPrintList gives one entry per face", () => {
        const prints = toPrintList([solRing, delver]);
        expect(prints.map((p) => p.faceName)).toEqual(["Sol Ring", "Delver of Secrets", "Insectile Aberration"]);
        expect(prints[0].thumbnailUrl).toBe(solRing.image_uris!.normal);
    });
});
