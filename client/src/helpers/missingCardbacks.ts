import { db } from "@/db";
import { PROJECT_SETTINGS_DEFAULTS } from "@/store/settings";
import { RETIRED_CARDBACKS, builtinCardbackFor } from "./cardbackLibrary";

type StoredSettings = { defaultCardbackId?: string } | null | undefined;

/**
 * Rewrites the stored cards, projects and defaults that use a retired card back whose picture is not stored here:
 * no later visit could find it. Must run before a project is opened, because an open one has its settings in memory.
 */
export async function replaceMissingCardbacks(): Promise<void> {
    try {
        await db.transaction("rw", db.cards, db.projects, db.userPreferences, db.cardbacks, async () => {
            for (const { id } of RETIRED_CARDBACKS) {
                const back = await builtinCardbackFor(id);
                if (!back || back.id === id) continue;

                await db.cards.where("imageId").equals(id).modify((card) => {
                    card.imageId = back.id;
                    card.hasBuiltInBleed = back.hasBuiltInBleed;
                    if (card.linkedFrontId) card.name = back.name;
                });
                const withBack = (settings: unknown) => ({ ...(settings as object), defaultCardbackId: back.id });
                await db.projects
                    .filter(({ settings }) => ((settings as StoredSettings)?.defaultCardbackId ?? PROJECT_SETTINGS_DEFAULTS.defaultCardbackId) === id)
                    .modify((project) => { project.settings = withBack(project.settings); });
                await db.userPreferences
                    .filter(({ settings }) => (settings as StoredSettings)?.defaultCardbackId === id)
                    .modify((preferences) => { preferences.settings = withBack(preferences.settings); });
            }
        });
    } catch (error) {
        console.error("Failed to replace the card backs that are not stored here:", error);
    }
}
