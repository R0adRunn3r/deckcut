import { describe, it, expect, beforeEach, vi } from "vitest";
import type { CardInfo, ScryfallCard } from "../../../../shared/types";
import { resetScryfallHttpForTests } from "./http";
import {
    RESOLVE_MESSAGES,
    enrichCards,
    fetchCardsMetadata,
    fetchTokenParts,
    resolveCards,
    type ResolveCardsOptions,
} from "./resolve";
import { fakeScryfall, json, list, notFound, q, type RecordedRequest } from "./fakeScryfall.testutil";
import type { ScryfallApiCard } from "./types";

const img = (path: string) => `https://cards.scryfall.io/png/${path}.png`;

const solRing: ScryfallApiCard = { name: "Sol Ring", set: "c19", collector_number: "221", lang: "en", layout: "normal", type_line: "Artifact", image_uris: { png: img("sol-c19") } };
const solRingSld: ScryfallApiCard = { ...solRing, set: "sld", collector_number: "1011", image_uris: { png: img("sol-sld") } };
const bolt: ScryfallApiCard = { name: "Lightning Bolt", set: "m11", collector_number: "149", lang: "en", layout: "normal", type_line: "Instant", image_uris: { png: img("bolt-en") } };
const boltIt: ScryfallApiCard = { ...bolt, lang: "it", image_uris: { png: img("bolt-it") } };
const delver: ScryfallApiCard = {
    name: "Delver of Secrets // Insectile Aberration", set: "isd", collector_number: "51", lang: "en", layout: "transform",
    card_faces: [
        { name: "Delver of Secrets", image_uris: { png: img("delver-front") } },
        { name: "Insectile Aberration", image_uris: { png: img("delver-back") } },
    ],
};
const innkeeper: ScryfallApiCard = {
    name: "Prosperous Innkeeper", set: "afr", collector_number: "200", lang: "en", layout: "normal", type_line: "Creature — Halfling Citizen",
    image_uris: { png: img("innkeeper") },
    all_parts: [{ id: "tr", component: "token", name: "Treasure", type_line: "Token Artifact — Treasure", uri: "https://api.scryfall.com/cards/tafr/20" }],
};
const treasure: ScryfallApiCard = { name: "Treasure", set: "tafr", collector_number: "20", lang: "en", layout: "token", type_line: "Token Artifact — Treasure", image_uris: { png: img("treasure") } };

const byName = [solRing, bolt, delver, innkeeper];

function findByName(name: string): ScryfallApiCard | undefined {
    const n = name.toLowerCase();
    return byName.find((c) => c.name?.toLowerCase() === n || c.card_faces?.some((f) => f.name?.toLowerCase() === n));
}

/** A small Scryfall: collection, a few searches, fuzzy names. */
function scryfall(overrides: (req: RecordedRequest) => Response | undefined = () => undefined) {
    return fakeScryfall((req) => {
        const custom = overrides(req);
        if (custom) return custom;
        const path = req.url.pathname;

        if (path === "/cards/collection") {
            const ids = (req.body as { identifiers: Array<Record<string, string>> }).identifiers;
            const data: ScryfallApiCard[] = [];
            const not_found: unknown[] = [];
            for (const id of ids) {
                const card = id.collector_number
                    ? [...byName, solRingSld].find((c) => c.set === id.set && c.collector_number === id.collector_number)
                    : findByName(id.name);
                if (card) data.push(card); else not_found.push(id);
            }
            return json({ object: "list", data, not_found });
        }

        if (path === "/cards/search") {
            const query = q(req);
            if (query.includes("type:token") && query.includes('name:"Treasure"')) return list([treasure]);
            if (query.startsWith("lang:it") && query.includes('(e:m11 cn:"149")')) return list([boltIt]);
            if (query.includes('name:"Sol Ring"') && query.includes("set:sld")) return list([solRingSld]);
            return notFound();
        }

        if (path === "/cards/named") {
            const fuzzy = req.url.searchParams.get("fuzzy");
            if (fuzzy === "Lightnig Bolt") return json(bolt);
            return notFound();
        }

        return notFound();
    });
}

