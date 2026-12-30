import type { Store } from "@/store/settings";
import type { OtherShapePictures } from "@/hooks/useOtherShapePictures";

const MODES_WITH_BACKS: readonly Store["exportMode"][] = ["interleaved-all", "interleaved-custom", "backs"];

/** Whether the project prints each card's own back. */
export function printsOwnBacks(s: Pick<Store, "twoSidedPrinting" | "twoSidedBacks" | "exportMode">): boolean {
    return s.twoSidedPrinting ? s.twoSidedBacks === "own" : MODES_WITH_BACKS.includes(s.exportMode);
}

/** Number of pictures whose shape differs from the card's. One used as both front and back counts once. */
export function otherShapeCount(pictures: OtherShapePictures, ownBacks: boolean): number {
    if (!ownBacks) return pictures.fronts.pictures;
    return new Set([...pictures.fronts.imageIds, ...pictures.backs.imageIds]).size;
}
