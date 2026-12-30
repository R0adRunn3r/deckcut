import { CONSTANTS } from "@/constants/commonConstants";
import { useSettingsStore } from "@/store/settings";
import React, { memo } from "react";

type Props = {
    guideWidth: number;
    guideColor: string;
    perCardGuideStyle: string;
    guidePlacement: string;
    guideOffset: number | string;
    imageBleedWidth?: number;
};

export const CardGuides = memo(function CardGuides({
    guideWidth,
    guideColor,
    perCardGuideStyle,
    guidePlacement,
    guideOffset,
    imageBleedWidth
}: Props) {
    const CARD_CORNER_RADIUS_MM = useSettingsStore((state) => state.cardCornerRadiusMm);
    if (perCardGuideStyle === 'none') return null;

    return (
        <div className="pointer-events-none z-10 absolute inset-0">
            {(perCardGuideStyle === 'corners' || perCardGuideStyle === 'dashed-corners') ? (
                (() => {
                    if (guideWidth <= 0) return null;

                    // guideWidth is in CSS pixels (96 DPI)
                    const guideWidthPx = Math.max(1, Math.round(guideWidth));
                    // Outside: the whole stroke lies beyond the cut line
                    const offsetCalc = guidePlacement === 'outside'
                        ? (val: number | string) => `calc(${typeof val === 'number' ? `${val}px` : val} - ${guideWidthPx}px)`
                        : (val: number | string) => typeof val === 'number' ? `${val}px` : val;

                    // 2.5 times a 2.5 mm corner radius
                    const legLengthMm = 6.25;
                    const length = guidePlacement === 'outside'
                        ? `calc(${legLengthMm}mm + ${guideWidthPx}px)`
                        : `${legLengthMm}mm`;

                    const isDashed = perCardGuideStyle === 'dashed-corners';

                    const getBackgroundStyle = (direction: string): React.CSSProperties => {
                        if (isDashed) {
                            // The two legs (12.5 mm) hold 5 dashes and 4 gaps of 0.6 dash, 7.4 dashes in all;
                            // half a dash of each leg meets at the corner, where the gradient starts
                            const totalL = 12.5;
                            const d = totalL / 7.4; // mm
                            const g = d * 0.6; // mm

                            const dPx = (d * CONSTANTS.DISPLAY_MM_TO_PX);
                            const gPx = (g * CONSTANTS.DISPLAY_MM_TO_PX);

                            return {
                                background: `repeating-linear-gradient(${direction}, ${guideColor} 0px, ${guideColor} ${dPx / 2}px, transparent ${dPx / 2}px, transparent ${dPx / 2 + gPx}px, ${guideColor} ${dPx / 2 + gPx}px, ${guideColor} ${dPx / 2 + gPx + dPx}px, transparent ${dPx / 2 + gPx + dPx}px, transparent ${dPx / 2 + gPx + dPx + gPx}px, ${guideColor} ${dPx / 2 + gPx + dPx + gPx}px, ${guideColor} ${dPx / 2 + gPx + dPx + gPx + dPx}px)`,
                            };
                        }
                        return { backgroundColor: guideColor };
                    };

                    return (
                        <>
                            <div
                                data-testid="guide-top-left-h"
                                style={{
                                    position: "absolute",
                                    top: offsetCalc(guideOffset),
                                    left: offsetCalc(guideOffset),
                                    width: length,
                                    height: `${guideWidthPx}px`,
                                    ...getBackgroundStyle('to right'),
                                }}
                            />
                            <div
                                data-testid="guide-top-left-v"
                                style={{
                                    position: "absolute",
                                    top: offsetCalc(guideOffset),
                                    left: offsetCalc(guideOffset),
                                    width: `${guideWidthPx}px`,
                                    height: length,
                                    ...getBackgroundStyle('to bottom'),
                                }}
                            />

                            <div
                                data-testid="guide-top-right-h"
                                style={{
                                    position: "absolute",
                                    top: offsetCalc(guideOffset),
                                    right: offsetCalc(guideOffset),
                                    width: length,
                                    height: `${guideWidthPx}px`,
                                    ...getBackgroundStyle('to left'),
                                }}
                            />
                            <div
                                data-testid="guide-top-right-v"
                                style={{
                                    position: "absolute",
                                    top: offsetCalc(guideOffset),
                                    right: offsetCalc(guideOffset),
                                    width: `${guideWidthPx}px`,
                                    height: length,
                                    ...getBackgroundStyle('to bottom'),
                                }}
                            />

                            <div
                                data-testid="guide-bottom-left-h"
                                style={{
                                    position: "absolute",
                                    bottom: offsetCalc(guideOffset),
                                    left: offsetCalc(guideOffset),
                                    width: length,
                                    height: `${guideWidthPx}px`,
                                    ...getBackgroundStyle('to right'),
                                }}
                            />
                            <div
                                data-testid="guide-bottom-left-v"
                                style={{
                                    position: "absolute",
                                    bottom: offsetCalc(guideOffset),
                                    left: offsetCalc(guideOffset),
                                    width: `${guideWidthPx}px`,
                                    height: length,
                                    ...getBackgroundStyle('to top'),
                                }}
                            />

                            <div
                                data-testid="guide-bottom-right-h"
                                style={{
                                    position: "absolute",
                                    bottom: offsetCalc(guideOffset),
                                    right: offsetCalc(guideOffset),
                                    width: length,
                                    height: `${guideWidthPx}px`,
                                    ...getBackgroundStyle('to left'),
                                }}
                            />
                            <div
                                data-testid="guide-bottom-right-v"
                                style={{
                                    position: "absolute",
                                    bottom: offsetCalc(guideOffset),
                                    right: offsetCalc(guideOffset),
                                    width: `${guideWidthPx}px`,
                                    height: length,
                                    ...getBackgroundStyle('to top'),
                                }}
                            />
                        </>
                    );
                })()
            ) : (perCardGuideStyle === 'rounded-corners' || perCardGuideStyle === 'dashed-rounded-corners') ? (
                (() => {
                    if (guideWidth <= 0) return null;

                    const guideWidthPx = Math.max(1, Math.round(guideWidth));

                    // The card's own bleed takes precedence over guideOffset
                    let offsetPx = 0;
                    if (imageBleedWidth !== undefined) {
                        offsetPx = CONSTANTS.DISPLAY_MM_TO_PX * imageBleedWidth;
                    } else if (typeof guideOffset === 'number') {
                        offsetPx = guideOffset;
                    } else if (typeof guideOffset === 'string' && guideOffset.endsWith('mm')) {
                        offsetPx = CONSTANTS.DISPLAY_MM_TO_PX * parseFloat(guideOffset);
                    }

                    // Avoids sub-pixel rendering
                    const roundedOffsetPx = Math.round(offsetPx);

                    const pos = guidePlacement === 'outside'
                        ? roundedOffsetPx - guideWidthPx
                        : roundedOffsetPx;

                    const radiusPx = Math.round(CONSTANTS.DISPLAY_MM_TO_PX * CARD_CORNER_RADIUS_MM);
                    const W = radiusPx + guideWidthPx;

                    const w = guideWidthPx;
                    // The stroke is centred on the path: its inner edge follows the card's corner, for both placements
                    const Rc = radiusPx + w / 2;

                    // The top-left corner, an arc centred at (W, W); the others are rotations of it
                    const start = w / 2;
                    const pathData = `M ${start} ${W} A ${Rc} ${Rc} 0 0 1 ${W} ${start}`;

                    const commonStyle: React.CSSProperties = {
                        position: 'absolute',
                        width: `${W}px`,
                        height: `${W}px`,
                        pointerEvents: 'none',
                    };

                    const isDashedCorner = perCardGuideStyle === 'dashed-rounded-corners';
                    const strokeDash = isDashedCorner ? `${Math.max(3, w)}` : undefined;

                    return (
                        <>
                            <svg style={{ ...commonStyle, top: `${pos}px`, left: `${pos}px` }}>
                                <path d={pathData} fill="none" stroke={guideColor} strokeWidth={w} strokeLinecap="butt" strokeDasharray={strokeDash} />
                            </svg>

                            <svg style={{ ...commonStyle, top: `${pos}px`, right: `${pos}px`, transform: 'rotate(90deg)' }}>
                                <path d={pathData} fill="none" stroke={guideColor} strokeWidth={w} strokeLinecap="butt" strokeDasharray={strokeDash} />
                            </svg>

                            <svg style={{ ...commonStyle, bottom: `${pos}px`, right: `${pos}px`, transform: 'rotate(180deg)' }}>
                                <path d={pathData} fill="none" stroke={guideColor} strokeWidth={w} strokeLinecap="butt" strokeDasharray={strokeDash} />
                            </svg>

                            <svg style={{ ...commonStyle, bottom: `${pos}px`, left: `${pos}px`, transform: 'rotate(270deg)' }}>
                                <path d={pathData} fill="none" stroke={guideColor} strokeWidth={w} strokeLinecap="butt" strokeDasharray={strokeDash} />
                            </svg>
                        </>
                    );
                })()
            ) : (
                (() => {
                    if (guideWidth <= 0) return null;

                    const guideWidthPx = Math.max(1, Math.round(guideWidth));

                    const isSquare = perCardGuideStyle === 'solid-squared-rect' || perCardGuideStyle === 'dashed-squared-rect';
                    const isDashed = perCardGuideStyle === 'dashed-rounded-rect' || perCardGuideStyle === 'dashed-squared-rect';

                    let offsetMm: number;
                    if (imageBleedWidth !== undefined) {
                        offsetMm = imageBleedWidth;
                    } else if (typeof guideOffset === 'string' && guideOffset.endsWith('mm')) {
                        offsetMm = parseFloat(guideOffset);
                    } else if (typeof guideOffset === 'number') {
                        offsetMm = (guideOffset * CONSTANTS.DISPLAY_MM_TO_PX);
                    } else {
                        offsetMm = 0;
                    }

                    const offsetValue = `${offsetMm}mm`;
                    const positionOffset = guidePlacement === 'outside'
                        ? `calc(${offsetValue} - ${guideWidthPx}px)`
                        : offsetValue;

                    // CSS border-radius is that of the outer edge; the inner edge follows the card's corner
                    const borderRadius = isSquare
                        ? 0
                        : guidePlacement === 'outside'
                            ? `calc(${CARD_CORNER_RADIUS_MM}mm + ${guideWidthPx}px)`
                            : `calc(${CARD_CORNER_RADIUS_MM}mm + ${guideWidthPx}px)`;

                    return (
                        <div
                            className="absolute"
                            style={{
                                top: positionOffset,
                                left: positionOffset,
                                right: positionOffset,
                                bottom: positionOffset,
                                borderRadius,
                                border: `${guideWidthPx}px ${isDashed ? 'dashed' : 'solid'} ${guideColor}`,
                                boxSizing: 'border-box',
                            }}
                        />
                    );
                })()
            )}
        </div>
    );
});
