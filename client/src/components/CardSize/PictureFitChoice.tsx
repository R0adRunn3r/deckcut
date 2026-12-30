import { useId } from "react";
import { useSettingsStore } from "@/store/settings";
import { useCardSize } from "@/hooks/useCardSize";
import { SmallRadios } from "@/components/BleedFill/SmallRadios";
import { fillTypeStrings } from "@/components/BleedFill/strings";
import { hintClass, labelClass } from "@/components/TwoSided/common/styles";
import type { PictureFit } from "@/helpers/cardSize";
import { useOtherShapeCount } from "./useOtherShapeCount";
import { sizeText, sizeUnit } from "./format";
import { pictureFitStrings as S } from "./strings";

/** Lets the link in the card size control move the focus here. */
export const PICTURE_FIT_FOCUS_SELECTOR = "[data-picture-fit] input:checked";

/** How pictures of another shape than the card are fitted. Hidden when the project prints none. */
export function PictureFitChoice() {
    const count = useOtherShapeCount();
    const pictureFit = useSettingsStore((s) => s.pictureFit);
    const setPictureFit = useSettingsStore((s) => s.setPictureFit);
    const bleedEdge = useSettingsStore((s) => s.bleedEdge);
    const bleedFill = useSettingsStore((s) => s.bleedFill);
    const customUnit = useSettingsStore((s) => s.cardSizeUnit);
    const size = useCardSize();
    const ids = useId();

    if (count === 0) return null;

    return (
        <div data-picture-fit>
            <span id={`${ids}-label`} className={labelClass}>{S.heading}</span>
            <p id={`${ids}-count`} className={`mt-0.5 ${hintClass}`}>{S.count(count, sizeText(size, sizeUnit(size, customUnit)))}</p>
            <SmallRadios<PictureFit>
                className="mt-1.5"
                name={`${ids}-fit`}
                labelledBy={`${ids}-label`}
                describedBy={`${ids}-count`}
                value={pictureFit}
                onChange={setPictureFit}
                options={[
                    { value: "fill", label: S.fill, detail: S.fillDetail },
                    { value: "whole", label: S.whole, detail: bleedEdge ? S.wholeDetail(fillTypeStrings[bleedFill].name) : S.wholeNoBleed },
                ]}
            />
            <div className="mt-4 -mx-4 border-t border-gray-200 dark:border-gray-600" />
        </div>
    );
}
