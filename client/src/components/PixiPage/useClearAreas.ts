import { useEffect, useRef, useState } from 'react';
import { clearAreasOf, type ClearAreas } from '../../helpers/clearAreas';
import { keepsClearAreas } from '../../helpers/imageSpecs';
import { useSettingsStore } from '../../store/settings';
import type { CardWithGlobalLayout } from './PixiVirtualCanvas';

export interface ClearFace {
    areas: ClearAreas;
    /** Of the side that is shown */
    bleedMm: number;
}

/** By card uuid */
export type ClearFaces = ReadonlyMap<string, ClearFace>;

const NONE: ClearFaces = new Map();

/** The shown cards whose pictures keep transparent areas: cut guides are not drawn there. */
export function useClearAreas(cards: CardWithGlobalLayout[], flippedCards: Set<string>): ClearFaces {
    const keepTransparency = useSettingsStore((s) => s.keepTransparency);
    const [faces, setFaces] = useState(NONE);
    // Keyed by picture and size, not by blob: every database read returns new blobs of the same pictures
    const readRef = useRef(new Map<string, ClearAreas | null>());

    useEffect(() => {
        const shown = cards.flatMap(({ card, backCard, imageBlob, backBlob, bleedMm, backBleedMm }) => {
            const back = flippedCards.has(card.uuid) ? backCard : undefined;
            const blob = back ? backBlob : imageBlob;
            if (!blob || !keepsClearAreas(back ?? card, { keepTransparency })) return [];
            return [{ uuid: card.uuid, blob, key: `${(back ?? card).imageId}|${blob.size}`, bleedMm: back ? backBleedMm ?? bleedMm : bleedMm }];
        });
        if (shown.length === 0) {
            readRef.current.clear();
            setFaces(NONE);
            return;
        }
        let isCurrent = true;
        void (async () => {
            const read = new Map<string, ClearAreas | null>();
            const found = new Map<string, ClearFace>();
            for (const { uuid, blob, key, bleedMm } of shown) {
                let areas = read.get(key) ?? readRef.current.get(key);
                if (areas === undefined) {
                    areas = await clearAreasOf(blob);
                    readRef.current.set(key, areas);
                    if (!isCurrent) return;
                }
                read.set(key, areas);
                if (areas) found.set(uuid, { areas, bleedMm });
            }
            readRef.current = read;
            setFaces(found.size > 0 ? found : NONE);
        })();
        return () => { isCurrent = false; };
    }, [cards, flippedCards, keepTransparency]);

    // When turned off, the full guides return at once, before the pictures are prepared again
    return keepTransparency ? faces : NONE;
}
