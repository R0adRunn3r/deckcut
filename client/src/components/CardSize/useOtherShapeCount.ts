import { useMemo } from "react";
import { useSettingsStore } from "@/store/settings";
import { useOtherShapePictures } from "@/hooks/useOtherShapePictures";
import { otherShapeCount, printsOwnBacks } from "./otherShapeCount";

export function useOtherShapeCount(): number {
    const pictures = useOtherShapePictures();
    const ownBacks = useSettingsStore(printsOwnBacks);
    return useMemo(() => otherShapeCount(pictures, ownBacks), [pictures, ownBacks]);
}
