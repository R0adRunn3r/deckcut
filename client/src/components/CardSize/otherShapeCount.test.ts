import { describe, it, expect } from "vitest";
import { otherShapeCount, printsOwnBacks } from "./otherShapeCount";

const count = (ids: string[]) => ({ pictures: ids.length, cards: ids.length, imageIds: ids });

describe("pictures of another shape that are printed", () => {
    it("counts the backs only when each card's own back is printed", () => {
        expect(printsOwnBacks({ twoSidedPrinting: false, twoSidedBacks: "own", exportMode: "fronts" })).toBe(false);
        expect(printsOwnBacks({ twoSidedPrinting: false, twoSidedBacks: "own", exportMode: "visible_faces" })).toBe(false);
        expect(printsOwnBacks({ twoSidedPrinting: false, twoSidedBacks: "same", exportMode: "interleaved-all" })).toBe(true);
        expect(printsOwnBacks({ twoSidedPrinting: false, twoSidedBacks: "same", exportMode: "interleaved-custom" })).toBe(true);
        expect(printsOwnBacks({ twoSidedPrinting: false, twoSidedBacks: "same", exportMode: "backs" })).toBe(true);
        expect(printsOwnBacks({ twoSidedPrinting: true, twoSidedBacks: "own", exportMode: "fronts" })).toBe(true);
        expect(printsOwnBacks({ twoSidedPrinting: true, twoSidedBacks: "same", exportMode: "backs" })).toBe(false);
        expect(printsOwnBacks({ twoSidedPrinting: true, twoSidedBacks: "blank", exportMode: "fronts" })).toBe(false);
    });

    it("adds the backs' pictures, each picture once", () => {
        const pictures = { fronts: count(["a", "b"]), backs: count(["b", "c"]) };
        expect(otherShapeCount(pictures, false)).toBe(2);
        expect(otherShapeCount(pictures, true)).toBe(3);
        expect(otherShapeCount({ fronts: count([]), backs: count(["c"]) }, false)).toBe(0);
    });
});
