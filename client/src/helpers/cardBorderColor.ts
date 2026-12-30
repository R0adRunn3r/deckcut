// A card's border colour for the interface, cached in memory and on the image record.
import { db } from "@/db";
import type { CardOption } from "@/types";
import { cardSizeOf, useSettingsStore } from "@/store/settings";
import { borderColorOfBlob, type BorderColorResult } from "./borderColor";
import { cardPictureShape, getEffectiveExistingBleedMm, shownWhole } from "./imageSpecs";
import { cardGeometryKey } from "./cardSize";

const memory = new Map<string, BorderColorResult | null>();
const pending = new Map<string, Promise<BorderColorResult | null>>();

/** Null when the card has no image, the image is not loaded yet, or its border has no opaque pixels. */
export async function getCardBorderColor(card: CardOption): Promise<BorderColorResult | null> {
    const imageId = card.imageId;
    if (!imageId) return null;
    const settings = useSettingsStore.getState();
    const cardSize = cardSizeOf(settings);
    const image = await db.images.get(imageId);
    const shape = cardPictureShape(card, settings, image);
    const builtIn = shape.hasBuiltInBleed
        ? getEffectiveExistingBleedMm({ ...card, hasBuiltInBleed: true }, { withBleedSourceAmount: settings.withBleedSourceAmount }) ?? 0
        : 0;
    const whole = shownWhole(card, shape.shape, settings.pictureFit);
    // Cardbacks keep their original in the cardback library
    const cardback = !image?.originalBlob && imageId.startsWith("cardback_") ? await db.cardbacks.get(imageId) : undefined;
    const cardbackBleed = cardback?.hasBuiltInBleed
        ? getEffectiveExistingBleedMm({ ...card, hasBuiltInBleed: true }, { withBleedSourceAmount: useSettingsStore.getState().withBleedSourceAmount }) ?? 0
        : 0;
    const source = image?.originalBlob
        ? { blob: image.originalBlob, bleedMm: builtIn, kind: "original", whole }
        : cardback?.originalBlob
            ? { blob: cardback.originalBlob, bleedMm: cardbackBleed, kind: "cardback", whole: false }
            : image?.exportBlob
                ? { blob: image.exportBlob, bleedMm: image.exportBleedWidth ?? 0, kind: "prepared", whole: false }
                : null;
    if (!source) return null;
    const geometry = cardGeometryKey(cardSize, source.whole ? "whole" : "fill");
    const key = `${imageId}|${source.kind}|${source.bleedMm.toFixed(3)}${geometry ? `|${geometry}` : ""}`;

    if (memory.has(key)) return memory.get(key)!;
    if (image?.borderColor?.key === key) {
        memory.set(key, image.borderColor.result);
        return image.borderColor.result;
    }
    const running = pending.get(key);
    if (running) return running;

    const job = (async () => {
        const result = await borderColorOfBlob(source.blob, source.bleedMm, cardSize, source.whole).catch(() => null);
        memory.set(key, result);
        // A failed write only costs a new measurement
        await db.images.update(imageId, { borderColor: { key, result } }).catch(() => undefined);
        return result;
    })();
    pending.set(key, job);
    try {
        return await job;
    } finally {
        pending.delete(key);
    }
}

export function clearBorderColorCache(): void {
    memory.clear();
}
