import { describe, expect, it } from "vitest";
import type { BorderColorResult } from "@/helpers/borderColor";
import type { BleedFillSettings } from "@/helpers/bleedFill";
import {
    cardFillView, changeForChoice, fillChoiceOf, projectFillControls, projectSolidPictureColour, solidColourIfChosen, solidComesFromBorder,
} from "./cardFill";

const project = (over: Partial<BleedFillSettings> = {}): BleedFillSettings => ({
    bleedFill: "extend",
    bleedSolidMode: "border",
    bleedSolidColor: "#000000",
    ...over,
});

const border = (color: string, dominant: boolean): BorderColorResult => ({
    color,
    rgb: [0, 0, 0],
    coverage: dominant ? 0.8 : 0.3,
    dominant,
    groups: [],
    samples: 100,
});

describe("fillChoiceOf / changeForChoice", () => {
    it("a card with no type of its own follows the project", () => {
        expect(fillChoiceOf({})).toBe("follow");
        expect(fillChoiceOf(undefined)).toBe("follow");
        expect(fillChoiceOf({ bleedFill: "nonsense" as never })).toBe("follow");
    });

    it("a card with its own type shows it", () => {
        expect(fillChoiceOf({ bleedFill: "mirror-soft" })).toBe("mirror-soft");
    });

    it("following clears the card's type and leaves its colour alone", () => {
        expect(changeForChoice("follow")).toEqual({ bleedFill: null });
        expect(changeForChoice("solid")).toEqual({ bleedFill: "solid" });
    });
});

describe("cardFillView", () => {
    it("says which type the project uses now beside Follow the project", () => {
        expect(cardFillView({}, project({ bleedFill: "mirror" }), undefined).followNote).toBe("Now: Mirror");
        expect(cardFillView({}, project({ bleedFill: "solid" }), undefined).followNote).toBe("Now: Solid colour");
    });

    it("shows no colour block when the card does not end up solid", () => {
        const v = cardFillView({ bleedFill: "extend" }, project({ bleedFill: "solid" }), undefined);
        expect(v.choice).toBe("extend");
        expect(v.showSolid).toBe(false);
        expect(v.advice).toBeNull();
    });

    it("a card following a solid project shows the colour block", () => {
        const v = cardFillView({}, project({ bleedFill: "solid" }), border("#16130e", true));
        expect(v.choice).toBe("follow");
        expect(v.showSolid).toBe(true);
        expect(v.colour).toBe("#16130e");
        expect(v.sourceWords).toBe("From this card's border");
        expect(v.advice).toBeNull();
        expect(v.backTo).toBeNull();
    });

    it("says the border is being measured until it is", () => {
        const v = cardFillView({ bleedFill: "solid" }, project(), undefined);
        expect(v.measuring).toBe(true);
        expect(v.colour).toBeNull();
        expect(v.advice).toBeNull();
    });

    it("advises a mirror when the border has no dominant colour", () => {
        const v = cardFillView({ bleedFill: "solid" }, project(), border("#373738", false));
        expect(v.colour).toBe("#373738");
        expect(v.advice).toBe("noDominant");
    });

    it("advises when there is no border colour to take at all", () => {
        const v = cardFillView({ bleedFill: "solid" }, project(), null);
        expect(v.colour).toBeNull();
        expect(v.advice).toBe("noBorder");
    });

    it("uses the project's colour, in words, when the project has one colour for all", () => {
        const v = cardFillView({}, project({ bleedFill: "solid", bleedSolidMode: "fixed", bleedSolidColor: "#2f7d4a" }), undefined);
        expect(v.colour).toBe("#2f7d4a");
        expect(v.sourceWords).toBe("The project's colour");
        expect(v.measuring).toBe(false);
        expect(v.backTo).toBeNull();
    });

    it("a colour chosen for the card wins, and the way back names the border", () => {
        const v = cardFillView({ bleedFill: "solid", bleedFillColor: "#204060" }, project(), border("#000000", false));
        expect(v.colour).toBe("#204060");
        expect(v.sourceWords).toBe("Chosen for this card");
        expect(v.advice).toBeNull();
        expect(v.backTo).toEqual({ label: "Back to the border colour", target: "border" });
    });

    it("the way back names the project's colour when the project has one colour for all", () => {
        const v = cardFillView({ bleedFillColor: "#204060" }, project({ bleedFill: "solid", bleedSolidMode: "fixed" }), undefined);
        expect(v.sourceWords).toBe("Chosen for this card");
        expect(v.backTo).toEqual({ label: "Back to the project's colour", target: "project" });
    });
});

describe("the colour the solid pictures show", () => {
    it("is the card's own colour first", () => {
        expect(solidColourIfChosen({ bleedFillColor: "#204060" }, project({ bleedSolidMode: "fixed", bleedSolidColor: "#2f7d4a" }), border("#000000", true))).toBe("#204060");
        expect(solidComesFromBorder({ bleedFillColor: "#204060" }, project())).toBe(false);
    });

    it("then the project's one colour for all", () => {
        expect(solidColourIfChosen({}, project({ bleedSolidMode: "fixed", bleedSolidColor: "#2f7d4a" }), undefined)).toBe("#2f7d4a");
        expect(solidComesFromBorder({}, project({ bleedSolidMode: "fixed" }))).toBe(false);
    });

    it("then the card's measured border, or nothing while it is unknown", () => {
        expect(solidComesFromBorder({}, project())).toBe(true);
        expect(solidColourIfChosen({}, project(), border("#16130e", false))).toBe("#16130e");
        expect(solidColourIfChosen({}, project(), undefined)).toBeNull();
        expect(solidColourIfChosen({}, project(), null)).toBeNull();
    });

    it("in the project's section: its one colour, or none when each card takes its own border's", () => {
        expect(projectSolidPictureColour({ bleedSolidMode: "fixed", bleedSolidColor: "#ffffff" })).toBe("#ffffff");
        expect(projectSolidPictureColour({ bleedSolidMode: "border", bleedSolidColor: "#ffffff" })).toBeNull();
    });
});

describe("projectFillControls", () => {
    it("the type is chosen only while bleed is on", () => {
        expect(projectFillControls(project(), true).typeEnabled).toBe(true);
        expect(projectFillControls(project(), false).typeEnabled).toBe(false);
    });

    it("the colour source shows only for solid, the colour only for one colour for all", () => {
        expect(projectFillControls(project({ bleedFill: "mirror" }), true)).toMatchObject({ showSource: false, showColour: false });
        expect(projectFillControls(project({ bleedFill: "solid" }), true)).toMatchObject({ showSource: true, showColour: false });
        expect(projectFillControls(project({ bleedFill: "solid", bleedSolidMode: "fixed" }), true)).toMatchObject({ showSource: true, showColour: true });
    });
});
