import { describe, expect, it } from "vitest";
import { cutAtWord } from "./cutText";

describe("a text cut to fit", () => {
    it("stays whole when it fits", () => {
        expect(cutAtWord("Rooster", 7)).toBe("Rooster");
    });

    it("ends with a whole word, without what only leads to the next one", () => {
        expect(cutAtWord("Rooster (Promotional)", 12)).toBe("Rooster…");
        expect(cutAtWord("Tai, the Wanderer", 14)).toBe("Tai, the…");
        expect(cutAtWord("One two three", 8)).toBe("One two…");
        expect(cutAtWord("Fire & Ice and more", 9)).toBe("Fire…");
    });

    it("cuts a word that takes most of the room", () => {
        expect(cutAtWord("Donaudampfschifffahrtsgesellschaft", 12)).toBe("Donaudampfs…");
        expect(cutAtWord("A Donaudampfschifffahrtsgesellschaft", 12)).toBe("A Donaudamp…");
    });
});
