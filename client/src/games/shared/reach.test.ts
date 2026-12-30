import { describe, expect, it } from "vitest";
import type { RelayRule } from "../../../../shared/relay/types";
import { relayable, ruleAccepts } from "../../../../shared/relay/match";
import { addressesFor, reachOf, withoutRelay } from "./reach";

const picture: RelayRule = { host: "cards.example", path: "^/media/[A-Za-z0-9_.-]+\\.(jpg|png)$", query: { "": "^\\d+$", v: "^\\d{1,4}$" }, gives: "picture", keep: "once", maxBytes: 1 };
const data: RelayRule = { host: "cards.example", path: "^/api/all/$", gives: "json", keep: { days: 1 }, maxBytes: 1, orDirect: true };
const RELAY = "https://relay.example/?url=";

describe("whether something can be had on this site", () => {
    const [everything, serverOnly, relayOnly, nothing] = [[true, true], [true, false], [false, true], [false, false]].map(([server, relay]) => ({ server, relay }));

    it.each([
        ["needs nothing", { needsServer: false }, ["ok", "ok", "ok", "ok"]],
        ["needs the server", { needsServer: true }, ["ok", "ok", "needs-server", "needs-server"]],
        ["needs a relay", { needsServer: false, relay: [picture] }, ["ok", "needs-relay", "ok", "needs-relay"]],
        ["needs both", { needsServer: true, relay: [picture] }, ["ok", "needs-relay", "needs-server", "needs-server"]],
    ] as const)("%s", (_what, what, expected) => {
        expect([everything, serverOnly, relayOnly, nothing].map((site) => reachOf(what, site))).toEqual(expected);
    });
});

describe("the addresses to try", () => {
    const address = "https://cards.example/media/OP01-016.png";
    const list = "https://cards.example/api/all/";

    it("an address no rule is about is itself, with a relay or without, also when it is no address on the web", () => {
        for (const own of ["https://other.example/a.png", "/api/cards/images/mpc?id=x", "blob:x", "", "http://cards.example/media/a.png", "https://cards.example:8443/media/a.png"]) {
            expect(addressesFor(own, [picture, data], RELAY), own).toEqual([own]);
            expect(addressesFor(own, [picture, data], null), own).toEqual([own]);
        }
        expect(addressesFor(address, [], RELAY)).toEqual([address]);
    });

    it("one a rule accepts goes through the relay, and never directly", () => {
        expect(addressesFor(address, [data, picture], RELAY)).toEqual([RELAY + "https%3A%2F%2Fcards.example%2Fmedia%2FOP01-016.png"]);
        expect(addressesFor(address, [data, picture], null)).toEqual([]);
        expect(addressesFor(`${address}?1709690747`, [picture], RELAY)).toEqual([RELAY + "https%3A%2F%2Fcards.example%2Fmedia%2FOP01-016.png%3F1709690747"]);
    });

    it("one whose host answers browsers too is asked directly after the relay, or without one", () => {
        expect(addressesFor(list, [picture, data], RELAY)).toEqual([RELAY + encodeURIComponent(list), list]);
        expect(addressesFor(list, [picture, data], null)).toEqual([list]);
    });

    it("one at a host of the rules that no rule accepts cannot be had", () => {
        for (const other of ["https://cards.example/", "https://cards.example/other/a.png", `${address}?x=1`, `${address}?abc`, "https://cards.example/media/a.svg"]) {
            expect(addressesFor(other, [picture, data], RELAY), other).toEqual([]);
        }
    });

    it("the address behind one that goes through the relay is the source's own", () => {
        for (const own of [address, `${address}?1709690747`, list]) expect(withoutRelay(addressesFor(own, [picture, data], RELAY)[0], RELAY)).toBe(own);
        expect(withoutRelay(address, RELAY)).toBe(address);
        expect(withoutRelay(address, null)).toBe(address);
        expect(withoutRelay(`${RELAY}%E0%A4%A`, RELAY)).toBe(`${RELAY}%E0%A4%A`);
    });
});

describe("what a relay rule accepts", () => {
    it("the kind of address it is about", () => {
        for (const good of ["https://cards.example/media/a.png", "https://CARDS.example/media/a.png", "https://cards.example/media/a%2Db.jpg", "https://cards.example/media/a.png?v=12", "https://cards.example/media/a.png?17"]) {
            expect(ruleAccepts(picture, good), good).toBe(true);
        }
    });

    it.each([
        "http://cards.example/media/a.png", "https://cards.example:444/media/a.png", "https://user@cards.example/media/a.png", "https://user:p@cards.example/media/a.png",
        "https://cards.example/media/a.png#x", "https://x.cards.example/media/a.png", "https://cards.example.org/media/a.png", "https://cards.example./media/a.png",
        "https://cards.example/media/../api/a.png", "https://cards.example/media/%2e%2e/a.png", "https://cards.example/media%2F..%2Fa.png", "https://cards.example/media//a.png",
        "https://cards.example/media/a%5Cb.png", "https://cards.example/media/%E0%A4%A.png", "https://cards.example/media/a.png?v=x", "https://cards.example/media/a.png?v=1&w=2",
        "https://cards.example/media/a.png?v=1&v=x", "https://cards.example/media/a.png?=1", "https://cards.example/media/a.png?__proto__=1", "https://cards.example/media/a.png?toString=1",
        "https://cards.example/media/a.png?x", "//cards.example/media/a.png", "data:image/png;base64,AA", "", "not an address",
    ])("not \"%s\"", (bad) => {
        expect(ruleAccepts(picture, bad)).toBe(false);
    });

    it("no question mark's worth when it allows none", () => {
        expect(ruleAccepts(data, "https://cards.example/api/all/")).toBe(true);
        expect(ruleAccepts(data, "https://cards.example/api/all/?a=1")).toBe(false);
        expect(ruleAccepts(data, "https://cards.example/api/all/?1")).toBe(false);
    });

    it("the whole of a path, also by an expression that is anchored in part", () => {
        const loose = { ...picture, path: "^/media/a|/b\\.png$", query: { v: "1|2" } };
        expect(ruleAccepts(loose, "https://cards.example/media/a")).toBe(true);
        expect(ruleAccepts(loose, "https://cards.example/b.png?v=2")).toBe(true);
        for (const bad of ["https://cards.example/media/admin", "https://cards.example/other/b.png", "https://cards.example/media/a?v=12"]) expect(ruleAccepts(loose, bad), bad).toBe(false);
    });

    it("a plain web address is relayable; one with a port, a user or a fragment is not", () => {
        expect(relayable("https://cards.example/a?b=c")?.hostname).toBe("cards.example");
        for (const bad of ["ftp://cards.example/a", "https://cards.example:8/a", "https://u@cards.example/a", "https://cards.example/a#b"]) expect(relayable(bad), bad).toBeNull();
    });
});