async function collect(infos: CardInfo[], options: Omit<ResolveCardsOptions, "onCard" | "onError" | "onProgress"> = {}) {
    const found: Array<{ card: ScryfallCard; query: CardInfo; printingNotFound?: true }> = [];
    const errors: Array<{ query: CardInfo; message: string }> = [];
    const progress: number[] = [];
    await resolveCards(infos, {
        ...options,
        onCard: (card, query, printingNotFound) => { found.push({ card, query, ...(printingNotFound ? { printingNotFound } : {}) }); },
        onError: (query, message) => { errors.push({ query, message }); },
        onProgress: (processed) => { progress.push(processed); },
    });
    return { found, errors, progress };
}

describe("resolveCards", () => {
    beforeEach(async () => {
        vi.mocked(fetch).mockReset();
        await resetScryfallHttpForTests();
    });

    it("resolves plain names with one collection request, in order, with progress", async () => {
        const requests = scryfall();

        const { found, errors, progress } = await collect([{ name: "Sol Ring" }, { name: "Lightning Bolt" }]);

        expect(errors).toEqual([]);
        expect(found.map((f) => f.card.name)).toEqual(["Sol Ring", "Lightning Bolt"]);
        expect(found[0].card.imageUrls).toEqual([img("sol-c19")]);
        expect(progress).toEqual([1, 2]);
        expect(requests).toHaveLength(1);
        expect(requests[0].url.pathname).toBe("/cards/collection");
        expect(requests[0].body).toEqual({ identifiers: [{ name: "Sol Ring" }, { name: "Lightning Bolt" }] });
    });

    it("looks up a set and collector number exactly", async () => {
        const requests = scryfall();

        const { found } = await collect([{ name: "Sol Ring", set: "C19", number: "221" }]);

        expect(requests[0].body).toEqual({ identifiers: [{ set: "c19", collector_number: "221" }] });
        expect(found[0].card).toMatchObject({ name: "Sol Ring", set: "c19", number: "221" });
        expect(found[0].printingNotFound).toBeUndefined();
        expect(requests).toHaveLength(1);
    });

    it.each([
        ["a number no printing of the set has", { set: "c19", number: "9999" }],
        ["a set there is not", { set: "zzz", number: "1" }],
        ["a set the card is not in", { set: "m11" }],
    ])("gives the printing the name alone brings, with that printing's set and number, and says so, for %s", async (_what, place) => {
        const requests = scryfall();

        const { found, errors } = await collect([{ name: "Sol Ring", ...place }, { name: "Lightning Bolt" }]);

        expect(errors).toEqual([]);
        const [ring, other] = found;
        expect(ring).toMatchObject({ card: { name: "Sol Ring", set: "c19", number: "221", imageUrls: [img("sol-c19")] }, query: { name: "Sol Ring", ...place }, printingNotFound: true });
        expect(other.printingNotFound).toBeUndefined();
        // The batch, the printing by itself, and one batch more for the names of all such entries
        expect(requests.map((req) => req.url.pathname)).toEqual(["/cards/collection", "/cards/search", "/cards/collection"]);
        expect(requests[2].body).toEqual({ identifiers: [{ name: "Sol Ring" }] });
    });

    it("applies the preferences to a printing that is not there, as to a name alone", async () => {
        scryfall();
        const { found } = await collect([{ name: "Sol Ring", set: "zzz", number: "1" }], { preferredSets: ["sld"] });
        expect(found[0]).toMatchObject({ card: { set: "sld", number: "1011" }, printingNotFound: true });
    });

    it("tells a slip in the name from a printing that is not there", async () => {
        scryfall((req) => (q(req).includes('set:m11 number:149 name:"Lightning Bolt"') ? list([bolt]) : undefined));
        // (a number is found whatever the name: here it is asked for as the shop writes it)
        const { found } = await collect([{ name: "Lightnig Bolt", set: "m11", number: "0149" }, { name: "Lightnig Bolt", set: "zzz", number: "1" }]);
        expect(found.map(({ card, printingNotFound }) => [card.name, card.set, card.number, printingNotFound])).toEqual([
            ["Lightning Bolt", "m11", "149", true], ["Lightning Bolt", "m11", "149", true],
        ]);
        scryfall((req) => (q(req) === 'set:m11 name:"Lightning Bolt" include:extras unique:prints lang:en' ? list([bolt]) : undefined));
        await resetScryfallHttpForTests();
        const slip = await collect([{ name: "Lightnig Bolt", set: "m11" }]);
        expect(slip.found).toMatchObject([{ card: { name: "Lightning Bolt", set: "m11" } }]);
        expect(slip.found[0].printingNotFound).toBeUndefined();
    });

    it("says that a name nobody has was not found, whatever printing it asks for", async () => {
        scryfall();
        const { found, errors } = await collect([{ name: "Xyzzy", set: "c19", number: "9999" }]);
        expect(found).toEqual([]);
        expect(errors.map(({ message }) => message)).toEqual([RESOLVE_MESSAGES.notFound]);
    });

    it("finds a token asked for by its set and number by them", async () => {
        const requests = scryfall((req) => (req.url.pathname === "/cards/collection" ? json({ object: "list", data: [treasure], not_found: [] }) : undefined));
        const { found } = await collect([{ name: "Treasure", isToken: true, set: "tafr", number: "20" }]);
        expect(requests.map((req) => req.body)).toEqual([{ identifiers: [{ set: "tafr", collector_number: "20" }] }]);
        expect(found).toMatchObject([{ card: { name: "Treasure", set: "tafr", number: "20" } }]);
        expect(found[0].printingNotFound).toBeUndefined();
    });

    it("finds tokens with a token search", async () => {
        const requests = scryfall();

        const { found } = await collect([{ name: "Treasure", isToken: true }]);

        expect(q(requests[0])).toBe('(name:"Treasure") type:token include:extras');
        expect(found[0].card).toMatchObject({ name: "Treasure", type_line: "Token Artifact — Treasure" });
    });

    it("resolves a double-faced card from its back face name, with both faces", async () => {
        scryfall();

        const { found } = await collect([{ name: "Insectile Aberration" }]);

        expect(found[0].card.name).toBe("Insectile Aberration");
        expect(found[0].card.imageUrls[0]).toBe(img("delver-back"));
        expect(found[0].card.card_faces?.map((f) => f.imageUrl)).toEqual([img("delver-front"), img("delver-back")]);
    });

    it("uses the requested language when Scryfall has that print", async () => {
        const requests = scryfall();

        const { found } = await collect([{ name: "Lightning Bolt" }], { language: "it" });

        expect(requests.some((r) => q(r).startsWith("lang:it"))).toBe(true);
        expect(found[0].card.imageUrls).toEqual([img("bolt-it")]);
        expect(found[0].card.lang).toBe("it");
    });

    it("keeps English when the requested language is missing", async () => {
        scryfall();

        const { found } = await collect([{ name: "Sol Ring" }], { language: "it" });

        expect(found[0].card.imageUrls).toEqual([img("sol-c19")]);
    });

    it("finds a misspelt name with Scryfall's fuzzy match and reports the entry asked for", async () => {
        const requests = scryfall();

        const { found, errors } = await collect([{ name: "Lightnig Bolt" }]);

        expect(errors).toEqual([]);
        expect(found[0].card.name).toBe("Lightning Bolt");
        expect(found[0].query.name).toBe("Lightnig Bolt");
        expect(requests.map((r) => r.url.pathname)).toEqual(["/cards/collection", "/cards/search", "/cards/named"]);
    });

    it("reports a name that does not exist", async () => {
        scryfall();

        const { found, errors } = await collect([{ name: "Xyzzy Nonexistent Card" }]);

        expect(found).toEqual([]);
        expect(errors).toEqual([{ query: expect.objectContaining({ name: "Xyzzy Nonexistent Card" }), message: RESOLVE_MESSAGES.notFound }]);
    });

    it("moves name-only entries to a favourite set when there is a print", async () => {
        scryfall();

        const { found } = await collect([{ name: "Sol Ring" }], { preferredSets: ["sld"] });

        expect(found[0].card.imageUrls).toEqual([img("sol-sld")]);
    });

    it("tells every card that Scryfall cannot be reached, without hammering it", async () => {
        vi.mocked(fetch).mockRejectedValue(new TypeError("Failed to fetch"));

        const { found, errors } = await collect([{ name: "Sol Ring" }, { name: "Lightning Bolt" }]);

        expect(found).toEqual([]);
        expect(errors.map((e) => e.message)).toEqual([RESOLVE_MESSAGES.network, RESOLVE_MESSAGES.network]);
        expect(vi.mocked(fetch).mock.calls.length).toBe(3); // one request, two retries
    });

    it("stops quietly when cancelled", async () => {
        scryfall();
        const controller = new AbortController();
        controller.abort();

        const { found, errors } = await collect([{ name: "Sol Ring" }], { signal: controller.signal });

        expect(found).toEqual([]);
        expect(errors).toEqual([]);
    });
});

