import { useRef, useEffect, useMemo } from "react";
import type { Image } from "../db";
import { DarkenMode } from '../../../shared/types';
import type { CardOption } from "../../../shared/types";

function selectDisplayBlob(img: Image, darkenMode: DarkenMode): Blob | undefined {
    switch (darkenMode) {
        case DarkenMode.None:
            return img.displayBlob;
        case DarkenMode.DarkenAll:
            return img.displayBlobDarkenAll ?? img.displayBlobDarkened ?? img.displayBlob;
        case DarkenMode.ContrastEdges:
            return img.displayBlobContrastEdges ?? img.displayBlobDarkened ?? img.displayBlob;
        case DarkenMode.ContrastFull:
            return img.displayBlobContrastFull ?? img.displayBlobDarkened ?? img.displayBlob;
        default:
            return img.displayBlob;
    }
}

/** Object URLs of the processed images. A card's darkenMode override wins over the global one. */
export function useImageCache(
    images: Image[],
    darkenMode: DarkenMode,
    cards?: CardOption[]
) {
    const urlCacheRef = useRef<Map<string, { blob: Blob; url: string; mode: DarkenMode }>>(new Map());
    const revocationQueueRef = useRef<string[]>([]);
    const prevResultRef = useRef<Record<string, string>>({});

    const overridesVersion = useMemo(() => {
        if (!cards) return '';
        return cards.map(c => `${c.imageId}:${c.overrides?.darkenMode ?? ''}`).join('|');
    }, [cards]);

    const cardsByImageId = useMemo(() => {
        const map = new Map<string, CardOption>();
        if (cards) {
            cards.forEach(card => {
                if (card.imageId) {
                    map.set(card.imageId, card);
                }
            });
        }
        return map;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [cards, overridesVersion]);

    const processedImageUrls: Record<string, string> = useMemo(() => {
        const urls: Record<string, string> = {};
        if (!images) return prevResultRef.current ?? {};

        const currentCache = urlCacheRef.current;
        const usedIds = new Set<string>();
        let hasChanges = false;

        images.forEach((img) => {
            const card = cardsByImageId.get(img.id);
            const effectiveDarkenMode = card?.overrides?.darkenMode ?? darkenMode;
            const selectedBlob = selectDisplayBlob(img, effectiveDarkenMode);

            if (selectedBlob && selectedBlob.size > 0) {
                usedIds.add(img.id);

                const cached = currentCache.get(img.id);
                if (cached && cached.blob.size === selectedBlob.size && cached.mode === effectiveDarkenMode) {
                    urls[img.id] = cached.url;
                } else {
                    if (cached) {
                        revocationQueueRef.current.push(cached.url);
                    }
                    const newUrl = URL.createObjectURL(selectedBlob);
                    urls[img.id] = newUrl;
                    currentCache.set(img.id, { blob: selectedBlob, url: newUrl, mode: effectiveDarkenMode });
                    hasChanges = true;
                }
            }
        });

        for (const [id, cached] of currentCache.entries()) {
            if (!usedIds.has(id)) {
                revocationQueueRef.current.push(cached.url);
                currentCache.delete(id);
                hasChanges = true;
            }
        }

        // Keep the same object when nothing changed, to avoid re-renders
        const prevUrls = prevResultRef.current;
        if (!hasChanges && Object.keys(urls).length === Object.keys(prevUrls).length) {
            let allSame = true;
            for (const id in urls) {
                if (urls[id] !== prevUrls[id]) {
                    allSame = false;
                    break;
                }
            }
            if (allSame) {
                return prevUrls;
            }
        }

        prevResultRef.current = urls;
        return urls;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [images, darkenMode, cardsByImageId, overridesVersion]);

    // Revoked with a delay, since images on screen may still be loading the old URL
    useEffect(() => {
        const queue = revocationQueueRef.current;
        if (queue.length > 0) {
            const timer = setTimeout(() => {
                queue.forEach((url) => URL.revokeObjectURL(url));
            }, 2000);
            revocationQueueRef.current = [];

            return () => clearTimeout(timer);
        }
    });

    useEffect(() => {
        const cache = urlCacheRef.current;
        return () => {
            const urlsToRevoke = Array.from(cache.values()).map((c) => c.url);
            setTimeout(() => {
                urlsToRevoke.forEach((url) => URL.revokeObjectURL(url));
            }, 5000);
            cache.clear();
        };
    }, []);

    return { processedImageUrls };
}
