import { describe, it, expect } from "vitest";
import { focusRing } from "./styles";

describe("the keyboard focus ring", () => {
    it("states the outline's style with its width, which the pointer's focus sets to none", () => {
        // In Tailwind 4 "outline-none" sets the style to none, and "outline-2" alone keeps it
        const classes = focusRing.split(" ");
        expect(classes).toContain("focus-visible:outline-2");
        expect(classes).toContain("focus-visible:outline-solid");
    });
});