describe("resolveCards: printing preferences", () => {
    const libraryVma: ScryfallApiCard = { name: "Library of Alexandria", set: "vma", collector_number: "303", lang: "en", digital: true, promo: false, image_uris: { png: img("loa-vma") } };
    const libraryArn: ScryfallApiCard = { ...libraryVma, set: "arn", collector_number: "76", digital: false, image_uris: { png: img("loa-arn") } };
    const picardPromo: ScryfallApiCard = { name: "Jean-Luc Picard, Luminary", set: "pspl", collector_number: "14", lang: "en", digital: false, promo: true, image_uris: { png: img("picard-promo") } };
    const picardTrc: ScryfallApiCard = { ...picardPromo, set: "trc", collector_number: "7", promo: false, image_uris: { png: img("picard-trc") } };
    const davriel: ScryfallApiCard = { name: "Davriel's Withering", set: "j21", collector_number: "16", lang: "en", digital: true, promo: false, image_uris: { png: img("davriel") } };
    const all = [libraryVma, libraryArn, picardPromo, picardTrc, davriel];
    // What POST /cards/collection answers for a bare name (Scryfall picks the newest printing)
    const defaults = [libraryVma, picardPromo, davriel];

    beforeEach(async () => {
        vi.mocked(fetch).mockReset();
        await resetScryfallHttpForTests();
    });

    /** Collection by name gives the default printing; searches honour -is:digital / -is:promo. */
    function printingScryfall() {
        return fakeScryfall((req) => {
            if (req.url.pathname === "/cards/collection") {
                const ids = (req.body as { identifiers: Array<Record<string, string>> }).identifiers;
                const data = ids
                    .map((id) => id.collector_number
                        ? all.find((c) => c.set === id.set && c.collector_number === id.collector_number)
                        : defaults.find((c) => c.name?.toLowerCase() === id.name.toLowerCase()))
                    .filter((c): c is ScryfallApiCard => !!c);
                return json({ object: "list", data, not_found: [] });
            }
            if (req.url.pathname === "/cards/search") {
                const query = q(req);
                const matches = all.filter((c) =>
                    query.includes(`!"${c.name}"`)
                    && !(query.includes("-is:digital") && c.digital)
                    && !(query.includes("-is:promo") && c.promo));
                return matches.length ? list(matches) : notFound();
            }
            if (req.url.pathname === "/cards/named") {
                return req.url.searchParams.get("fuzzy") === "jean luc picard" ? json(picardPromo) : notFound();
            }
            return notFound();
        });
    }

    it("skips a digital-only printing when a paper one exists (on by default)", async () => {
        const requests = printingScryfall();

        const { found } = await collect([{ name: "Library of Alexandria" }]);

        expect(found[0].card).toMatchObject({ set: "arn", number: "76", imageUrls: [img("loa-arn")] });
        expect(q(requests[1])).toBe('(!"Library of Alexandria") -is:digital prefer:newest');
    });

    it("keeps the digital printing when digital printings are allowed", async () => {
        const requests = printingScryfall();

        const { found } = await collect([{ name: "Library of Alexandria" }], { printing: { excludeDigital: false } });

        expect(found[0].card.set).toBe("vma");
        expect(requests).toHaveLength(1);
    });

    it("keeps a card that exists only in digital products", async () => {
        printingScryfall();

        const { found, errors } = await collect([{ name: "Davriel's Withering" }]);

        expect(errors).toEqual([]);
        expect(found[0].card.set).toBe("j21");
    });

    it("keeps promotional printings by default and avoids them when turned off", async () => {
        printingScryfall();
        const kept = await collect([{ name: "Jean-Luc Picard, Luminary" }]);
        expect(kept.found[0].card.set).toBe("pspl");

        await resetScryfallHttpForTests();
        const requests = printingScryfall();
        const avoided = await collect([{ name: "Jean-Luc Picard, Luminary" }], { printing: { includePromos: false } });
        expect(avoided.found[0].card).toMatchObject({ set: "trc", number: "7" });
        expect(q(requests[1])).toBe('(!"Jean-Luc Picard, Luminary") -is:digital -is:promo prefer:newest');
    });

    it("never changes an explicit set and number", async () => {
        const requests = printingScryfall();

        const { found } = await collect(
            [{ name: "Library of Alexandria", set: "vma", number: "303" }, { name: "Jean-Luc Picard, Luminary", set: "pspl", number: "14" }],
            { printing: { excludeDigital: true, includePromos: false } }
        );

        expect(found.map((f) => f.card.set)).toEqual(["vma", "pspl"]);
        expect(requests).toHaveLength(1);
    });

    it("applies the preferences to a name found by the fuzzy match", async () => {
        printingScryfall();

        const { found } = await collect([{ name: "jean luc picard" }], { printing: { includePromos: false } });

        expect(found[0].card.set).toBe("trc");
        expect(found[0].query.name).toBe("jean luc picard");
    });
});

