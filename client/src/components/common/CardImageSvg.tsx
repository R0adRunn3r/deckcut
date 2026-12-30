import React, { useRef, useState, useEffect } from 'react';
import { useSettingsStore } from "@/store/settings";
import { useCardSize } from "@/hooks/useCardSize";
import { classifyPicture } from "@/helpers/cardDimensions";
import { useShownImageUrl } from "@/helpers/imageHelper";
import { declaredTurn, turnFor } from "@/helpers/turnPicture";

interface CardImageSvgProps {
    /** The picture's original address, even when it is read through the relay */
    url: string;
    fallbackUrl?: string;
    /** Must be unique in the document: names the clip path */
    id: string;
    bleed?: {
        /** Bleed to crop from each side */
        amountMm: number;
        /** Including bleed */
        sourceWidthMm: number;
        /** Including bleed */
        sourceHeightMm: number;
    };
    rounded?: boolean;
    lazy?: boolean;
    /** Always fill the card, whatever the project's picture fit (built-in backs) */
    fills?: boolean;
    /** Ignore `bleed` when the loaded picture turns out to have the card's own shape, as printing does */
    checkBleed?: boolean;
    /**
     * Whether the card is read sideways, if known before the picture loads. Only for sources that
     * store such cards as landscape files; once loaded, the file's own shape decides.
     */
    sideways?: boolean;
    onLoaded?: () => void;
    /** Neither the picture nor its fallback could be loaded */
    onFailed?: () => void;
}

interface PictureProps {
    href: string;
    /** The picture's box, in mm */
    width: number;
    height: number;
    preserveAspectRatio: string;
    clipPath?: string;
    /** Degrees clockwise; undefined for a picture that is never turned */
    turn?: 0 | 90 | 270;
    style: React.CSSProperties;
    onLoad?: () => void;
    onError?: () => void;
}

/** A picture that may be turned is clipped by a wrapping group, so the clip stays upright. */
const Picture: React.FC<PictureProps> = ({ width, height, clipPath, turn, ...image }) => {
    if (turn === undefined) return <image x="0" y="0" width={width} height={height} clipPath={clipPath} {...image} />;
    const transform = turn === 90 ? `translate(${width} 0) rotate(90)` : turn === 270 ? `translate(0 ${height}) rotate(-90)` : undefined;
    return (
        <g clipPath={clipPath}>
            <image x="0" y="0" width={turn ? height : width} height={turn ? width : height} transform={transform} {...image} />
        </g>
    );
};

/**
 * A card picture in the project's card shape. SVG allows bleed trimming in mm with sub-pixel precision.
 * A picture of another shape covers the card or fits inside it, depending on the project's picture fit.
 */
