import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { addIdentityForTests } from "@/games/descriptions";
import { inventedIdentity } from "@/games/invented/description.testutil";
import {
    resolveImageUrl,
    shownImageUrl,
    unwrapProxiedUrl,
    imageIdentity,
} from "./imageUrl";

const withServer = { apiBase: "http://localhost:3001", serverAvailable: true };
const devProxy = { apiBase: "", serverAvailable: true };
const noServer = { apiBase: "", serverAvailable: false };

const SCRYFALL = "https://cards.scryfall.io/png/front/a/b/abc.png?1700000000";
const OTHER = "https://example.com/art/card.png";

describe("resolveImageUrl", () => {
    it("loads Scryfall and TCGdex images directly, with or without a server", () => {
        expect(resolveImageUrl(SCRYFALL, withServer)).toBe(SCRYFALL);
        expect(resolveImageUrl(SCRYFALL, noServer)).toBe(SCRYFALL);
        const tcgdex = "https://assets.tcgdex.net/en/base/base1/4/high.webp";
        expect(resolveImageUrl(tcgdex, withServer)).toBe(tcgdex);
        const symbol = "https://svgs.scryfall.io/card-symbols/W.svg";
        expect(resolveImageUrl(symbol, withServer)).toBe(symbol);
    });

    it("sends other hosts through the server proxy when there is a server", () => {
        expect(resolveImageUrl(OTHER, withServer)).toBe(
            `http://localhost:3001/api/cards/images/proxy?url=${encodeURIComponent(OTHER)}`
        );
        expect(resolveImageUrl(OTHER, devProxy)).toBe(
            `/api/cards/images/proxy?url=${encodeURIComponent(OTHER)}`
        );
    });

    it("tries other hosts directly when there is no server", () => {
        expect(resolveImageUrl(OTHER, noServer)).toBe(OTHER);
    });

    it("unwraps URLs that were stored already proxied", () => {
        const stored = `http://localhost:51234/api/cards/images/proxy?url=${encodeURIComponent(SCRYFALL)}`;
        expect(resolveImageUrl(stored, noServer)).toBe(SCRYFALL);
        expect(resolveImageUrl(stored, withServer)).toBe(SCRYFALL);

        const relative = `/api/cards/images/proxy?url=${encodeURIComponent(OTHER)}`;
        expect(resolveImageUrl(relative, noServer)).toBe(OTHER);
        expect(resolveImageUrl(relative, withServer)).toBe(
            `http://localhost:3001/api/cards/images/proxy?url=${encodeURIComponent(OTHER)}`
        );
    });

    it("rebuilds MPC image URLs on the current server and skips them without one", () => {
        const stored = "http://localhost:51234/api/cards/images/mpc?id=abc123&size=large";
        expect(resolveImageUrl(stored, withServer)).toBe("http://localhost:3001/api/cards/images/mpc?id=abc123&size=large");
        expect(resolveImageUrl(stored, noServer)).toBeNull();
        expect(resolveImageUrl("abc123&size=small", withServer)).toBe("http://localhost:3001/api/cards/images/mpc?id=abc123&size=small");
        expect(resolveImageUrl("abc123&size=small", noServer)).toBeNull();
    });

    it("keeps data, blob and relative URLs as they are", () => {
        expect(resolveImageUrl("data:image/png;base64,AAAA", noServer)).toBe("data:image/png;base64,AAAA");
        expect(resolveImageUrl("blob:http://localhost/x", withServer)).toBe("blob:http://localhost/x");
        expect(resolveImageUrl("./cardbacks/mtg.png", withServer)).toBe("./cardbacks/mtg.png");
    });

    it("keeps same-origin URLs direct", () => {
        const own = `${location.origin}/cardbacks/mtg.png`;
        expect(resolveImageUrl(own, withServer)).toBe(own);
    });

    it("returns null for empty input", () => {
        expect(resolveImageUrl("", withServer)).toBeNull();
        expect(resolveImageUrl(undefined, withServer)).toBeNull();
    });
});