describe("resolveCards: language per entry", () => {
    beforeEach(async () => {
        vi.mocked(fetch).mockReset();
        await resetScryfallHttpForTests();
    });

    it("looks up the same name in two languages", async () => {
        const requests = scryfall();

        const { found } = await collect([{ name: "Lightning Bolt" }, { name: "Lightning Bolt", language: "IT" }]);

        // The second batch is the same collection request (answered from the cache), then localised
        expect(requests.filter((r) => q(r).startsWith("lang:it"))).toHaveLength(1);
        expect(found.map((f) => [f.card.lang, f.card.imageUrls[0]])).toEqual([
            ["en", img("bolt-en")],
            ["it", img("bolt-it")],
        ]);
        // The entry comes back as it was passed in
        expect(found[1].query).toEqual({ name: "Lightning Bolt", language: "IT" });
    });

    it("lets an entry's language win over the default", async () => {
        scryfall();

        const { found } = await collect([{ name: "Lightning Bolt", language: "en" }], { language: "it" });

        expect(found[0].card.imageUrls).toEqual([img("bolt-en")]);
    });

    it("gives an unknown language code the card's error state, without asking Scryfall", async () => {
        const requests = scryfall();

        const { found, errors, progress } = await collect([{ name: "Sol Ring", language: "xx" }, { name: "Lightning Bolt", language: "jp" }]);

        expect(found).toEqual([]);
        expect(errors.map((e) => e.message)).toEqual([
            'Unknown language code "xx". Use one such as fr, de or ja.',
            'Unknown language code "jp". Did you mean "ja"?',
        ]);
        expect(progress).toEqual([1, 2]);
        expect(requests).toHaveLength(0);
    });
});