export const CardImageSvg: React.FC<CardImageSvgProps> = ({
    url,
    fallbackUrl,
    id,
    bleed,
    rounded = true,
    lazy = true,
    fills = false,
    checkBleed = false,
    sideways,
    onLoaded,
    onFailed,
}) => {
    const svgRef = useRef<SVGSVGElement>(null);
    const [isVisible, setIsVisible] = useState(!lazy);
    const [hasLoaded, setHasLoaded] = useState(false);
    const [useFallback, setUseFallback] = useState(false);

    // The last picture shown stays, blurred, until the next one loads
    const [previousUrl, setPreviousUrl] = useState<string | null>(null);
    const [previousLoaded, setPreviousLoaded] = useState(false);

    const prevPropsRef = useRef({ id, url, fallbackUrl });

    const card = useCardSize();
    const pictureFit = useSettingsStore((s) => s.pictureFit);
    // Loaded picture has another shape than the card and is shown whole
    const [whole, setWhole] = useState(false);
    // Loaded picture has the card's own shape although `bleed` is given
    const [noBleed, setNoBleed] = useState(false);
    // By address, only for pictures that may have to be turned
    const [sizes, setSizes] = useState<Record<string, { width: number; height: number }>>({});
    const trim = bleed && !whole && !noBleed ? bleed : undefined;

    // Bleed is trimmed by moving the origin of a viewBox that always has the card's size
    const viewBoxX = trim ? trim.amountMm : 0;
    const viewBoxY = trim ? trim.amountMm : 0;
    const cornerRadiusMm = Math.max(0, Math.min(card.cornerRadiusMm, card.widthMm / 2, card.heightMm / 2));

    const clipId = `clip-${id}`;

    useEffect(() => {
        const urlChanged = url !== prevPropsRef.current.url || fallbackUrl !== prevPropsRef.current.fallbackUrl;
        const idChanged = id !== prevPropsRef.current.id;

        if (urlChanged) {
            if (hasLoaded && !useFallback) {
                setPreviousUrl(prevPropsRef.current.url);
                setPreviousLoaded(true);
            } else if (hasLoaded && useFallback && prevPropsRef.current.fallbackUrl) {
                setPreviousUrl(prevPropsRef.current.fallbackUrl);
                setPreviousLoaded(true);
            }
            setHasLoaded(false);
            setUseFallback(false);
        }

        if (urlChanged || idChanged) {
            prevPropsRef.current = { id, url, fallbackUrl };
        }
    }, [id, url, fallbackUrl, hasLoaded, useFallback]);

    // Drops the blurred picture if onLoad never fires
    useEffect(() => {
        if (!previousLoaded || hasLoaded) return;
        const timer = setTimeout(() => {
            setPreviousLoaded(false);
            setPreviousUrl(null);
        }, 2000);
        return () => clearTimeout(timer);
    }, [previousLoaded, hasLoaded]);

    // Once visible it stays visible, so a change of URL does not start the observation again
    useEffect(() => {
        if (!lazy || isVisible) {
            setIsVisible(true);
            return;
        }

        const svg = svgRef.current;
        if (!svg) return;

        const observer = new IntersectionObserver(
            (entries) => {
                entries.forEach((entry) => {
                    if (entry.isIntersecting) {
                        setIsVisible(true);
                    }
                });
            },
            {
                rootMargin: '100px',
                threshold: 0,
            }
        );

        observer.observe(svg);
        return () => observer.disconnect();
    }, [lazy, isVisible]);

    const actualUrl = useFallback && fallbackUrl ? fallbackUrl : url;
    const shownUrl = useShownImageUrl(actualUrl);
    const renderUrl = isVisible ? shownUrl ?? '' : '';
    const previousShownUrl = useShownImageUrl(previousUrl ?? '');

    // null: this deployment has no way to load the picture, so it is not requested
    const outOfReach = isVisible && shownUrl === null;
    useEffect(() => {
        if (outOfReach) onFailed?.();
        // Once per picture, even if the callback changes
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [outOfReach, actualUrl]);

    // Follows `sideways` until the picture's own shape is known
    const turnOf = (address: string): 0 | 90 | 270 | undefined => {
        if (declaredTurn(address) === undefined) return undefined;
        const size = sizes[address] ?? (sideways === undefined ? undefined : { width: sideways ? 2 : 1, height: sideways ? 1 : 2 });
        return size ? turnFor(address, size, card) : 0;
    };
    const mayTurn = declaredTurn(actualUrl) !== undefined;

    const declaredBleed = !!bleed;
    const declaredBleedMm = bleed?.amountMm;
    const mayBeWhole = pictureFit === "whole" && !fills;
    const mayHaveNoBleed = checkBleed && declaredBleed;
    useEffect(() => {
        if ((!mayBeWhole && !mayHaveNoBleed && !mayTurn) || !renderUrl) {
            setWhole(false);
            setNoBleed(false);
            return;
        }
        let alive = true;
        const probe = new Image();
        probe.onload = () => {
            if (!alive) return;
            const { naturalWidth: width, naturalHeight: height } = probe;
            if (mayTurn) setSizes((known) => ({ ...known, [actualUrl]: { width, height } }));
            const [w, h] = turnFor(actualUrl, { width, height }, card) !== 0 ? [height, width] : [width, height];
            const shape = classifyPicture(w, h, card, declaredBleed, declaredBleedMm);
            setWhole(mayBeWhole && shape.shape === "other");
            setNoBleed(mayHaveNoBleed && shape.shape === "card");
        };
        probe.src = renderUrl;
        return () => { alive = false; };
    }, [mayBeWhole, mayHaveNoBleed, mayTurn, actualUrl, renderUrl, card, declaredBleed, declaredBleedMm]);
    const aspect = whole ? "xMidYMid meet" : "xMidYMid slice";

    return (
        <svg
            ref={svgRef}
            viewBox={`${viewBoxX} ${viewBoxY} ${card.widthMm} ${card.heightMm}`}
            className="w-full h-full block"
            preserveAspectRatio="xMidYMid meet"
            xmlns="http://www.w3.org/2000/svg"
            role="img"
            aria-label={`Card image for ${id}`}
        >
            <defs>
                {rounded && (
                    <clipPath id={clipId}>
                        <rect
                            x={viewBoxX}
                            y={viewBoxY}
                            width={card.widthMm}
                            height={card.heightMm}
                            rx={cornerRadiusMm}
                            ry={cornerRadiusMm}
                        />
                    </clipPath>
                )}
            </defs>

            {!hasLoaded && !previousLoaded && (
                <rect
                    x={viewBoxX}
                    y={viewBoxY}
                    width={card.widthMm}
                    height={card.heightMm}
                    rx={rounded ? cornerRadiusMm : 0}
                    ry={rounded ? cornerRadiusMm : 0}
                    fill="#1f2937"
                    className="animate-pulse"
                />
            )}

            {isVisible && previousLoaded && previousUrl && previousShownUrl && !hasLoaded && (
                <Picture
                    href={previousShownUrl}
                    turn={turnOf(previousUrl)}
                    width={trim ? trim.sourceWidthMm : card.widthMm}
                    height={trim ? trim.sourceHeightMm : card.heightMm}
                    preserveAspectRatio={aspect}
                    clipPath={rounded ? `url(#${clipId})` : undefined}
                    style={{ opacity: 1, filter: 'blur(2px)' }}
                />
            )}

            {isVisible && renderUrl && (
                <Picture
                    href={renderUrl}
                    turn={turnOf(actualUrl)}
                    width={trim ? trim.sourceWidthMm : card.widthMm}
                    height={trim ? trim.sourceHeightMm : card.heightMm}
                    preserveAspectRatio={aspect}
                    clipPath={rounded ? `url(#${clipId})` : undefined}
                    style={{ opacity: hasLoaded ? 1 : 0, transition: previousLoaded ? 'opacity 0.3s ease-in' : 'none' }}
                    onLoad={() => {
                        setHasLoaded(true);
                        setPreviousLoaded(false);
                        setPreviousUrl(null);
                        onLoaded?.();
                    }}
                    onError={() => {
                        if (fallbackUrl && !useFallback) {
                            setUseFallback(true);
                            setHasLoaded(false);
                        } else {
                            onFailed?.();
                        }
                    }}
                />
            )}
        </svg>
    );
};
