import { beforeEach, describe, expect, it } from "vitest";
import { faceKey, faceKeyOf, newChoice, newGuess, resetChoiceOrderForTests } from "./choiceOrder";

const FRONT = faceKey("a", "front"), BACK = faceKey("a", "back"), OTHER = faceKey("b", "front");

describe("the order of choices", () => {
    beforeEach(resetChoiceOrderForTests);

    it("names a face by its card's front and its side, for a stored front and a stored back alike", () => {
        expect(faceKeyOf({ uuid: "a" })).toBe(FRONT);
        expect(faceKeyOf({ uuid: "k", linkedFrontId: "a" })).toBe(BACK);
    });

    it("the later choice for a face stands, the earlier does not, and other faces are not concerned", () => {
        const first = newChoice([FRONT, OTHER]);
        expect(first.stands(FRONT)).toBe(true);
        const second = newChoice([FRONT]);
        expect([first.stands(FRONT), second.stands(FRONT), first.stands(OTHER)]).toEqual([false, true, true]);
    });

    it("the moment it was made is what counts, also for faces it says later", () => {
        const first = newChoice([FRONT]);
        const second = newChoice([OTHER]);
        first.claim([OTHER]);
        expect(first.stands(OTHER)).toBe(false);
        expect(second.stands(OTHER)).toBe(true);
    });

    it("a back that comes with a front gives way to one chosen since, and an earlier choice for the back to it once written", () => {
        const front = newChoice([FRONT]);
        const back = newChoice([BACK]);
        expect(front.stands(BACK)).toBe(false);

        resetChoiceOrderForTests();
        const earlier = newChoice([BACK]);
        const later = newChoice([FRONT]);
        // Until the front's answer says whether it brings a back, the back chosen before is still wanted
        expect(earlier.stands(BACK)).toBe(true);
        later.wrote(BACK);
        expect(earlier.stands(BACK)).toBe(false);
        expect(back.stands(OTHER)).toBe(true);
    });

    it("no guess is made where the person has chosen, pending or applied, and one under way gives up", () => {
        const guess = newGuess(FRONT)!;
        expect(guess.stands(FRONT)).toBe(true);
        const choice = newChoice([FRONT]);
        expect(guess.stands(FRONT)).toBe(false);
        expect(newGuess(FRONT)).toBeNull();
        // The choice came to nothing: the window may guess again; the old guess was made before and stands too
        choice.drop();
        expect(newGuess(FRONT)).not.toBeNull();
        expect(guess.stands(FRONT)).toBe(false);
    });

    it("a choice that came to nothing does not bring back the one it replaced", () => {
        const first = newChoice([FRONT]);
        newChoice([FRONT]).drop();
        expect(first.stands(FRONT)).toBe(false);
    });

    it("dropping an earlier choice leaves a later one where it is", () => {
        const first = newChoice([FRONT]);
        const second = newChoice([FRONT]);
        first.drop();
        expect(second.stands(FRONT)).toBe(true);
        expect(newGuess(FRONT)).toBeNull();
    });
});
