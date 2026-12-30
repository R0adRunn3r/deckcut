import { db } from "@/db";
import { createLinkedBackCard } from "./dbUtils";
import { defaultCardBack } from "./defaultCardback";

/** Gives the default card back to the open project's fronts whose back is not stored: they would print without one. */
export async function replaceMissingBacks(projectId: string): Promise<void> {
    const { id, name, hasBuiltInBleed } = await defaultCardBack();
    await db.transaction("rw", db.cards, db.images, db.cardbacks, async () => {
        const fronts = await db.cards.where("projectId").equals(projectId).filter((card) => !!card.linkedBackId).toArray();
        const backs = await db.cards.bulkGet(fronts.map((front) => front.linkedBackId!));
        for (const [i, front] of fronts.entries()) {
            if (!backs[i]) await createLinkedBackCard(front.uuid, id, name, { hasBuiltInBleed, usesDefaultCardback: true });
        }
    });
}
