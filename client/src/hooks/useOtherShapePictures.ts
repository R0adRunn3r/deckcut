/**
 * Pictures of the open project whose shape differs from its card. Fronts and backs are counted apart,
 * since backs only matter when they are printed; built-in backs are never counted.
 * Uses the pixel sizes on the image records, so nothing is decoded.
 */
import { useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/db";
import { useProjectStore } from "@/store/projectStore";
import { useSettingsStore } from "@/store/settings";
import { useLoadingStore } from "@/store/loading";
import { countOtherShapePictures, isBuiltInBackId, type OtherShapeCount } from "@/helpers/otherShape";
import type { PreparedPictureRecord } from "@/helpers/imageSpecs";

export interface OtherShapePictures {
    fronts: OtherShapeCount;
    backs: OtherShapeCount;
}

const NONE: OtherShapeCount = { pictures: 0, cards: 0, imageIds: [] };

export function useOtherShapePictures(): OtherShapePictures {
    const projectId = useProjectStore((s) => s.currentProjectId);
    // Bumped when pictures finish preparing, which is when their sizes become known
    const imageVersion = useLoadingStore((s) => s.imageVersion);
    const cardWidthMm = useSettingsStore((s) => s.cardWidthMm);
    const cardHeightMm = useSettingsStore((s) => s.cardHeightMm);
    const cardCornerRadiusMm = useSettingsStore((s) => s.cardCornerRadiusMm);
    const withBleedSourceAmount = useSettingsStore((s) => s.withBleedSourceAmount);

    const data = useLiveQuery(async () => {
        if (!projectId) return null;
        const cards = await db.cards.where("projectId").equals(projectId).toArray();
        const ids = [...new Set(cards.map((c) => c.imageId).filter((id): id is string => !!id && !isBuiltInBackId(id)))];
        const sizes = new Map<string, PreparedPictureRecord>();
        const keep = (id: string, r: PreparedPictureRecord | undefined) => {
            if (r) sizes.set(id, { sourceWidth: r.sourceWidth, sourceHeight: r.sourceHeight, generatedHasBuiltInBleed: r.generatedHasBuiltInBleed });
        };
        (await db.images.bulkGet(ids)).forEach((r, i) => keep(ids[i], r));
        // Backs from the user's library are stored in db.cardbacks
        const backs = ids.filter((id) => !sizes.has(id) && id.startsWith("cardback_"));
        (await db.cardbacks.bulkGet(backs)).forEach((r, i) => keep(backs[i], r));
        return { cards, sizes };
    }, [projectId, imageVersion]);

    return useMemo(() => {
        if (!data) return { fronts: NONE, backs: NONE };
        const settings = { withBleedSourceAmount, cardWidthMm, cardHeightMm, cardCornerRadiusMm };
        const imageFor = (id: string) => data.sizes.get(id);
        return {
            fronts: countOtherShapePictures(data.cards.filter((c) => !c.linkedFrontId), imageFor, settings),
            backs: countOtherShapePictures(data.cards.filter((c) => !!c.linkedFrontId), imageFor, settings),
        };
    }, [data, withBleedSourceAmount, cardWidthMm, cardHeightMm, cardCornerRadiusMm]);
}