describe("pictures of a source behind the relay", () => {
    const PICTURE = "https://pictures.lantern-tide.example/cards/HB1-001.webp";
    const VERSIONED = "https://pictures.lantern-tide.example/cards/HB1-012.webp?1709690747";
    const RELAY = "https://relay.example/?url=";
    const SERVER_RELAY = "http://localhost:3001/api/relay?url=";
    const through = (relay: string, address: string) => relay + encodeURIComponent(address);

    let remove: () => void;
    beforeAll(() => { remove = addIdentityForTests(inventedIdentity); });
    afterAll(() => remove());

    // What this site has, and where a picture of each kind is then loaded from (null: nowhere)
    for (const [site, context, relayed, other] of [
        ["a relay", { ...noServer, relayUrl: RELAY }, RELAY, OTHER],
        ["a relay and a server", { ...withServer, relayUrl: RELAY }, RELAY, `http://localhost:3001/api/cards/images/proxy?url=${encodeURIComponent(OTHER)}`],
        ["a server alone", { ...withServer, relayUrl: SERVER_RELAY }, SERVER_RELAY, `http://localhost:3001/api/cards/images/proxy?url=${encodeURIComponent(OTHER)}`],
        ["neither", { ...noServer, relayUrl: null }, null, OTHER],
    ] as const) {
        it(`with ${site}`, () => {
            for (const address of [PICTURE, VERSIONED]) {
                const from = relayed ? through(relayed, address) : null;
                expect(resolveImageUrl(address, context)).toBe(from);
                expect(shownImageUrl(address, context)).toBe(from);
                // Resolved again, it is the same address
                if (from) expect(resolveImageUrl(from, context)).toBe(from);
            }
            expect(resolveImageUrl(SCRYFALL, context)).toBe(SCRYFALL);
            expect(resolveImageUrl(OTHER, context)).toBe(other);
        });
    }

    it("nothing its rules do not take goes to the relay, or to its host", () => {
        const context = { ...withServer, relayUrl: RELAY };
        for (const address of ["https://pictures.lantern-tide.example/admin", `${PICTURE}?size=9`, "https://mirror.lantern-tide.example/cards/HB1-001.webp"]) {
            expect(resolveImageUrl(address, context), address).toBeNull();
            expect(shownImageUrl(address, context), address).toBeNull();
        }
    });

    it("everything else is shown on the page from where it is, as ever", () => {
        for (const address of [SCRYFALL, OTHER, "https://drive.google.com/thumbnail?id=1", "/api/cards/images/mpc?id=abc&size=small", "blob:http://localhost/x", "./cardbacks/mtg.png", ""]) {
            for (const context of [withServer, noServer, { ...withServer, relayUrl: RELAY }]) expect(shownImageUrl(address, context)).toBe(address);
        }
    });
});

describe("unwrapProxiedUrl", () => {
    it("removes nested proxy wrappers", () => {
        const once = `/api/cards/images/proxy?url=${encodeURIComponent(SCRYFALL)}`;
        const twice = `http://localhost:3001/api/cards/images/proxy?url=${encodeURIComponent(once)}`;
        expect(unwrapProxiedUrl(twice)).toBe(SCRYFALL);
    });

    it("leaves other URLs alone", () => {
        expect(unwrapProxiedUrl(OTHER)).toBe(OTHER);
    });
});

describe("helpers", () => {
    it("gives stable identities across hosts and wrappers", () => {
        const wrapped = `http://localhost:3001/api/cards/images/proxy?url=${encodeURIComponent(SCRYFALL)}`;
        expect(imageIdentity(wrapped)).toBe(imageIdentity(SCRYFALL));
        expect(imageIdentity("http://localhost:1/api/cards/images/mpc?id=xyz")).toBe("mpc:xyz");
        expect(imageIdentity(OTHER)).toBe(OTHER);
    });
});
