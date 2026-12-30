import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { CardImageSvg } from "./CardImageSvg";
import { placeOf } from "./tellApart";
import { pictureOf, tilePictureOf } from "@/games/shared/transfer";
import { useShownImageUrl } from "@/helpers/imageHelper";
import type { GameModule, Printing } from "@/games/types";

/** How far a small picture may be stretched before the full one is downloaded */
const STRETCH = 1.25;

export interface CataloguePictureProps {
    module: GameModule;
    print: Printing;
    face: 0 | 1;
    /** The card's processed picture, shown instead of the catalogue's on the tile the card uses */
    preparedUrl?: string | null;
    /** Must be unique in the document: names the clip path */
    id: string;
    /** Tile zoom: a change re-checks whether the small picture is still enough */
    cardSize?: number;
}

/**
 * A printing's picture on a tile, labelled with the printing until it loads.
 * Sources with tile-sized pictures (tileWidthPx) show those first, replaced by the full picture where they
 * would be stretched. If the full picture fails, the source's first alternative address is tried.
 */
export function CataloguePicture({ module, print, face, preparedUrl, id, cardSize }: CataloguePictureProps) {
    const box = useRef<HTMLDivElement>(null);
    const full = pictureOf(module, print, "full", face) ?? "";
    const source = module.sources.find((s) => s.id === print.ref.source) ?? module.sources[0];
    const small = source?.tileWidthPx ? tilePictureOf(module, print, face) : undefined;
    const fullShownFrom = useShownImageUrl(full);

    // Keyed by address, so nothing carries over to another printing
    const [state, setState] = useState<{ of: string; shown?: boolean; failed?: boolean; fullReady?: boolean }>({ of: full });
    const now = state.of === full ? state : { of: full };
    const note = (what: Partial<typeof state>) => setState((before) => ({ ...(before.of === full ? before : { of: full }), ...what }));

    const smallShown = !!small && !!now.shown && !preparedUrl;
    useEffect(() => {
        const width = box.current?.clientWidth ?? 0;
        if (!smallShown || now.fullReady || !fullShownFrom || width * (window.devicePixelRatio || 1) <= (source?.tileWidthPx ?? 0) * STRETCH) return;
        let left = false;
        const picture = new Image();
        picture.onload = () => { if (!left) note({ fullReady: true }); };
        picture.src = fullShownFrom;
        return () => {
            left = true;
        };
        // `note` depends only on `full`
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [smallShown, now.fullReady, full, fullShownFrom, source, cardSize]);

    const asked = small && !now.fullReady ? small : full;
    const isMissing = now.failed || !(preparedUrl || asked);

    return (
        <div ref={box} className="relative w-full h-full">
            <CardImageSvg
                url={preparedUrl || asked}
                fallbackUrl={preparedUrl ? undefined : asked === full ? source?.alternatives?.(full)[0] : full}
                sideways={preparedUrl ? undefined : print.landscape?.[face]}
                id={id}
                rounded={true}
                onLoaded={() => note({ shown: true, failed: false })}
                onFailed={() => note({ failed: true })}
            />
            {!now.shown && (
                <div aria-hidden="true" className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-3 text-center text-xs text-gray-300 pointer-events-none" data-testid="tile-waiting">
                    {!isMissing && <Loader2 className="size-5 animate-spin motion-reduce:animate-none" />}
                    <span>{print.faces?.[face]?.name ?? print.name}</span>
                    <span className="text-gray-400">{isMissing ? "Picture not available" : placeOf(print)}</span>
                </div>
            )}
        </div>
    );
}
