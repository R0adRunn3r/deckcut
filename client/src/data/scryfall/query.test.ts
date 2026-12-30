import { describe, it, expect } from "vitest";
import {
    constructScryfallQuery,
    convertBracketSets,
    isKnownToken,
    parseTypePrefix,
    type TypeCatalogs,
} from "./query";

const catalogs: TypeCatalogs = {
    types: new Set(["artifact", "creature", "legendary", "human", "soldier", "treasure", "elf", "warrior", "role"]),
    tokenSubtypes: new Set(["human", "soldier", "treasure", "elf", "warrior", "role"]),
};

describe("isKnownToken", () => {
    it("accepts phrases made only of token subtypes", () => {
        expect(isKnownToken("treasure", catalogs)).toBe(true);
        expect(isKnownToken("Human Soldier", catalogs)).toBe(true);
        expect(isKnownToken("sol ring", catalogs)).toBe(false);
        expect(isKnownToken("", catalogs)).toBe(false);
    });
});

describe("parseTypePrefix", () => {
    it("treats quoted and underscored names as tokens", () => {
        expect(parseTypePrefix('t:"human soldier"', catalogs)).toEqual({ query: "human soldier", isToken: true });
        expect(parseTypePrefix("t:'marit lage' set:csp", catalogs)).toEqual({ query: "marit lage set:csp", isToken: true });
        expect(parseTypePrefix("t:human_soldier", catalogs)).toEqual({ query: "human soldier", isToken: true });
    });

    it("treats t:token <name> as a token search", () => {
        expect(parseTypePrefix("t:token Marit Lage", catalogs)).toEqual({ query: "Marit Lage", isToken: true });
    });

    it("passes real type filters through", () => {
        expect(parseTypePrefix("t:creature", catalogs)).toEqual({ query: "t:creature", isToken: false });
        expect(parseTypePrefix("t:legend", catalogs)).toEqual({ query: "t:legend", isToken: false });
    });

    it("adds include:extras when a type is also a token name", () => {
        expect(parseTypePrefix("t:human soldier", catalogs)).toEqual({ query: "t:human soldier include:extras", isToken: false });
    });

    it("adds include:extras to a plain token name", () => {
        expect(parseTypePrefix("treasure", catalogs)).toEqual({ query: "treasure include:extras", isToken: false });
        expect(parseTypePrefix("Sol Ring", catalogs)).toEqual({ query: "Sol Ring", isToken: false });
    });
});

describe("query helpers", () => {
    it("turns bracket set codes into set: filters", () => {
        expect(convertBracketSets("Sol Ring [c19]").trim()).toBe("Sol Ring  set:c19");
        expect(convertBracketSets("Forest (m21)")).toContain("set:m21");
        expect(convertBracketSets("(c:r OR c:g)")).toBe("(c:r OR c:g)");
    });

    it("appends unique: unless the query chooses one", () => {
        expect(constructScryfallQuery("Sol Ring")).toBe("Sol Ring unique:prints");
        expect(constructScryfallQuery("Sol Ring", "art")).toBe("Sol Ring unique:art");
        expect(constructScryfallQuery("Sol Ring unique:cards")).toBe("Sol Ring unique:cards");
        expect(constructScryfallQuery("   ")).toBe("");
    });
});