describe("metadata, enrichment and tokens", () => {
    beforeEach(async () => {
        vi.mocked(fetch).mockReset();
        await resetScryfallHttpForTests();
    });

    it("fetchTokenParts returns each card's tokens, and nothing for unknown cards", async () => {
        scryfall();

        const result = await fetchTokenParts([{ name: "Prosperous Innkeeper" }, { name: "Unknown Card" }]);

        expect(result).toEqual([
            { name: "Prosperous Innkeeper", token_parts: [expect.objectContaining({ name: "Treasure", uri: "https://api.scryfall.com/cards/tafr/20" })] },
            { name: "Unknown Card" },
        ]);
    });

    it("enrichCards keeps one entry per input, null when not found", async () => {
        scryfall();

        const result = await enrichCards([{ name: "Sol Ring" }, { name: "Unknown Card" }, { name: "Delver of Secrets" }]);

        expect(result[0]).toMatchObject({ name: "Sol Ring", set: "c19", number: "221", type_line: "Artifact" });
        expect(result[1]).toBeNull();
        expect(result[2]?.card_faces?.map((f) => f.name)).toEqual(["Delver of Secrets", "Insectile Aberration"]);
    });

    it("enrichCards throws when Scryfall cannot be reached, so the caller retries later", async () => {
        vi.mocked(fetch).mockRejectedValue(new TypeError("offline"));

        await expect(enrichCards([{ name: "Sol Ring" }])).rejects.toMatchObject({ kind: "network" });
    });

    it("fetchCardsMetadata keys results by the asked name and the real name", async () => {
        scryfall();

        const result = await fetchCardsMetadata(["insectile aberration"]);

        expect(result.get("insectile aberration")?.name).toBe("Insectile Aberration");
    });
});
